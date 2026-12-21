import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

@Injectable()
export class BanksService {
  constructor(private prisma: PrismaService) {}

  // ─── Accounts ───────────────────────────────────────────────────────────────

  private async computeBalance(accountId: string, initialBalance: Prisma.Decimal): Promise<Prisma.Decimal> {
    const agg = await this.prisma.bankTransaction.groupBy({
      by: ['type'],
      where: { bankAccountId: accountId },
      _sum: { amount: true },
    });
    let balance = initialBalance;
    for (const row of agg) {
      const sum = row._sum.amount ?? D(0);
      if (row.type === 'INCOME' || row.type === 'TRANSFER_IN') balance = balance.add(sum);
      else balance = balance.sub(sum);
    }
    return balance;
  }

  async listAccounts(tenantId: string) {
    const accounts = await this.prisma.bankAccount.findMany({
      where: { tenantId, isActive: true },
      orderBy: { createdAt: 'asc' },
    });
    return Promise.all(
      accounts.map(async (a) => ({
        ...a,
        balance: (await this.computeBalance(a.id, a.initialBalance)).toFixed(2),
        initialBalance: a.initialBalance.toFixed(2),
      })),
    );
  }

  async createAccount(tenantId: string, dto: {
    name: string; type: string; accountNumber?: string; description?: string;
    initialBalance?: number; initialBalanceDate?: string;
  }) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('El nombre es obligatorio');
    if (!['BANK', 'CASH', 'CREDIT_CARD'].includes(dto.type)) {
      throw new BadRequestException('Tipo de cuenta inválido');
    }
    return this.prisma.bankAccount.create({
      data: {
        tenantId, name, type: dto.type,
        accountNumber: dto.accountNumber ?? null,
        description: dto.description ?? null,
        initialBalance: D(dto.initialBalance ?? 0),
        initialBalanceDate: dto.initialBalanceDate ? new Date(dto.initialBalanceDate) : null,
      },
    });
  }

  async updateAccount(tenantId: string, id: string, dto: {
    name?: string; accountNumber?: string; description?: string; isActive?: boolean;
  }) {
    const acc = await this.prisma.bankAccount.findFirst({ where: { id, tenantId } });
    if (!acc) throw new NotFoundException('Cuenta no encontrada');
    return this.prisma.bankAccount.update({
      where: { id },
      data: {
        ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
        ...(dto.accountNumber !== undefined ? { accountNumber: dto.accountNumber || null } : {}),
        ...(dto.description !== undefined ? { description: dto.description || null } : {}),
        ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
      },
    });
  }

  // ─── Account detail ──────────────────────────────────────────────────────────

  async getAccount(tenantId: string, id: string, from?: string, to?: string) {
    const acc = await this.prisma.bankAccount.findFirst({ where: { id, tenantId } });
    if (!acc) throw new NotFoundException('Cuenta no encontrada');

    const dateFilter: Prisma.BankTransactionWhereInput = {};
    if (from || to) {
      dateFilter.date = {
        ...(from ? { gte: new Date(from) } : {}),
        ...(to ? { lte: new Date(to + 'T23:59:59') } : {}),
      };
    }

    const transactions = await this.prisma.bankTransaction.findMany({
      where: { bankAccountId: id, ...dateFilter },
      orderBy: { date: 'desc' },
      take: 200,
    });

    const balance = await this.computeBalance(id, acc.initialBalance);
    return {
      ...acc,
      initialBalance: acc.initialBalance.toFixed(2),
      balance: balance.toFixed(2),
      transactions: transactions.map((t) => ({ ...t, amount: t.amount.toFixed(2) })),
    };
  }

  // ─── Transactions ────────────────────────────────────────────────────────────

  async createTransaction(tenantId: string, accountId: string, dto: {
    type: 'INCOME' | 'EXPENSE'; amount: number; date: string;
    description?: string; reference?: string; counterparty?: string; counterpartyId?: string;
    createdById?: string;
  }) {
    const acc = await this.prisma.bankAccount.findFirst({ where: { id: accountId, tenantId } });
    if (!acc) throw new NotFoundException('Cuenta no encontrada');
    if (!['INCOME', 'EXPENSE'].includes(dto.type)) throw new BadRequestException('Tipo inválido');
    if (!dto.amount || dto.amount <= 0) throw new BadRequestException('Monto debe ser positivo');
    return this.prisma.bankTransaction.create({
      data: {
        tenantId, bankAccountId: accountId,
        type: dto.type, amount: D(dto.amount),
        date: new Date(dto.date),
        description: dto.description ?? null,
        reference: dto.reference ?? null,
        counterparty: dto.counterparty ?? null,
        counterpartyId: dto.counterpartyId ?? null,
        sourceType: 'MANUAL',
        createdById: dto.createdById ?? null,
      },
    });
  }

  async reconcileTransaction(tenantId: string, txId: string, isReconciled: boolean) {
    const tx = await this.prisma.bankTransaction.findFirst({ where: { id: txId, tenantId } });
    if (!tx) throw new NotFoundException('Movimiento no encontrado');
    return this.prisma.bankTransaction.update({ where: { id: txId }, data: { isReconciled } });
  }

  // ─── Transfer ────────────────────────────────────────────────────────────────

  async transfer(tenantId: string, dto: {
    fromAccountId: string; toAccountId: string; amount: number;
    date: string; description?: string; createdById?: string;
  }) {
    const [from, to] = await Promise.all([
      this.prisma.bankAccount.findFirst({ where: { id: dto.fromAccountId, tenantId } }),
      this.prisma.bankAccount.findFirst({ where: { id: dto.toAccountId, tenantId } }),
    ]);
    if (!from) throw new NotFoundException('Cuenta de origen no encontrada');
    if (!to) throw new NotFoundException('Cuenta de destino no encontrada');
    if (dto.fromAccountId === dto.toAccountId) throw new BadRequestException('Las cuentas deben ser distintas');
    if (!dto.amount || dto.amount <= 0) throw new BadRequestException('Monto debe ser positivo');

    const pairId = `transfer-${Date.now()}`;
    const [out, inn] = await this.prisma.$transaction([
      this.prisma.bankTransaction.create({
        data: {
          tenantId, bankAccountId: dto.fromAccountId,
          type: 'TRANSFER_OUT', amount: D(dto.amount),
          date: new Date(dto.date),
          description: dto.description ?? `Transferencia a ${to.name}`,
          sourceType: 'TRANSFER', transferPairId: pairId,
          createdById: dto.createdById ?? null,
        },
      }),
      this.prisma.bankTransaction.create({
        data: {
          tenantId, bankAccountId: dto.toAccountId,
          type: 'TRANSFER_IN', amount: D(dto.amount),
          date: new Date(dto.date),
          description: dto.description ?? `Transferencia desde ${from.name}`,
          sourceType: 'TRANSFER', transferPairId: pairId,
          createdById: dto.createdById ?? null,
        },
      }),
    ]);
    return { out, in: inn, pairId };
  }

  // ─── Summary + Chart ─────────────────────────────────────────────────────────

  async summary(tenantId: string) {
    const accounts = await this.listAccounts(tenantId);
    let bankAndCash = 0, creditCards = 0;
    for (const a of accounts) {
      const bal = parseFloat(a.balance);
      if (a.type === 'CREDIT_CARD') creditCards += bal;
      else bankAndCash += bal;
    }
    return {
      bankAndCash: bankAndCash.toFixed(2),
      creditCards: creditCards.toFixed(2),
      total: (bankAndCash + creditCards).toFixed(2),
      accounts: accounts.length,
    };
  }

  async chartData(tenantId: string, months = 6) {
    const start = new Date();
    start.setDate(1);
    start.setMonth(start.getMonth() - (months - 1));
    start.setHours(0, 0, 0, 0);

    const txs = await this.prisma.bankTransaction.findMany({
      where: { tenantId, date: { gte: start } },
      select: { type: true, amount: true, date: true },
    });

    const buckets = new Map<string, { income: number; expense: number }>();
    for (let i = 0; i < months; i++) {
      const d = new Date();
      d.setDate(1);
      d.setMonth(d.getMonth() - (months - 1 - i));
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      buckets.set(key, { income: 0, expense: 0 });
    }
    for (const t of txs) {
      const key = `${t.date.getFullYear()}-${String(t.date.getMonth() + 1).padStart(2, '0')}`;
      const b = buckets.get(key);
      if (!b) continue;
      const amt = parseFloat(t.amount.toString());
      if (t.type === 'INCOME' || t.type === 'TRANSFER_IN') b.income += amt;
      else b.expense += amt;
    }
    return Array.from(buckets.entries()).map(([month, v]) => ({ month, ...v }));
  }
}
