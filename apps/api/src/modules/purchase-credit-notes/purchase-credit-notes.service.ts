import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

export interface PCNLineDto {
  description: string;
  price: number;
  discountPct?: number;
  taxRate?: number;
  quantity?: number;
  observations?: string | null;
}

export interface PCNRefundDto {
  date: string;
  bankAccountId?: string | null;
  amount: number;
  observations?: string | null;
}

export interface PCNApplicationDto {
  supplierInvoiceId: string;
  amount: number;
}

export interface CreatePCNDto {
  supplierId?: string | null;
  date: string;
  notes?: string | null;
  lines: PCNLineDto[];
  refunds?: PCNRefundDto[];
  applications?: PCNApplicationDto[];
}

const INCLUDE = {
  supplier: { select: { id: true, name: true, rnc: true, phone: true } },
  lines: true,
  refunds: { include: { bankAccount: { select: { id: true, name: true } } } },
  applications: { include: { supplierInvoice: { select: { id: true, invoiceNumber: true, total: true, balance: true } } } },
} satisfies Prisma.PurchaseCreditNoteInclude;

@Injectable()
export class PurchaseCreditNotesService {
  constructor(private prisma: PrismaService) {}

  async nextNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.purchaseCreditNote.findFirst({
      where: { tenantId }, orderBy: { number: 'desc' }, select: { number: true },
    });
    return (last?.number ?? 0) + 1;
  }

  list(tenantId: string, status?: string) {
    return this.prisma.purchaseCreditNote.findMany({
      where: { tenantId, ...(status ? { status } : {}) },
      include: { supplier: { select: { id: true, name: true, rnc: true } } },
      orderBy: { date: 'desc' },
    });
  }

  async get(tenantId: string, id: string) {
    const pcn = await this.prisma.purchaseCreditNote.findFirst({ where: { id, tenantId }, include: INCLUDE });
    if (!pcn) throw new NotFoundException('Nota de crédito no encontrada');
    return pcn;
  }

  async pendingInvoices(tenantId: string, supplierId?: string) {
    return this.prisma.supplierInvoice.findMany({
      where: {
        tenantId,
        ...(supplierId ? { supplierId } : {}),
        status: { in: ['PENDING', 'PARTIAL'] },
      },
      select: { id: true, invoiceNumber: true, total: true, balance: true, date: true },
      orderBy: { date: 'desc' },
    });
  }

  async create(tenantId: string, dto: CreatePCNDto, createdById?: string) {
    const lines = (dto.lines ?? []).filter((l) => l.description?.trim() && (l.price ?? 0) > 0);
    if (lines.length === 0) throw new BadRequestException('Agrega al menos una línea con descripción y precio');

    const date = new Date(dto.date);
    if (isNaN(date.getTime())) throw new BadRequestException('Fecha inválida');

    // Compute totals
    let subtotal = D(0), discount = D(0), tax = D(0);
    const lineData = lines.map((l) => {
      const price = D(l.price);
      const qty = D(l.quantity ?? 1);
      const discPct = D(l.discountPct ?? 0);
      const taxRate = D(l.taxRate ?? 0);
      const base = price.mul(qty);
      const disc = base.mul(discPct).div(100);
      const afterDisc = base.sub(disc);
      const taxAmt = afterDisc.mul(taxRate).div(100);
      subtotal = subtotal.add(base);
      discount = discount.add(disc);
      tax = tax.add(taxAmt);
      return {
        description: l.description.trim(),
        price, discountPct: discPct, taxRate, quantity: qty,
        observations: l.observations?.trim() || null,
        total: afterDisc.add(taxAmt),
      };
    });
    const total = subtotal.sub(discount).add(tax);
    const number = await this.nextNumber(tenantId);

    return this.prisma.$transaction(async (tx) => {
      const pcn = await tx.purchaseCreditNote.create({
        data: {
          tenantId, number,
          supplierId: dto.supplierId || null,
          date, notes: dto.notes?.trim() || null,
          subtotal, discount, tax, total,
          status: 'ISSUED',
          createdById: createdById || null,
          lines: { create: lineData },
        },
        include: INCLUDE,
      });

      // Devoluciones de efectivo
      for (const r of dto.refunds ?? []) {
        if (!r.amount || r.amount <= 0) continue;
        await tx.purchaseCreditNoteRefund.create({
          data: {
            purchaseCreditNoteId: pcn.id,
            date: new Date(r.date),
            bankAccountId: r.bankAccountId || null,
            amount: D(r.amount),
            observations: r.observations?.trim() || null,
          },
        });
      }

      // Aplicaciones a facturas pendientes
      for (const a of dto.applications ?? []) {
        if (!a.supplierInvoiceId || !a.amount || a.amount <= 0) continue;
        const inv = await tx.supplierInvoice.findFirst({ where: { id: a.supplierInvoiceId, tenantId } });
        if (!inv) continue;
        const apply = D(Math.min(a.amount, Number(inv.balance)));
        if (apply.lte(0)) continue;
        await tx.purchaseCreditNoteApplication.create({
          data: { purchaseCreditNoteId: pcn.id, supplierInvoiceId: a.supplierInvoiceId, amount: apply },
        });
        const newBal = D(inv.balance).sub(apply);
        await tx.supplierInvoice.update({
          where: { id: a.supplierInvoiceId },
          data: { balance: newBal, status: newBal.lte(0) ? 'PAID' : 'PARTIAL' },
        });
        if (dto.supplierId) {
          await tx.supplier.update({ where: { id: dto.supplierId }, data: { balance: { decrement: apply } } });
        }
      }

      return tx.purchaseCreditNote.findUnique({ where: { id: pcn.id }, include: INCLUDE });
    });
  }

  async cancel(tenantId: string, id: string) {
    const pcn = await this.prisma.purchaseCreditNote.findFirst({ where: { id, tenantId } });
    if (!pcn) throw new NotFoundException('Nota de crédito no encontrada');
    if (pcn.status === 'CANCELLED') throw new BadRequestException('Ya está cancelada');
    return this.prisma.purchaseCreditNote.update({ where: { id }, data: { status: 'CANCELLED' }, include: INCLUDE });
  }
}
