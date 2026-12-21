import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

export interface ConduceItemInput {
  productId?: string | null;
  description: string;
  sku?: string | null;
  unit?: string | null;
  quantity: number;
  unitPrice: number;
  discountPct?: number;
  taxRate?: number;
  delivered?: boolean;
}

export interface CreateConduceDto {
  customerId?: string | null;
  saleId?: string | null;
  invoiceRef?: string | null;
  docType?: string;
  date?: string;
  dueDate?: string | null;
  notes?: string | null;
  terms?: string | null;
  items: ConduceItemInput[];
}

const INCLUDE = {
  items: true,
  customer: { select: { id: true, name: true, docNumber: true, phone: true, address: true } },
} satisfies Prisma.ConduceInclude;

@Injectable()
export class ConducesService {
  constructor(private prisma: PrismaService) {}

  private async nextNumber(tx: Prisma.TransactionClient, tenantId: string): Promise<number> {
    const result = await tx.$queryRaw<{ n: number }[]>`
      UPDATE "Tenant" SET "conduceCounter" = "conduceCounter" + 1
      WHERE id = ${tenantId} RETURNING "conduceCounter" AS n`;
    return result[0].n;
  }

  private computeTotals(items: ConduceItemInput[]) {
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
      return { qty, price, discPct, taxRate, lineTotal };
    });
    return { subtotal, discount, tax, total: subtotal.add(tax), lineData };
  }

  async kpis(tenantId: string) {
    const [total, draft, sent, delivered] = await Promise.all([
      this.prisma.conduce.count({ where: { tenantId } }),
      this.prisma.conduce.count({ where: { tenantId, status: 'DRAFT' } }),
      this.prisma.conduce.count({ where: { tenantId, status: 'SENT' } }),
      this.prisma.conduce.count({ where: { tenantId, status: 'DELIVERED' } }),
    ]);
    return { total, draft, sent, delivered };
  }

  async list(tenantId: string, filters: { status?: string; docType?: string; page?: number } = {}) {
    const where: Prisma.ConduceWhereInput = { tenantId };
    if (filters.status && filters.status !== 'ALL') where.status = filters.status;
    if (filters.docType && filters.docType !== 'ALL') where.docType = filters.docType;

    const page = filters.page ?? 1;
    const skip = (page - 1) * 50;

    const [data, total] = await Promise.all([
      this.prisma.conduce.findMany({ where, include: INCLUDE, orderBy: { createdAt: 'desc' }, take: 50, skip }),
      this.prisma.conduce.count({ where }),
    ]);
    return { data, total, page };
  }

  async get(tenantId: string, id: string) {
    const c = await this.prisma.conduce.findFirst({ where: { id, tenantId }, include: INCLUDE });
    if (!c) throw new NotFoundException('Conduce no encontrado');
    return c;
  }

  async nextNumberPreview(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { conduceCounter: true } });
    return { next: (tenant?.conduceCounter ?? 0) + 1 };
  }

  async create(tenantId: string, userId: string, dto: CreateConduceDto) {
    if (!dto.items?.length) throw new BadRequestException('Debe incluir al menos un ítem');
    const { subtotal, discount, tax, total, lineData } = this.computeTotals(dto.items);

    return this.prisma.$transaction(async (tx) => {
      const number = await this.nextNumber(tx, tenantId);
      return tx.conduce.create({
        data: {
          tenantId,
          number,
          docType: dto.docType ?? 'CONDUCE',
          customerId: dto.customerId ?? null,
          saleId: dto.saleId ?? null,
          invoiceRef: dto.invoiceRef ?? null,
          date: dto.date ? new Date(dto.date) : new Date(),
          dueDate: dto.dueDate ? new Date(dto.dueDate) : null,
          notes: dto.notes ?? null,
          terms: dto.terms ?? null,
          subtotal,
          discount,
          tax,
          total,
          createdById: userId,
          items: {
            create: dto.items.map((item, i) => ({
              productId: item.productId ?? null,
              description: item.description,
              sku: item.sku ?? null,
              unit: item.unit ?? 'Und.',
              quantity: lineData[i].qty,
              unitPrice: lineData[i].price,
              discountPct: lineData[i].discPct,
              taxRate: lineData[i].taxRate,
              total: lineData[i].lineTotal,
              delivered: item.delivered ?? false,
            })),
          },
        },
        include: INCLUDE,
      });
    });
  }

  async updateStatus(tenantId: string, id: string, status: string) {
    const allowed = ['DRAFT', 'SENT', 'DELIVERED', 'CANCELLED'];
    if (!allowed.includes(status)) throw new BadRequestException('Estado inválido');
    const c = await this.get(tenantId, id);
    if (c.status === 'CANCELLED') throw new BadRequestException('El conduce está cancelado');
    return this.prisma.conduce.update({ where: { id }, data: { status }, include: INCLUDE });
  }

  async markDelivered(tenantId: string, id: string) {
    return this.updateStatus(tenantId, id, 'DELIVERED');
  }

  async cancel(tenantId: string, id: string) {
    return this.updateStatus(tenantId, id, 'CANCELLED');
  }
}
