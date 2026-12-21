import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NcfType, Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

export interface RecurringSaleLineDto {
  productId?: string | null;
  description: string;
  quantity?: number;
  price: number;
  discountPct?: number;
  taxRate?: number;
}

export interface CreateRecurringSaleDto {
  customerId?: string | null;
  customerName?: string | null;
  ncfType?: string;
  generateAs?: string;
  paymentTermDays?: number | null;
  startDate: string;
  endDate?: string | null;
  frequency?: number;
  notes?: string | null;
  terms?: string | null;
  observations?: string | null;
  lines: RecurringSaleLineDto[];
}

const INCLUDE = {
  customer: { select: { id: true, name: true, docNumber: true } },
  lines: { include: { product: { select: { id: true, name: true, price: true } } } },
} satisfies Prisma.RecurringSaleInclude;

@Injectable()
export class RecurringSalesService {
  constructor(private prisma: PrismaService) {}

  async nextNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.recurringSale.findFirst({
      where: { tenantId },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    return (last?.number ?? 0) + 1;
  }

  async list(tenantId: string, status?: string) {
    return this.prisma.recurringSale.findMany({
      where: { tenantId, ...(status && status !== 'ALL' ? { status } : {}) },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async get(tenantId: string, id: string) {
    const rs = await this.prisma.recurringSale.findFirst({
      where: { id, tenantId },
      include: INCLUDE,
    });
    if (!rs) throw new NotFoundException('Factura recurrente no encontrada');
    return rs;
  }

  async create(tenantId: string, dto: CreateRecurringSaleDto) {
    const number = await this.nextNumber(tenantId);

    let subtotal = D(0), discount = D(0), tax = D(0);
    const linesData = dto.lines.map((l) => {
      const qty = D(l.quantity ?? 1);
      const price = D(l.price);
      const discPct = D(l.discountPct ?? 0);
      const taxRate = D(l.taxRate ?? 0);
      const gross = qty.mul(price);
      const discAmt = gross.mul(discPct).div(100);
      const taxable = gross.sub(discAmt);
      const taxAmt = taxable.mul(taxRate).div(100);
      const lineSubtotal = taxable.add(taxAmt);

      subtotal = subtotal.add(taxable);
      discount = discount.add(discAmt);
      tax = tax.add(taxAmt);

      return {
        productId: l.productId ?? null,
        description: l.description,
        quantity: qty,
        price,
        discountPct: discPct,
        taxRate,
        subtotal: lineSubtotal,
      };
    });

    const total = subtotal.add(tax);

    const ncfTypeValue = (dto.ncfType as NcfType) ?? NcfType.CONSUMIDOR_FINAL;

    return this.prisma.recurringSale.create({
      data: {
        tenantId,
        number,
        customerId: dto.customerId ?? null,
        customerName: dto.customerName ?? null,
        ncfType: ncfTypeValue,
        generateAs: dto.generateAs ?? 'DRAFT',
        paymentTermDays: dto.paymentTermDays ?? null,
        startDate: new Date(dto.startDate),
        endDate: dto.endDate ? new Date(dto.endDate) : null,
        frequency: dto.frequency ?? 1,
        notes: dto.notes ?? null,
        terms: dto.terms ?? null,
        observations: dto.observations ?? null,
        subtotal,
        discount,
        tax,
        total,
        lines: { create: linesData },
      },
      include: INCLUDE,
    });
  }

  async updateStatus(tenantId: string, id: string, status: string) {
    const allowed = ['ACTIVE', 'PAUSED', 'ENDED'];
    if (!allowed.includes(status)) {
      throw new Error(`Estado inválido: ${status}`);
    }
    const rs = await this.prisma.recurringSale.findFirst({ where: { id, tenantId } });
    if (!rs) throw new NotFoundException('Factura recurrente no encontrada');
    return this.prisma.recurringSale.update({ where: { id }, data: { status } });
  }
}
