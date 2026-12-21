import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

export interface ReceivedPaymentLineDto {
  type: 'INVOICE' | 'OTHER';
  customerId?: string | null;
  customerName?: string | null;
  bankAccountId?: string | null;
  paymentMethod: string;
  date: string;
  amount: number;
  notes?: string | null;
  description?: string | null;
  creditSaleId?: string | null;
}

const INCLUDE = {
  customer: { select: { id: true, name: true } },
  bankAccount: { select: { id: true, name: true, type: true } },
} satisfies Prisma.ReceivedPaymentInclude;

@Injectable()
export class ReceivedPaymentsService {
  constructor(private prisma: PrismaService) {}

  async nextNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.receivedPayment.findFirst({
      where: { tenantId },
      orderBy: { number: 'desc' },
      select: { number: true },
    });
    return (last?.number ?? 0) + 1;
  }

  async list(tenantId: string, filters: { search?: string; page?: number } = {}) {
    const page = filters.page ?? 1;
    const skip = (page - 1) * 20;
    const where: Prisma.ReceivedPaymentWhereInput = { tenantId };

    if (filters.search) {
      const n = parseInt(filters.search);
      where.OR = [
        { customerName: { contains: filters.search, mode: 'insensitive' } },
        { customer: { name: { contains: filters.search, mode: 'insensitive' } } },
        ...(isNaN(n) ? [] : [{ number: n }]),
      ];
    }

    const [data, total] = await Promise.all([
      this.prisma.receivedPayment.findMany({
        where,
        include: INCLUDE,
        orderBy: { createdAt: 'desc' },
        take: 20,
        skip,
      }),
      this.prisma.receivedPayment.count({ where }),
    ]);

    return { data, total, page };
  }

  async get(tenantId: string, id: string) {
    const rp = await this.prisma.receivedPayment.findFirst({
      where: { id, tenantId },
      include: INCLUDE,
    });
    if (!rp) throw new NotFoundException('Pago recibido no encontrado');
    return rp;
  }

  async pendingInvoices(tenantId: string, customerId: string) {
    return this.prisma.creditSale.findMany({
      where: { tenantId, customerId, status: { not: 'PAID' } },
      include: {
        sale: { select: { invoiceNumber: true, ncf: true, total: true, createdAt: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async create(tenantId: string, dto: ReceivedPaymentLineDto) {
    const number = await this.nextNumber(tenantId);
    const D = (n: number) => new Prisma.Decimal(n);

    if (dto.type === 'INVOICE' && dto.creditSaleId) {
      const creditSale = await this.prisma.creditSale.findFirst({
        where: { id: dto.creditSaleId, tenantId },
        include: { installments: { where: { status: { not: 'PAID' } }, orderBy: { dueDate: 'asc' } } },
      });
      if (!creditSale) throw new BadRequestException('Venta a crédito no encontrada');

      const payAmt = D(dto.amount);
      const newBalance = Prisma.Decimal.max(creditSale.balance.sub(payAmt), D(0));
      const newStatus = newBalance.lte(D(0)) ? 'PAID' : creditSale.status === 'PAID' ? 'OPEN' : creditSale.status;

      return this.prisma.$transaction(async (tx) => {
        // Create CreditPayment
        const cp = await tx.creditPayment.create({
          data: {
            tenantId,
            creditSaleId: dto.creditSaleId!,
            amount: payAmt,
            method: dto.paymentMethod as never,
            receivedById: 'system',
            note: dto.notes ?? null,
          },
        });

        // Update CreditSale balance and status
        await tx.creditSale.update({
          where: { id: dto.creditSaleId! },
          data: { balance: newBalance, status: newStatus as never },
        });

        // Apply to installments oldest first
        let remaining = payAmt;
        for (const inst of creditSale.installments) {
          if (remaining.lte(D(0))) break;
          const instPending = inst.amount.sub(inst.paidAmount);
          const toApply = Prisma.Decimal.min(remaining, instPending);
          const newPaid = inst.paidAmount.add(toApply);
          const instStatus = newPaid.gte(inst.amount) ? 'PAID' : 'PARTIAL';
          await tx.installment.update({
            where: { id: inst.id },
            data: { paidAmount: newPaid, status: instStatus },
          });
          remaining = remaining.sub(toApply);
        }

        // Create ReceivedPayment
        const rp = await tx.receivedPayment.create({
          data: {
            tenantId,
            number,
            type: 'INVOICE',
            customerId: dto.customerId ?? null,
            customerName: dto.customerName ?? null,
            bankAccountId: dto.bankAccountId ?? null,
            paymentMethod: dto.paymentMethod,
            date: new Date(dto.date),
            amount: payAmt,
            notes: dto.notes ?? null,
            creditSaleId: dto.creditSaleId,
            creditPaymentId: cp.id,
          },
        });

        return rp;
      });
    }

    // OTHER type
    return this.prisma.receivedPayment.create({
      data: {
        tenantId,
        number,
        type: 'OTHER',
        customerId: dto.customerId ?? null,
        customerName: dto.customerName ?? null,
        bankAccountId: dto.bankAccountId ?? null,
        paymentMethod: dto.paymentMethod,
        date: new Date(dto.date),
        amount: new Prisma.Decimal(dto.amount),
        notes: dto.notes ?? null,
        description: dto.description ?? null,
      },
    });
  }

  /** Unified income list: ReceivedPayments + direct (non-credit) paid Sales */
  async listIncome(tenantId: string, filters: { search?: string; page?: number } = {}) {
    const page = filters.page ?? 1;
    const perPage = 20;

    const [payments, sales] = await Promise.all([
      this.prisma.receivedPayment.findMany({
        where: { tenantId },
        include: { customer: { select: { id: true, name: true } }, bankAccount: { select: { id: true, name: true, type: true } } },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
      this.prisma.sale.findMany({
        where: { tenantId, status: { not: 'VOIDED' }, paymentMethod: { not: 'CREDIT' } },
        select: { id: true, invoiceNumber: true, ncf: true, clientName: true, paymentMethod: true, total: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
        take: 500,
      }),
    ]);

    const normalizedPayments = payments.map((p) => ({
      id: p.id,
      source: 'PAYMENT' as const,
      reference: `PR-${String(p.number).padStart(6, '0')}`,
      type: p.type,
      customer: p.customer,
      customerName: p.customerName,
      bankAccount: p.bankAccount,
      date: p.date.toISOString(),
      createdAt: p.createdAt.toISOString(),
      amount: p.amount.toString(),
      reconciled: p.reconciled,
      description: p.description,
      creditSaleId: p.creditSaleId,
      paymentMethod: p.paymentMethod,
      invoiceNumber: null as string | null,
      ncf: null as string | null,
    }));

    const normalizedSales = sales.map((s) => ({
      id: s.id,
      source: 'SALE' as const,
      reference: s.invoiceNumber ? `F-${s.invoiceNumber}` : 'Venta',
      type: 'INVOICE' as const,
      customer: null as null,
      customerName: s.clientName,
      bankAccount: null as null,
      date: s.createdAt.toISOString(),
      createdAt: s.createdAt.toISOString(),
      amount: s.total.toString(),
      reconciled: true,
      description: `Factura ${s.invoiceNumber ?? ''}${s.ncf ? ' — ' + s.ncf : ''}`.trim(),
      creditSaleId: null as null,
      paymentMethod: s.paymentMethod,
      invoiceNumber: s.invoiceNumber,
      ncf: s.ncf,
    }));

    let all = [...normalizedPayments, ...normalizedSales];
    all.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    if (filters.search) {
      const q = filters.search.toLowerCase();
      all = all.filter(
        (e) =>
          (e.customerName ?? '').toLowerCase().includes(q) ||
          (e.reference ?? '').toLowerCase().includes(q) ||
          (e.invoiceNumber ?? '').toLowerCase().includes(q),
      );
    }

    const total = all.length;
    const skip = (page - 1) * perPage;
    const data = all.slice(skip, skip + perPage);
    return { data, total, page };
  }

  async remove(tenantId: string, id: string) {
    const rp = await this.prisma.receivedPayment.findFirst({ where: { id, tenantId } });
    if (!rp) throw new NotFoundException('Pago recibido no encontrado');

    if (rp.type === 'INVOICE' && rp.creditPaymentId && rp.creditSaleId) {
      await this.prisma.$transaction(async (tx) => {
        await tx.creditPayment.delete({ where: { id: rp.creditPaymentId! } });

        const creditSale = await tx.creditSale.findUnique({ where: { id: rp.creditSaleId! } });
        if (creditSale) {
          const restored = creditSale.balance.add(rp.amount);
          const status = creditSale.status === 'PAID' ? 'OPEN' : creditSale.status;
          await tx.creditSale.update({
            where: { id: rp.creditSaleId! },
            data: { balance: restored, status },
          });
        }

        await tx.receivedPayment.delete({ where: { id } });
      });
    } else {
      await this.prisma.receivedPayment.delete({ where: { id } });
    }

    return { deleted: true };
  }
}
