import { Injectable, BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

// ─── Legacy POS interface (kept for backward compat) ─────────────────────────
export interface CreditNoteItemInput {
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}
export interface CreateCreditNoteInput {
  saleId?: string;
  customerId?: string;
  reason: string;
  pin?: string; // optional — POS sends it, accounting UI doesn't
  items: CreditNoteItemInput[];
}

// ─── Full accounting interface ────────────────────────────────────────────────
export interface CreateCreditNoteFullDto {
  customerId?: string | null;
  creditNoteType?: string | null;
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
  refunds?: Array<{
    bankAccountId?: string | null;
    date: string;
    amount: number;
    observations?: string | null;
  }>;
  applications?: Array<{
    creditSaleId?: string | null;
    saleRef?: string | null;
    date: string;
    amount: number;
    observations?: string | null;
  }>;
}

const INCLUDE = {
  items: true,
  refunds: { include: { bankAccount: { select: { id: true, name: true } } } },
  applications: true,
} satisfies Prisma.CreditNoteInclude;

@Injectable()
export class CreditNotesService {
  constructor(private prisma: PrismaService) {}

  private async verifyPin(tenantId: string, pin: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { managerPin: true } });
    if (!tenant?.managerPin) throw new BadRequestException('El PIN de gerencia no está configurado. Configúralo en Ajustes.');
    if (tenant.managerPin !== pin) throw new UnauthorizedException('PIN incorrecto');
  }

  // ─── Shared auto-increment ───────────────────────────────────────────────
  private async nextNumber(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
    const result = await tx.$queryRaw<{ n: number }[]>`
      UPDATE "Tenant" SET "creditNoteCounter" = "creditNoteCounter" + 1
      WHERE id = ${tenantId} RETURNING "creditNoteCounter" AS n`;
    return result[0].n;
  }

  // ─── Compute totals from items ───────────────────────────────────────────
  computeTotals(items: CreateCreditNoteFullDto['items']): {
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

  computePendingAmount(
    total: Prisma.Decimal,
    refunds: Array<{ amount: number }> = [],
    applications: Array<{ amount: number }> = [],
  ): Prisma.Decimal {
    const refundSum = refunds.reduce((s, r) => s.add(D(r.amount)), D(0));
    const appSum = applications.reduce((s, a) => s.add(D(a.amount)), D(0));
    const pending = total.sub(refundSum).sub(appSum);
    return Prisma.Decimal.max(pending, D(0));
  }

  // ─── KPIs ────────────────────────────────────────────────────────────────
  async kpis(tenantId: string) {
    const [total, pending, applied, amountAgg] = await Promise.all([
      this.prisma.creditNote.count({ where: { tenantId } }),
      this.prisma.creditNote.count({ where: { tenantId, status: 'ISSUED', pendingAmount: { gt: 0 } } }),
      this.prisma.creditNote.count({ where: { tenantId, status: 'APPLIED' } }),
      this.prisma.creditNote.aggregate({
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
    const where: Prisma.CreditNoteWhereInput = { tenantId };
    if (filters.status && filters.status !== 'ALL') where.status = filters.status;

    const page = filters.page ?? 1;
    const skip = (page - 1) * 50;

    const [data, total] = await Promise.all([
      this.prisma.creditNote.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: 50,
        skip,
      }),
      this.prisma.creditNote.count({ where }),
    ]);
    return { data, total, page };
  }

  async get(tenantId: string, id: string) {
    const note = await this.prisma.creditNote.findFirst({ where: { id, tenantId }, include: INCLUDE });
    if (!note) throw new NotFoundException('Nota de crédito no encontrada');
    return note;
  }

  async pendingCustomerInvoices(tenantId: string, customerId: string) {
    return this.prisma.creditSale.findMany({
      where: { tenantId, customerId, status: { not: 'PAID' }, balance: { gt: 0 } },
      include: { sale: { select: { invoiceNumber: true, ncf: true, total: true, createdAt: true } } },
      orderBy: { createdAt: 'asc' },
    });
  }

  // ─── Full accounting create (no PIN required) ────────────────────────────
  async createFull(tenantId: string, userId: string, dto: CreateCreditNoteFullDto) {
    if (!dto.items?.length) throw new BadRequestException('Debe incluir al menos un ítem');

    const { subtotal, discount, tax, total, lineData } = this.computeTotals(dto.items);
    const pendingAmount = this.computePendingAmount(total, dto.refunds, dto.applications);

    return this.prisma.$transaction(async (tx) => {
      const number = await this.nextNumber(tx, tenantId);

      const note = await tx.creditNote.create({
        data: {
          tenantId,
          number,
          reason: dto.creditNoteType ?? 'OTRO',
          creditNoteType: dto.creditNoteType ?? null,
          customerId: dto.customerId ?? null,
          date: dto.date ? new Date(dto.date) : new Date(),
          currency: dto.currency ?? 'DOP',
          notes: dto.notes ?? null,
          ncfType: 'B04',
          subtotal,
          discount,
          tax,
          total,
          pendingAmount,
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
          refunds: dto.refunds?.length
            ? {
                create: dto.refunds.map((r) => ({
                  bankAccountId: r.bankAccountId ?? null,
                  date: new Date(r.date),
                  amount: D(r.amount),
                  observations: r.observations ?? null,
                })),
              }
            : undefined,
          applications: dto.applications?.length
            ? {
                create: dto.applications.map((a) => ({
                  creditSaleId: a.creditSaleId ?? null,
                  saleRef: a.saleRef ?? null,
                  date: new Date(a.date),
                  amount: D(a.amount),
                  observations: a.observations ?? null,
                })),
              }
            : undefined,
        },
        include: INCLUDE,
      });

      // Apply to CreditSales (reduce balance)
      for (const app of dto.applications ?? []) {
        if (!app.creditSaleId) continue;
        const cs = await tx.creditSale.findFirst({ where: { id: app.creditSaleId, tenantId } });
        if (!cs) continue;
        const newBalance = Prisma.Decimal.max(cs.balance.sub(D(app.amount)), D(0));
        const newStatus = newBalance.lte(D(0)) ? 'PAID' : cs.status;
        await tx.creditSale.update({ where: { id: app.creditSaleId }, data: { balance: newBalance, status: newStatus as never } });
      }

      return note;
    });
  }

  // ─── Legacy POS create (PIN required when provided) ──────────────────────
  async create(tenantId: string, userId: string, input: CreateCreditNoteInput) {
    if (!input.reason?.trim()) throw new BadRequestException('La razón es obligatoria');
    if (!input.items?.length) throw new BadRequestException('Debe incluir al menos un ítem');
    if (input.pin) await this.verifyPin(tenantId, input.pin);

    return this.prisma.$transaction(async (tx) => {
      const number = await this.nextNumber(tx, tenantId);
      const total = D(input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0));

      return tx.creditNote.create({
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

  // ─── Cancel ──────────────────────────────────────────────────────────────
  async cancelNote(tenantId: string, id: string) {
    const note = await this.get(tenantId, id);
    if (note.status === 'CANCELLED') throw new BadRequestException('La nota ya está cancelada');
    return this.prisma.creditNote.update({ where: { id }, data: { status: 'CANCELLED' }, include: INCLUDE });
  }

  // Legacy cancel (POS path, needs PIN)
  async cancel(tenantId: string, id: string, pin: string) {
    if (pin) await this.verifyPin(tenantId, pin);
    return this.cancelNote(tenantId, id);
  }
}
