import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

export interface RecurringPaymentLineDto {
  accountId: string;
  description?: string | null;
  price: number;
  taxRate?: number;
  quantity?: number;
}

export interface CreateRecurringPaymentDto {
  numberType?: string;
  bankAccountId?: string | null;
  paymentMethod?: string | null;
  notes?: string | null;
  contactType?: string | null;
  contactId?: string | null;
  contactName?: string | null;
  startDate: string;
  endDate?: string | null;
  frequency: number;
  lines: RecurringPaymentLineDto[];
}

const INCLUDE = {
  bankAccount: { select: { id: true, name: true, type: true } },
  lines: { include: { account: { select: { id: true, code: true, name: true } } } },
} satisfies Prisma.RecurringPaymentInclude;

@Injectable()
export class RecurringPaymentsService {
  constructor(private prisma: PrismaService) {}

  async nextNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.recurringPayment.findFirst({
      where: { tenantId },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    return (last?.number ?? 0) + 1;
  }

  async list(tenantId: string, status?: string) {
    return this.prisma.recurringPayment.findMany({
      where: { tenantId, ...(status ? { status } : {}) },
      include: INCLUDE,
      orderBy: { createdAt: 'desc' },
    });
  }

  async get(tenantId: string, id: string) {
    const rp = await this.prisma.recurringPayment.findFirst({
      where: { id, tenantId },
      include: INCLUDE,
    });
    if (!rp) throw new NotFoundException('Pago recurrente no encontrado');
    return rp;
  }

  async create(tenantId: string, dto: CreateRecurringPaymentDto, createdById?: string) {
    const lines = (dto.lines ?? []).filter((l) => l.accountId && (l.price ?? 0) > 0);
    if (lines.length === 0) throw new BadRequestException('Agrega al menos una línea con cuenta y precio');

    const startDate = new Date(dto.startDate);
    if (isNaN(startDate.getTime())) throw new BadRequestException('Fecha de inicio inválida');
    const endDate = dto.endDate ? new Date(dto.endDate) : null;
    const frequency = Number(dto.frequency ?? 1);
    if (frequency < 1) throw new BadRequestException('La frecuencia debe ser al menos 1 mes');

    if (dto.bankAccountId) {
      const ba = await this.prisma.bankAccount.findFirst({ where: { id: dto.bankAccountId, tenantId } });
      if (!ba) throw new BadRequestException('Cuenta bancaria no válida');
    }

    // Validate account IDs
    const accountIds = [...new Set(lines.map((l) => l.accountId))];
    const accounts = await this.prisma.account.findMany({ where: { tenantId, id: { in: accountIds } }, select: { id: true } });
    if (accounts.length !== accountIds.length) throw new BadRequestException('Una o más cuentas contables no son válidas');

    let subtotal = D(0);
    let taxTotal = D(0);
    const lineData = lines.map((l) => {
      const price = D(l.price);
      const qty = D(l.quantity ?? 1);
      const taxRate = D(l.taxRate ?? 0);
      const base = price.mul(qty);
      const tax = base.mul(taxRate).div(100);
      subtotal = subtotal.add(base);
      taxTotal = taxTotal.add(tax);
      return {
        accountId: l.accountId,
        description: l.description?.trim() || null,
        price,
        taxRate,
        quantity: qty,
        total: base.add(tax),
      };
    });
    const total = subtotal.add(taxTotal);
    const number = await this.nextNumber(tenantId);

    return this.prisma.recurringPayment.create({
      data: {
        tenantId,
        number,
        numberType: dto.numberType ?? 'GASTO',
        bankAccountId: dto.bankAccountId || null,
        paymentMethod: dto.paymentMethod?.trim() || null,
        notes: dto.notes?.trim() || null,
        contactType: dto.contactType || null,
        contactId: dto.contactId || null,
        contactName: dto.contactName?.trim() || null,
        startDate,
        endDate,
        frequency,
        status: 'ACTIVE',
        subtotal,
        tax: taxTotal,
        total,
        createdById: createdById || null,
        lines: { create: lineData },
      },
      include: INCLUDE,
    });
  }

  async updateStatus(tenantId: string, id: string, status: string) {
    const allowed = ['ACTIVE', 'PAUSED', 'ENDED'];
    if (!allowed.includes(status)) throw new BadRequestException('Estado inválido');
    const rp = await this.prisma.recurringPayment.findFirst({ where: { id, tenantId } });
    if (!rp) throw new NotFoundException('Pago recurrente no encontrado');
    return this.prisma.recurringPayment.update({ where: { id }, data: { status }, include: INCLUDE });
  }
}
