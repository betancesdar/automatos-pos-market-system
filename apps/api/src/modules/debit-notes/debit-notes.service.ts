import { Injectable, BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

// ─── Legacy POS interface (kept for backward compat) ─────────────────────────
export interface DebitNoteItemInput {
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}
export interface CreateDebitNoteInput {
  saleId?: string;
  customerId?: string;
  reason: string;
  pin: string;
  items: DebitNoteItemInput[];
}

// ─── Full accounting interface ────────────────────────────────────────────────
export interface CreateDebitNoteFullDto {
  customerId?: string | null;
  saleId?: string | null;
  debitNoteType?: string | null;
  paymentMethod?: string | null;
  plazo?: string | null;
  date: string;
  notes?: string | null;
  currency?: string;
  items: Array<{
    productId?: string | null;
    description: string;
    reference?: string | null;
    quantity: number;
    unitPrice: number;
    discountPct?: number;
    taxRate?: number;
  }>;
}

const INCLUDE = {
  items: true,
} satisfies Prisma.DebitNoteInclude;

@Injectable()
export class DebitNotesService {
  constructor(private prisma: PrismaService) {}

  private async verifyPin(tenantId: string, pin: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { managerPin: true } });
    if (!tenant?.managerPin) throw new BadRequestException('El PIN de gerencia no está configurado. Configúralo en Ajustes.');
    if (tenant.managerPin !== pin) throw new UnauthorizedException('PIN incorrecto');
  }

  private async nextNumber(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
    const result = await tx.$queryRaw<{ n: number }[]>`
      UPDATE "Tenant" SET "debitNoteCounter" = "debitNoteCounter" + 1
      WHERE id = ${tenantId} RETURNING "debitNoteCounter" AS n`;
    return result[0].n;
  }

  computeTotals(items: CreateDebitNoteFullDto['items']): {
    subtotal: Prisma.Decimal;
    discount: Prisma.Decimal;
    tax: Prisma.Decimal;
    total: Prisma.Decimal;
    lineData: Array<{ unitPrice: Prisma.Decimal; discountPct: Prisma.Decimal; taxRate: Prisma.Decimal; total: Prisma.Decimal; quantity: Prisma.Decimal }>;
  } {
    let subtotal = D(0), discount = D(0), tax = D(0);
    const lineData = items.map((item) => {
      const qty = D(item.quantity);
      const price = D(item.unitPrice);
      const discPct = D(item.discountPct ?? 0);
      const taxRate = D(item.taxRate ?? 0);
      const gross = qty.mul(price);
      const discAmt = gross.mul(discPct).div(100);
      const taxable = gross.sub(discAmt);
      const taxAmt = taxable.mul(taxRate).div(100);
      const lineTotal = taxable.add(taxAmt);
      subtotal = subtotal.add(taxable);
      discount = discount.add(discAmt);
      tax = tax.add(taxAmt);
      return { unitPrice: price, discountPct: discPct, taxRate, total: lineTotal, quantity: qty };
    });
    return { subtotal, discount, tax, total: subtotal.add(tax), lineData };
  }

  // ─── KPIs ────────────────────────────────────────────────────────────────
  async kpis(tenantId: string) {
    const [total, pending, applied, amountAgg] = await Promise.all([
      this.prisma.debitNote.count({ where: { tenantId } }),
      this.prisma.debitNote.count({ where: { tenantId, status: 'ISSUED', pendingAmount: { gt: 0 } } }),
      this.prisma.debitNote.count({ where: { tenantId, status: 'APPLIED' } }),
      this.prisma.debitNote.aggregate({
        where: { tenantId, status: 'ISSUED' },
        _sum: { pendingAmount: true },
      }),
    ]);
    return {
      total,
      pending,
      applied,
      pendingAmount: Number(amountAgg._sum.pendingAmount ?? 0),
    };
  }

  // ─── List ────────────────────────────────────────────────────────────────
  async list(tenantId: string, filters: { search?: string; status?: string; page?: number } = {}) {
    const where: Prisma.DebitNoteWhereInput = { tenantId };
    if (filters.status && filters.status !== 'ALL') where.status = filters.status;

    const page = filters.page ?? 1;
    const skip = (page - 1) * 50;

    const [data, total] = await Promise.all([
      this.prisma.debitNote.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: 50,
        skip,
      }),
      this.prisma.debitNote.count({ where }),
    ]);
    return { data, total, page };
  }

  async get(tenantId: string, id: string) {
    const note = await this.prisma.debitNote.findFirst({ where: { id, tenantId }, include: INCLUDE });
    if (!note) throw new NotFoundException('Nota de débito no encontrada');
    return note;
  }

  async nextNumberPreview(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { debitNoteCounter: true } });
    return { next: (tenant?.debitNoteCounter ?? 0) + 1 };
  }

  async customerSales(tenantId: string, customerId: string) {
    return this.prisma.creditSale.findMany({
      where: { tenantId, customerId, status: { not: 'PAID' } },
      include: { sale: { select: { invoiceNumber: true, ncf: true, total: true, createdAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  // ─── Full accounting create (no PIN required) ────────────────────────────
  async createFull(tenantId: string, userId: string, dto: CreateDebitNoteFullDto) {
    if (!dto.items?.length) throw new BadRequestException('Debe incluir al menos un ítem');

    const { subtotal, discount, tax, total, lineData } = this.computeTotals(dto.items);

    return this.prisma.$transaction(async (tx) => {
      const number = await this.nextNumber(tx, tenantId);

      const note = await tx.debitNote.create({
        data: {
          tenantId,
          number,
          reason: dto.debitNoteType ?? 'CORRIGE_MONTOS',
          debitNoteType: dto.debitNoteType ?? null,
          customerId: dto.customerId ?? null,
          saleId: dto.saleId ?? null,
          date: dto.date ? new Date(dto.date) : new Date(),
          currency: dto.currency ?? 'DOP',
          notes: dto.notes ?? null,
          ncfType: 'B03',
          paymentMethod: dto.paymentMethod ?? null,
          plazo: dto.plazo ?? null,
          subtotal,
          discount,
          tax,
          total,
          pendingAmount: total,
          createdById: userId,
          items: {
            create: dto.items.map((item, i) => ({
              productId: item.productId ?? null,
              description: item.description,
              reference: item.reference ?? null,
              quantity: lineData[i].quantity,
              unitPrice: lineData[i].unitPrice,
              discountPct: lineData[i].discountPct,
              taxRate: lineData[i].taxRate,
              total: lineData[i].total,
            })),
          },
        },
        include: INCLUDE,
      });

      // Non-blocking journal entry
      try {
        const account = await tx.account.findFirst({
          where: { tenantId, code: { in: ['1200', '1100', '1300'] } },
          orderBy: { code: 'asc' },
        });
        const revenue = await tx.account.findFirst({
          where: { tenantId, code: { in: ['4100', '4000'] } },
          orderBy: { code: 'asc' },
        });
        if (account && revenue) {
          await tx.journalEntry.create({
            data: {
              tenantId,
              date: note.date ?? new Date(),
              memo: `Nota de débito #${number}`,
              createdById: userId,
              lines: {
                create: [
                  { accountId: account.id, debit: total, credit: D(0) },
                  { accountId: revenue.id, debit: D(0), credit: total },
                ],
              },
            },
          });
        }
      } catch { /* journal failure must not block */ }

      return note;
    });
  }

  // ─── Legacy POS create (PIN required) ────────────────────────────────────
  async create(tenantId: string, userId: string, input: CreateDebitNoteInput) {
    if (!input.reason?.trim()) throw new BadRequestException('La razón es obligatoria');
    if (!input.items?.length) throw new BadRequestException('Debe incluir al menos un ítem');
    await this.verifyPin(tenantId, input.pin);

    const total = D(input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));

    return this.prisma.$transaction(async (tx) => {
      const number = await this.nextNumber(tx, tenantId);

      return tx.debitNote.create({
        data: {
          tenantId,
          number,
          saleId: input.saleId || null,
          customerId: input.customerId || null,
          reason: input.reason.trim(),
          total,
          pendingAmount: total,
          createdById: userId,
          items: {
            create: input.items.map((i) => ({
              productId: i.productId || null,
              description: i.description,
              quantity: D(i.quantity),
              unitPrice: D(i.unitPrice),
              total: D(i.quantity * i.unitPrice),
            })),
          },
        },
        include: { items: true },
      });
    });
  }

  async cancel(tenantId: string, id: string) {
    const note = await this.get(tenantId, id);
    if (note.status === 'CANCELLED') throw new BadRequestException('La nota ya está cancelada');
    return this.prisma.debitNote.update({
      where: { id },
      data: { status: 'CANCELLED', pendingAmount: D(0) },
      include: INCLUDE,
    });
  }
}
