import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { JournalSourceType, Prisma } from '@prisma/client';

function D(n: Prisma.Decimal.Value): Prisma.Decimal {
  return new Prisma.Decimal(n);
}

export interface ExpenseLineDto {
  accountId: string;
  description?: string;
  amount: number;
  taxRate?: number; // 0 | 18 | 10 | 2
  quantity?: number;
}

export interface CreateExpenseDto {
  type?: string;
  supplierId?: string;
  bankAccountId?: string;
  date: string;
  paymentMethod?: string;
  currency?: string;
  notes?: string;
  comments?: string;
  lines: ExpenseLineDto[];
}

@Injectable()
export class ExpensesService {
  constructor(private prisma: PrismaService) {}

  async nextNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.expense.findFirst({
      where: { tenantId },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    return (last?.number ?? 0) + 1;
  }

  async list(tenantId: string, from?: string, to?: string, status?: string) {
    const where: Prisma.ExpenseWhereInput = { tenantId };
    if (status) where.status = status;
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) { const t = new Date(to); t.setHours(23, 59, 59, 999); where.date.lte = t; }
    }
    return this.prisma.expense.findMany({
      where,
      orderBy: { date: 'desc' },
      include: {
        supplier: { select: { id: true, name: true, rnc: true } },
        bankAccount: { select: { id: true, name: true, type: true } },
        lines: { include: { account: { select: { id: true, code: true, name: true } } } },
      },
    });
  }

  async get(tenantId: string, id: string) {
    const exp = await this.prisma.expense.findFirst({
      where: { tenantId, id },
      include: {
        supplier: { select: { id: true, name: true, rnc: true } },
        bankAccount: { select: { id: true, name: true, type: true } },
        lines: { include: { account: { select: { id: true, code: true, name: true, type: true } } } },
      },
    });
    if (!exp) throw new NotFoundException('Egreso no encontrado');
    return exp;
  }

  async create(tenantId: string, dto: CreateExpenseDto, createdById?: string) {
    if (!dto.lines?.length) throw new BadRequestException('El egreso debe tener al menos una línea');

    // Validate accounts exist and belong to tenant
    const accountIds = dto.lines.map((l) => l.accountId);
    const accounts = await this.prisma.account.findMany({
      where: { tenantId, id: { in: accountIds } },
      select: { id: true, type: true, nature: true, name: true },
    });
    const accountMap = new Map(accounts.map((a) => [a.id, a]));
    for (const l of dto.lines) {
      if (!accountMap.has(l.accountId)) throw new BadRequestException(`Cuenta ${l.accountId} no encontrada`);
    }

    // Calculate totals
    let subtotal = D(0);
    let tax = D(0);
    const computedLines = dto.lines.map((l) => {
      const qty = D(l.quantity ?? 1);
      const amt = D(l.amount);
      const lineBase = amt.mul(qty);
      const taxRate = D(l.taxRate ?? 0).div(100);
      const lineTax = lineBase.mul(taxRate);
      const lineTotal = lineBase.add(lineTax);
      subtotal = subtotal.add(lineBase);
      tax = tax.add(lineTax);
      return { ...l, quantity: qty, amount: amt, taxRate: D(l.taxRate ?? 0), total: lineTotal };
    });
    const total = subtotal.add(tax);

    // Get AccountMappings for auto-posting
    const mappings = await this.prisma.accountMapping.findMany({ where: { tenantId } });
    const acc = (role: string) => mappings.find((m) => m.role === role)?.accountId;

    const number = await this.nextNumber(tenantId);
    const date = new Date(dto.date);

    // Build journal entry lines for real-time posting
    // Each expense line → Debit the expense account, Debit ITBIS_PAID if tax > 0
    // Header → Credit the bank account (or AP if on credit)
    const isOnCredit = dto.paymentMethod === 'CREDITO' || !dto.bankAccountId;
    const creditAccountId = isOnCredit ? acc('AP') : undefined;

    // If paying from bank, we need the accounting account linked to the bank
    // For now we use the CASH or BANK role; for specific bank accounts we'd need a mapping
    let cashAccountId: string | undefined;
    if (!isOnCredit && dto.bankAccountId) {
      const ba = await this.prisma.bankAccount.findUnique({ where: { id: dto.bankAccountId }, select: { type: true } });
      cashAccountId = ba?.type === 'BANK' ? acc('BANK') : acc('CASH');
    }

    const journalLines: { accountId: string; debit: Prisma.Decimal; credit: Prisma.Decimal }[] = [];

    // Debit lines per expense account
    for (const l of computedLines) {
      const lineBase = l.amount.mul(l.quantity);
      if (lineBase.gt(0)) {
        journalLines.push({ accountId: l.accountId, debit: lineBase, credit: D(0) });
      }
      // ITBIS paid (asset)
      const lineTax = lineBase.mul(l.taxRate.div(100));
      if (lineTax.gt(0) && acc('ITBIS_PAID')) {
        journalLines.push({ accountId: acc('ITBIS_PAID')!, debit: lineTax, credit: D(0) });
      }
    }

    // Credit line: bank or AP
    const creditId = cashAccountId ?? creditAccountId;
    if (creditId && total.gt(0)) {
      journalLines.push({ accountId: creditId, debit: D(0), credit: total });
    }

    return this.prisma.$transaction(async (tx) => {
      const expense = await tx.expense.create({
        data: {
          tenantId, number, type: dto.type ?? 'GASTO',
          supplierId: dto.supplierId ?? null,
          bankAccountId: dto.bankAccountId ?? null,
          date, paymentMethod: dto.paymentMethod ?? null,
          currency: dto.currency ?? 'DOP',
          notes: dto.notes ?? null, comments: dto.comments ?? null,
          status: 'POSTED', subtotal, tax, total,
          createdById: createdById ?? null,
          lines: {
            create: computedLines.map((l) => ({
              accountId: l.accountId, description: l.description ?? null,
              amount: l.amount, taxRate: l.taxRate, quantity: l.quantity, total: l.total,
            })),
          },
        },
        include: { lines: true },
      });

      // Create BankTransaction for the bank account (affects balance)
      if (dto.bankAccountId && !isOnCredit) {
        await tx.bankTransaction.create({
          data: {
            tenantId, bankAccountId: dto.bankAccountId,
            type: 'EXPENSE', amount: total, date,
            description: dto.notes ?? `Egreso #${number}`,
            sourceType: 'Expense', sourceId: expense.id,
          },
        });
      }

      // Create JournalEntry (double-entry, real-time)
      const validLines = journalLines.filter((l) => l.debit.gt(0) || l.credit.gt(0));
      if (validLines.length >= 2) {
        await tx.journalEntry.create({
          data: {
            tenantId, date,
            memo: `Egreso #${number}${dto.notes ? ' — ' + dto.notes : ''}`,
            sourceType: JournalSourceType.EXPENSE,
            sourceId: expense.id,
            lines: { create: validLines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit })) },
          },
        });
      }

      return expense;
    });
  }

  async void(tenantId: string, id: string) {
    const exp = await this.prisma.expense.findFirst({ where: { tenantId, id } });
    if (!exp) throw new NotFoundException('Egreso no encontrado');
    if (exp.status === 'VOIDED') throw new BadRequestException('El egreso ya está anulado');

    return this.prisma.$transaction(async (tx) => {
      // Reverse journal entry
      const entry = await tx.journalEntry.findFirst({
        where: { tenantId, sourceType: JournalSourceType.EXPENSE, sourceId: id },
        include: { lines: true },
      });
      if (entry) {
        // Create reversal entry
        await tx.journalEntry.create({
          data: {
            tenantId, date: new Date(), memo: `Anulación Egreso #${exp.number}`,
            sourceType: JournalSourceType.EXPENSE,
            sourceId: `void-${id}`,
            lines: {
              create: entry.lines.map((l) => ({
                accountId: l.accountId, debit: l.credit, credit: l.debit,
              })),
            },
          },
        });
      }

      // Reverse BankTransaction
      if (exp.bankAccountId) {
        const bankTx = await tx.bankTransaction.findFirst({ where: { tenantId, sourceType: 'Expense', sourceId: id } });
        if (bankTx) {
          await tx.bankTransaction.create({
            data: {
              tenantId, bankAccountId: exp.bankAccountId,
              type: 'INCOME', amount: exp.total, date: new Date(),
              description: `Reverso egreso #${exp.number}`,
              sourceType: 'ExpenseVoid', sourceId: id,
            },
          });
        }
      }

      return tx.expense.update({ where: { id }, data: { status: 'VOIDED' } });
    });
  }
}
