import {
  Injectable,
  BadRequestException,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService, AuditActor } from '../../common/audit.module';
import { PaymentMethod, Prisma } from '@prisma/client';
import { buildSpreadsheet, type SheetColumn } from '../../common/spreadsheet.util';
import { buildIT1Excel, type IT1ExcelData } from '../../common/it1-excel.util';

/** DGII expense classification codes for Formato 606. */
export const DGII_EXPENSE_CATEGORIES: Record<string, string> = {
  '01': 'Gastos de personal',
  '02': 'Gastos por trabajos, suministros y servicios',
  '03': 'Arrendamientos',
  '04': 'Gastos de activos fijos',
  '05': 'Gastos de representación',
  '06': 'Otras deducciones admitidas',
  '07': 'Gastos financieros',
  '08': 'Gastos extraordinarios',
  '09': 'Compras y gastos que forman parte del costo de venta',
  '10': 'Adquisiciones de activos',
  '11': 'Gastos de seguros',
};

interface PurchaseInput {
  supplierRnc: string;
  supplierName: string;
  ncf: string;
  ncfType?: string;
  expenseCategory: string;
  date: string;
  subtotal: number;
  itbis?: number;
  itbisRetenido?: number;
  isrRetenido?: number;
  total: number;
  paymentMethod?: PaymentMethod;
  notes?: string;
}

function monthRange(year: number, month: number) {
  const from = new Date(Date.UTC(year, month - 1, 1));
  const to = new Date(Date.UTC(year, month, 1));
  return { from, to };
}

function fmtDate(d: Date): string {
  return d.toISOString().slice(0, 10).replace(/-/g, ''); // AAAAMMDD
}

@Injectable()
export class AccountingService {
  constructor(
    private prisma: PrismaService,
    private audit: AuditService,
  ) {}

  // ───────────────────── Conciliación de cajas ─────────────────────

  async listReconciliations(
    tenantId: string,
    filters: { from?: string; to?: string; status?: string },
  ) {
    const where: Prisma.CashReconciliationWhereInput = { tenantId };
    if (filters.status && filters.status !== 'ALL') where.status = filters.status;
    if (filters.from || filters.to) {
      where.createdAt = {};
      if (filters.from) where.createdAt.gte = new Date(filters.from);
      if (filters.to) {
        const end = new Date(filters.to);
        end.setHours(23, 59, 59, 999);
        where.createdAt.lte = end;
      }
    }
    return this.prisma.cashReconciliation.findMany({
      where,
      include: {
        cashSession: {
          select: {
            openedAt: true,
            closedAt: true,
            openingBalance: true,
            user: { select: { name: true, username: true } },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async reviewReconciliation(
    tenantId: string,
    id: string,
    actor: AuditActor,
    data: { status: 'APPROVED' | 'OBSERVED'; reviewNotes?: string },
  ) {
    if (!['APPROVED', 'OBSERVED'].includes(data.status)) {
      throw new BadRequestException('status debe ser APPROVED u OBSERVED');
    }
    const rec = await this.prisma.cashReconciliation.findFirst({ where: { id, tenantId } });
    if (!rec) throw new NotFoundException('Conciliación no encontrada');

    const updated = await this.prisma.cashReconciliation.update({
      where: { id },
      data: {
        status: data.status,
        reviewNotes: data.reviewNotes?.trim() || null,
        reviewedById: actor.sub,
        reviewedAt: new Date(),
      },
    });
    this.audit.log(actor, `RECONCILIATION_${data.status}`, tenantId, {
      reconciliationId: id,
      difference: rec.difference,
      notes: data.reviewNotes,
    });
    return updated;
  }

  // ───────────────────── Compras / gastos (606) ─────────────────────

  async listPurchases(tenantId: string, filters: { year?: number; month?: number }) {
    const where: Prisma.PurchaseWhereInput = { tenantId };
    if (filters.year && filters.month) {
      const { from, to } = monthRange(filters.year, filters.month);
      where.date = { gte: from, lt: to };
    }
    return this.prisma.purchase.findMany({ where, orderBy: { date: 'desc' }, take: 500 });
  }

  async createPurchase(tenantId: string, createdById: string, data: PurchaseInput) {
    this.validatePurchase(data);

    // Auto-compute retenciones from fiscal config when the caller didn't supply them.
    // Explicit values (even 0) in the DTO override the config — the user has
    // the final say; config just fills in the blank for typical cases.
    let itbisRetenido = data.itbisRetenido ?? null;
    let isrRetenido   = data.isrRetenido   ?? null;

    if (itbisRetenido === null || isrRetenido === null) {
      const fiscalCfg = await this.prisma.tenantFiscalConfig.findUnique({ where: { tenantId } });
      if (itbisRetenido === null) {
        itbisRetenido = (fiscalCfg?.applyItbisRetention && data.itbis)
          ? parseFloat((data.itbis * Number(fiscalCfg.itbisRetentionPct) / 100).toFixed(2))
          : 0;
      }
      if (isrRetenido === null) {
        isrRetenido = (fiscalCfg?.applyIsrRetention)
          ? parseFloat((data.subtotal * Number(fiscalCfg.isrRetentionPct) / 100).toFixed(2))
          : 0;
      }
    }

    return this.prisma.purchase.create({
      data: {
        tenantId,
        createdById,
        supplierRnc: data.supplierRnc.replace(/\D/g, ''),
        supplierName: data.supplierName.trim(),
        ncf: data.ncf.trim().toUpperCase(),
        ncfType: data.ncfType ?? 'B01',
        expenseCategory: data.expenseCategory,
        date: new Date(data.date),
        subtotal: data.subtotal,
        itbis: data.itbis ?? 0,
        itbisRetenido,
        isrRetenido,
        total: data.total,
        paymentMethod: data.paymentMethod ?? PaymentMethod.CASH,
        notes: data.notes?.trim() || null,
      },
    });
  }

  async updatePurchase(tenantId: string, id: string, data: Partial<PurchaseInput>) {
    const purchase = await this.prisma.purchase.findFirst({ where: { id, tenantId } });
    if (!purchase) throw new NotFoundException('Compra no encontrada');
    await this.assertPeriodOpen(tenantId, purchase.date);
    return this.prisma.purchase.update({
      where: { id },
      data: {
        supplierRnc: data.supplierRnc ? data.supplierRnc.replace(/\D/g, '') : undefined,
        supplierName: data.supplierName?.trim(),
        ncf: data.ncf?.trim().toUpperCase(),
        ncfType: data.ncfType,
        expenseCategory: data.expenseCategory,
        date: data.date ? new Date(data.date) : undefined,
        subtotal: data.subtotal,
        itbis: data.itbis,
        itbisRetenido: data.itbisRetenido,
        isrRetenido: data.isrRetenido,
        total: data.total,
        paymentMethod: data.paymentMethod,
        notes: data.notes !== undefined ? data.notes?.trim() || null : undefined,
      },
    });
  }

  async deletePurchase(tenantId: string, id: string) {
    const purchase = await this.prisma.purchase.findFirst({ where: { id, tenantId } });
    if (!purchase) throw new NotFoundException('Compra no encontrada');
    await this.assertPeriodOpen(tenantId, purchase.date);
    return this.prisma.purchase.delete({ where: { id } });
  }

  private validatePurchase(data: PurchaseInput) {
    const rnc = data.supplierRnc?.replace(/\D/g, '') ?? '';
    if (rnc.length !== 9 && rnc.length !== 11) {
      throw new BadRequestException('RNC del proveedor debe tener 9 u 11 dígitos');
    }
    if (!data.supplierName?.trim()) throw new BadRequestException('Nombre del proveedor requerido');
    if (!data.ncf?.trim()) throw new BadRequestException('NCF del proveedor requerido');
    if (!DGII_EXPENSE_CATEGORIES[data.expenseCategory]) {
      throw new BadRequestException('Categoría de gasto DGII inválida (01-11)');
    }
    if (!data.date || isNaN(new Date(data.date).getTime())) {
      throw new BadRequestException('Fecha inválida');
    }
    if (typeof data.total !== 'number' || data.total <= 0) {
      throw new BadRequestException('Total debe ser mayor a 0');
    }
  }

  private async assertPeriodOpen(tenantId: string, date: Date) {
    const period = await this.prisma.accountingPeriod.findUnique({
      where: {
        tenantId_year_month: {
          tenantId,
          year: date.getUTCFullYear(),
          month: date.getUTCMonth() + 1,
        },
      },
    });
    if (period && period.status !== 'OPEN') {
      throw new ConflictException(
        `El período ${period.year}-${String(period.month).padStart(2, '0')} está cerrado — no se puede modificar`,
      );
    }
  }

  // ───────────────────── Asientos / movimientos manuales ─────────────────────

  async listEntries(tenantId: string, filters: { year?: number; month?: number }) {
    const where: Prisma.AccountingEntryWhereInput = { tenantId };
    if (filters.year && filters.month) {
      const { from, to } = monthRange(filters.year, filters.month);
      where.date = { gte: from, lt: to };
    }
    return this.prisma.accountingEntry.findMany({ where, orderBy: { date: 'desc' }, take: 300 });
  }

  async createEntry(
    tenantId: string,
    createdById: string,
    data: { date: string; type: 'INCOME' | 'EXPENSE' | 'ADJUSTMENT'; category: string; amount: number; description?: string },
  ) {
    if (!data.date) throw new BadRequestException('La fecha es obligatoria');
    if (!data.category?.trim()) throw new BadRequestException('La categoría es obligatoria');
    if (!data.amount || data.amount <= 0) throw new BadRequestException('El monto debe ser mayor que cero');
    const date = new Date(data.date);
    await this.assertPeriodOpen(tenantId, date);
    return this.prisma.accountingEntry.create({
      data: {
        tenantId,
        date,
        type: data.type,
        category: data.category.trim(),
        amount: new Prisma.Decimal(data.amount),
        description: data.description?.trim() || null,
        createdById,
      },
    });
  }

  async deleteEntry(tenantId: string, id: string) {
    const entry = await this.prisma.accountingEntry.findFirst({ where: { id, tenantId } });
    if (!entry) throw new NotFoundException('Movimiento no encontrado');
    await this.assertPeriodOpen(tenantId, entry.date);
    await this.prisma.accountingEntry.delete({ where: { id } });
    return { deleted: true };
  }

  /** Drill-down: transacciones que componen una cifra del mes. */
  async transactions(tenantId: string, year: number, month: number, kind: string) {
    const { from, to } = monthRange(year, month);
    if (kind === 'sales') {
      const sales = await this.prisma.sale.findMany({
        where: { tenantId, status: { not: 'VOIDED' }, createdAt: { gte: from, lt: to } },
        select: { id: true, invoiceNumber: true, ncf: true, total: true, itbis: true, paymentMethod: true, clientName: true, createdAt: true },
        orderBy: { createdAt: 'desc' },
      });
      return { kind, rows: sales };
    }
    if (kind === 'purchases') {
      const rows = await this.prisma.purchase.findMany({
        where: { tenantId, date: { gte: from, lt: to } },
        orderBy: { date: 'desc' },
      });
      return { kind, rows };
    }
    if (kind === 'credit-payments') {
      const rows = await this.prisma.creditPayment.findMany({
        where: { tenantId, createdAt: { gte: from, lt: to } },
        select: { id: true, amount: true, method: true, isDownPayment: true, createdAt: true, creditSale: { select: { customer: { select: { name: true } } } } },
        orderBy: { createdAt: 'desc' },
      });
      return { kind, rows };
    }
    if (kind === 'entries') {
      const rows = await this.prisma.accountingEntry.findMany({
        where: { tenantId, date: { gte: from, lt: to } },
        orderBy: { date: 'desc' },
      });
      return { kind, rows };
    }
    throw new BadRequestException('Tipo de transacción inválido');
  }

  // ───────────────────── Reportes DGII ─────────────────────

  /** Formato 606 (compras) — filas + TXT pipe-delimited para carga en DGII. */
  async report606(tenantId: string, year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const purchases = await this.prisma.purchase.findMany({
      where: { tenantId, date: { gte: from, lt: to } },
      orderBy: { date: 'asc' },
    });

    const rows = purchases.map((p) => ({
      rncCedula: p.supplierRnc,
      tipoId: p.supplierRnc.length === 9 ? '1' : '2',
      tipoBienServicio: p.expenseCategory,
      ncf: p.ncf,
      fecha: fmtDate(p.date),
      montoFacturado: parseFloat((p.total - p.itbis).toFixed(2)),
      itbisFacturado: p.itbis,
      itbisRetenido: p.itbisRetenido,
      isrRetenido: p.isrRetenido,
      total: p.total,
      proveedor: p.supplierName,
    }));

    const txt = rows
      .map((r) =>
        [
          r.rncCedula,
          r.tipoId,
          r.tipoBienServicio,
          r.ncf,
          '', // NCF modificado
          r.fecha,
          '', // fecha pago
          r.montoFacturado.toFixed(2),
          r.itbisFacturado.toFixed(2),
          r.itbisRetenido.toFixed(2),
          r.isrRetenido.toFixed(2),
        ].join('|'),
      )
      .join('\n');

    return {
      period: `${year}${String(month).padStart(2, '0')}`,
      count: rows.length,
      totals: {
        montoFacturado: sum(rows.map((r) => r.montoFacturado)),
        itbis: sum(rows.map((r) => r.itbisFacturado)),
        itbisRetenido: sum(rows.map((r) => r.itbisRetenido)),
        isrRetenido: sum(rows.map((r) => r.isrRetenido)),
      },
      rows,
      txt,
    };
  }

  /** Formato 607 (ventas) — ventas COMPLETED del mes con NCF. */
  async report607(tenantId: string, year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const sales = await this.prisma.sale.findMany({
      where: { tenantId, status: 'COMPLETED', createdAt: { gte: from, lt: to } },
      orderBy: { createdAt: 'asc' },
      select: {
        invoiceNumber: true,
        ncf: true,
        clientRnc: true,
        clientName: true,
        total: true,
        itbis: true,
        paymentMethod: true,
        createdAt: true,
      },
    });

    const rows = sales
      .filter((s) => s.ncf) // el 607 reporta comprobantes fiscales emitidos
      .map((s) => ({
        rncCedula: s.clientRnc ?? '',
        tipoId: s.clientRnc ? (s.clientRnc.length === 9 ? '1' : '2') : '3',
        ncf: s.ncf!,
        tipoIngreso: '01', // ingresos por operaciones
        fecha: fmtDate(s.createdAt),
        montoFacturado: parseFloat((s.total - s.itbis).toFixed(2)),
        itbisFacturado: s.itbis,
        efectivo: s.paymentMethod === 'CASH' ? s.total : 0,
        tarjeta: s.paymentMethod === 'CARD' ? s.total : 0,
        transferencia: s.paymentMethod === 'TRANSFER' ? s.total : 0,
        total: s.total,
        cliente: s.clientName ?? '',
        factura: s.invoiceNumber,
      }));

    const txt = rows
      .map((r) =>
        [
          r.rncCedula,
          r.tipoId,
          r.ncf,
          '', // NCF modificado
          r.tipoIngreso,
          r.fecha,
          r.montoFacturado.toFixed(2),
          r.itbisFacturado.toFixed(2),
          r.efectivo.toFixed(2),
          r.tarjeta.toFixed(2),
          r.transferencia.toFixed(2),
        ].join('|'),
      )
      .join('\n');

    return {
      period: `${year}${String(month).padStart(2, '0')}`,
      count: rows.length,
      salesWithoutNcf: sales.length - rows.length,
      totals: {
        montoFacturado: sum(rows.map((r) => r.montoFacturado)),
        itbis: sum(rows.map((r) => r.itbisFacturado)),
        total: sum(rows.map((r) => r.total)),
      },
      rows,
      txt,
    };
  }

  /** Formato 608 (NCF anulados). */
  async report608(tenantId: string, year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const voided = await this.prisma.sale.findMany({
      where: {
        tenantId,
        status: 'VOIDED',
        ncf: { not: null },
        voidedAt: { gte: from, lt: to },
      },
      orderBy: { voidedAt: 'asc' },
      select: { ncf: true, voidedAt: true, voidReason: true, invoiceNumber: true, total: true },
    });

    const rows = voided.map((s) => ({
      ncf: s.ncf!,
      fecha: fmtDate(s.voidedAt!),
      // Tipo de anulación DGII: 02 = errores de impresión / 04 = corrección de
      // la información — se usa 02 por defecto; el contable puede ajustarlo.
      tipoAnulacion: '02',
      motivo: s.voidReason ?? '',
      factura: s.invoiceNumber,
      total: s.total,
    }));

    const txt = rows.map((r) => [r.ncf, r.fecha, r.tipoAnulacion].join('|')).join('\n');

    return {
      period: `${year}${String(month).padStart(2, '0')}`,
      count: rows.length,
      rows,
      txt,
    };
  }

  /** Pre-cálculo IT-1: ITBIS cobrado − ITBIS adelantado en compras. */
  async itbisSummary(tenantId: string, year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const [salesAgg, purchasesAgg] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { tenantId, status: 'COMPLETED', createdAt: { gte: from, lt: to } },
        _sum: { itbis: true, total: true },
        _count: true,
      }),
      this.prisma.purchase.aggregate({
        where: { tenantId, date: { gte: from, lt: to } },
        _sum: { itbis: true, itbisRetenido: true, total: true },
        _count: true,
      }),
    ]);

    const itbisCobrado = salesAgg._sum.itbis ?? 0;
    const itbisAdelantado = purchasesAgg._sum.itbis ?? 0;
    const balance = parseFloat((itbisCobrado - itbisAdelantado).toFixed(2));

    return {
      period: `${year}-${String(month).padStart(2, '0')}`,
      ventas: {
        count: salesAgg._count,
        total: salesAgg._sum.total ?? 0,
        itbisCobrado,
      },
      compras: {
        count: purchasesAgg._count,
        total: purchasesAgg._sum.total ?? 0,
        itbisAdelantado,
        itbisRetenido: purchasesAgg._sum.itbisRetenido ?? 0,
      },
      balance,
      aPagar: balance > 0 ? balance : 0,
      aFavor: balance < 0 ? Math.abs(balance) : 0,
      // Resumen presentable del IT-1 (texto descargable).
      txt: [
        `DECLARACION ITBIS (IT-1) - PERIODO ${year}-${String(month).padStart(2, '0')}`,
        `ITBIS cobrado en ventas:     ${itbisCobrado.toFixed(2)}`,
        `ITBIS adelantado en compras: ${itbisAdelantado.toFixed(2)}`,
        `ITBIS retenido:              ${(purchasesAgg._sum.itbisRetenido ?? 0).toFixed(2)}`,
        `----------------------------------------`,
        balance >= 0
          ? `ITBIS A PAGAR:               ${balance.toFixed(2)}`
          : `SALDO A FAVOR:               ${Math.abs(balance).toFixed(2)}`,
      ].join('\n'),
    };
  }

  /**
   * Retenciones de ITBIS e ISR practicadas a proveedores (base para Formato 623 /
   * IR-17). Agrupa las compras del mes que tengan retención > 0.
   */
  async retentionsReport(tenantId: string, year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const purchases = await this.prisma.purchase.findMany({
      where: {
        tenantId,
        date: { gte: from, lt: to },
        OR: [{ itbisRetenido: { gt: 0 } }, { isrRetenido: { gt: 0 } }],
      },
      orderBy: { date: 'asc' },
    });

    const rows = purchases.map((p) => ({
      rncCedula: p.supplierRnc,
      tipoId: p.supplierRnc.length === 9 ? '1' : '2',
      proveedor: p.supplierName,
      ncf: p.ncf,
      fecha: fmtDate(p.date),
      montoFacturado: parseFloat((p.total - p.itbis).toFixed(2)),
      itbisRetenido: p.itbisRetenido,
      isrRetenido: p.isrRetenido,
    }));

    const txt = rows
      .map((r) =>
        [r.rncCedula, r.tipoId, r.ncf, r.fecha, r.montoFacturado.toFixed(2), r.itbisRetenido.toFixed(2), r.isrRetenido.toFixed(2)].join('|'),
      )
      .join('\n');

    return {
      period: `${year}${String(month).padStart(2, '0')}`,
      count: rows.length,
      totals: {
        itbisRetenido: sum(rows.map((r) => r.itbisRetenido)),
        isrRetenido: sum(rows.map((r) => r.isrRetenido)),
      },
      rows,
      txt,
    };
  }

  /**
   * IT-1 completo con Anexo A — datos estructurados para el formulario interactivo.
   * Calcula automáticamente las casillas de la declaración mensual de ITBIS.
   */
  async it1FullReport(tenantId: string, year: number, month: number) {
    const { from, to } = monthRange(year, month);
    const MESES = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];
    const r2 = (n: number) => Math.round(n * 100) / 100;

    const [tenant, salesAll, purchasesAgg, purchasesRet] = await Promise.all([
      this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { name: true, rnc: true, phone: true } }),
      this.prisma.sale.findMany({
        where: { tenantId, status: 'COMPLETED', createdAt: { gte: from, lt: to } },
        select: { ncf: true, total: true, itbis: true, paymentMethod: true, clientRnc: true },
      }),
      this.prisma.purchase.aggregate({
        where: { tenantId, date: { gte: from, lt: to } },
        _sum: { itbis: true, itbisRetenido: true, isrRetenido: true, total: true },
        _count: true,
      }),
      this.prisma.purchase.aggregate({
        where: { tenantId, date: { gte: from, lt: to }, itbisRetenido: { gt: 0 } },
        _sum: { itbisRetenido: true },
        _count: true,
      }),
    ]);

    const salesWithNcf = salesAll.filter((s) => s.ncf);

    const NCF_LABELS: Record<string, string> = {
      B01: 'Crédito Fiscal', B02: 'Consumidor Final',
      B14: 'Regímenes Especiales', B15: 'Gubernamental', B16: 'Exportaciones',
    };
    const byNcf = new Map<string, { count: number; monto: number; itbis: number }>();
    for (const s of salesWithNcf) {
      const prefix = (s.ncf ?? '').slice(0, 3);
      const e = byNcf.get(prefix) ?? { count: 0, monto: 0, itbis: 0 };
      byNcf.set(prefix, { count: e.count + 1, monto: e.monto + (s.total - s.itbis), itbis: e.itbis + s.itbis });
    }
    const ventasPorNcf = [...byNcf.entries()].map(([prefix, d]) => ({
      ncf: prefix, descripcion: NCF_LABELS[prefix] ?? prefix,
      count: d.count, montoFacturado: r2(d.monto), itbis: r2(d.itbis), total: r2(d.monto + d.itbis),
    }));

    // Casillas IT-1
    const c10 = r2(sum(salesWithNcf.map((s) => s.total - s.itbis))); // Gravadas 18%
    const c15 = r2(sum(salesWithNcf.map((s) => s.itbis)));           // ITBIS cobrado 18%
    const c20 = c15;                                                   // Total ITBIS cobrado
    const c21 = r2(purchasesAgg._sum.itbis ?? 0);                     // ITBIS compras locales
    const c25 = c21;                                                   // Total ITBIS deducible
    const c26 = r2(Math.max(0, c20 - c25));                          // Impuesto previo a pagar
    const c27 = r2(Math.max(0, c25 - c20));                          // Saldo a favor previo
    const c33 = r2(purchasesRet._sum.itbisRetenido ?? 0);            // Pagos computables por retenciones
    const aPagar = r2(Math.max(0, c26 - c33));
    const c34 = r2(Math.max(0, c27 + c33 - c26));                   // Nuevo saldo a favor
    const isrRetenido = r2(purchasesAgg._sum.isrRetenido ?? 0);

    return {
      period: `${year}${String(month).padStart(2, '0')}`,
      periodoDisplay: `${MESES[month - 1]}/${year}`,
      fechaLimite: `20/${String(month === 12 ? 1 : month + 1).padStart(2, '0')}/${month === 12 ? year + 1 : year}`,
      tenant: { name: tenant?.name ?? '', rnc: tenant?.rnc ?? '', phone: tenant?.phone ?? '' },
      ventas: {
        total: salesAll.length,
        withNcf: salesWithNcf.length,
        sinNcf: salesAll.length - salesWithNcf.length,
        totalConItbis: r2(sum(salesWithNcf.map((s) => s.total))),
        totalSinItbis: c10,
        itbisCobrado: c15,
      },
      compras: { count: purchasesAgg._count, itbisAdelantado: c21, itbisRetenido: c33, isrRetenido },
      ventasPorNcf,
      casillas: { c10, c15, c20, c21, c25, c26, c27, c33, c34, aPagar },
    };
  }

  /**
   * Genera la descarga de un formato DGII (.txt oficial o .xlsx legible).
   * `kind` = '606' | '607' | '608' | 'it1' | '623'.
   */
  async reportExport(
    tenantId: string,
    kind: string,
    year: number,
    month: number,
    format: 'txt' | 'xlsx',
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const period = `${year}${String(month).padStart(2, '0')}`;
    const stamp = `${kind}_${period}`;

    // IT-1 xlsx: generador propio con dos hojas y formato DGII completo
    if (kind === 'it1' && format === 'xlsx') {
      const r = await this.it1FullReport(tenantId, year, month);
      const c = r.casillas;
      const ncfMap = new Map(r.ventasPorNcf.map((v) => [v.ncf, v]));
      const g = (prefix: string) => ({ count: ncfMap.get(prefix)?.count ?? 0, monto: ncfMap.get(prefix)?.total ?? 0 });
      const excelData: IT1ExcelData = {
        rnc: r.tenant.rnc, razonSocial: r.tenant.name, nombreComercial: r.tenant.name,
        telefono: r.tenant.phone, periodo: r.periodoDisplay, fechaLimite: r.fechaLimite,
        ncf: { b01: g('B01'), b02: g('B02'), b03: g('B03'), b04: g('B04'), b12: g('B12'), b14: g('B14'), b15: g('B15'), b16: g('B16'), otros: { count: 0, monto: 0 } },
        ventas: { totalConItbis: r.ventas.totalConItbis },
        retenciones: c.c33,
        c39TF: 0, c39Monto: 0, c40TF: 0, c40Monto: 0, c44: 0,
        c2: 0, c3: 0, c4: 0, c5: 0, c8: 0,
        itbisComprasLocales: c.c21,
        c11: c.c10, c16: c.c15, c21: c.c20, c22: c.c21, c25: c.c25,
        c26: c.c26, c27: c.c27, c28: 0, c29: 0, c30: c.c33, c31: 0, c32: 0,
        c33: Math.max(0, c.c26 - c.c33), c34: c.c34,
        c35pct: 0, c35: 0, c36pct: 0, c36: 0, c37: 0,
        totalGeneral: Math.max(0, c.c26 - c.c33),
      };
      const buffer = await buildIT1Excel(excelData);
      return { buffer, filename: `IT1_${period}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
    }

    const build = async (): Promise<{ txt: string; columns: SheetColumn[]; rows: Record<string, unknown>[] }> => {
      switch (kind) {
        case '606': {
          const r = await this.report606(tenantId, year, month);
          return { txt: r.txt, columns: COLS_606, rows: r.rows as unknown as Record<string, unknown>[] };
        }
        case '607': {
          const r = await this.report607(tenantId, year, month);
          return { txt: r.txt, columns: COLS_607, rows: r.rows as unknown as Record<string, unknown>[] };
        }
        case '608': {
          const r = await this.report608(tenantId, year, month);
          return { txt: r.txt, columns: COLS_608, rows: r.rows as unknown as Record<string, unknown>[] };
        }
        case '623': {
          const r = await this.retentionsReport(tenantId, year, month);
          return { txt: r.txt, columns: COLS_623, rows: r.rows as unknown as Record<string, unknown>[] };
        }
        case 'it1': {
          const itbisSummary = await this.itbisSummary(tenantId, year, month);
          return { txt: itbisSummary.txt, columns: COLS_IT1, rows: [] };
        }
        default:
          throw new BadRequestException('Formato no válido');
      }
    };

    const { txt, columns, rows } = await build();
    if (format === 'xlsx') {
      const buffer = await buildSpreadsheet('xlsx', kind.toUpperCase(), columns, rows);
      return {
        buffer,
        filename: `${stamp}.xlsx`,
        contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      };
    }
    return { buffer: Buffer.from(txt, 'utf8'), filename: `${stamp}.txt`, contentType: 'text/plain; charset=utf-8' };
  }

  async exportIT1WithEdits(
    tenantId: string,
    year: number,
    month: number,
    edits: Record<string, number>,
  ): Promise<{ buffer: Buffer; filename: string; contentType: string }> {
    const r = await this.it1FullReport(tenantId, year, month);
    const c = r.casillas;
    const period = `${year}${String(month).padStart(2, '0')}`;
    const ncfMap = new Map(r.ventasPorNcf.map((v) => [v.ncf, v]));
    const g = (prefix: string) => ({ count: ncfMap.get(prefix)?.count ?? 0, monto: ncfMap.get(prefix)?.total ?? 0 });
    const n = (k: string) => edits[k] ?? 0;
    const c33 = Math.max(0, c.c26 - n('c28') - n('c29') - c.c33 - n('c31') - n('c32'));
    const c34 = Math.max(0, c.c27 + n('c28') + n('c29') + c.c33 + n('c31') + n('c32') - c.c26);
    const c35 = Math.round(c33 * n('c35pct')) / 100;
    const c36 = Math.round(c33 * n('c36pct')) / 100;
    const excelData: IT1ExcelData = {
      rnc: r.tenant.rnc, razonSocial: r.tenant.name, nombreComercial: r.tenant.name,
      telefono: r.tenant.phone, periodo: r.periodoDisplay, fechaLimite: r.fechaLimite,
      ncf: { b01: g('B01'), b02: g('B02'), b03: g('B03'), b04: g('B04'), b12: g('B12'), b14: g('B14'), b15: g('B15'), b16: g('B16'), otros: { count: 0, monto: 0 } },
      ventas: { totalConItbis: r.ventas.totalConItbis },
      retenciones: c.c33,
      c39TF: n('c39TF'), c39Monto: n('c39Monto'), c40TF: n('c40TF'), c40Monto: n('c40Monto'), c44: n('c44'),
      c2: n('c2'), c3: n('c3'), c4: n('c4'), c5: n('c5'), c8: n('c8'),
      itbisComprasLocales: c.c21,
      c11: c.c10, c16: c.c15, c21: c.c20, c22: c.c21, c25: c.c25,
      c26: c.c26, c27: c.c27, c28: n('c28'), c29: n('c29'), c30: c.c33,
      c31: n('c31'), c32: n('c32'), c33, c34,
      c35pct: n('c35pct'), c35, c36pct: n('c36pct'), c36, c37: n('c37'),
      totalGeneral: c33 + c35 + c36 + n('c37'),
    };
    const buffer = await buildIT1Excel(excelData);
    return { buffer, filename: `IT1_${period}.xlsx`, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }

  // ───────────────────── Reportes fiscales guardados ─────────────────────

  async listFiscalReports(tenantId: string, type?: string) {
    return this.prisma.fiscalReport.findMany({
      where: { tenantId, ...(type ? { type } : {}) },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      select: { id: true, type: true, year: true, month: true, status: true, createdAt: true, updatedAt: true },
    });
  }

  async getFiscalReport(tenantId: string, id: string) {
    const r = await this.prisma.fiscalReport.findFirst({ where: { id, tenantId } });
    if (!r) throw new NotFoundException('Reporte no encontrado');
    return r;
  }

  async saveFiscalReport(tenantId: string, body: { type: string; year: number; month: number; status?: string; data: Record<string, unknown> }) {
    const { type, year, month, status = 'DRAFT', data } = body;
    const jsonData = data as Parameters<typeof this.prisma.fiscalReport.create>[0]['data']['data'];
    return this.prisma.fiscalReport.upsert({
      where: { tenantId_type_year_month: { tenantId, type, year, month } },
      create: { tenantId, type, year, month, status, data: jsonData },
      update: { status, data: jsonData, updatedAt: new Date() },
    });
  }

  async deleteFiscalReport(tenantId: string, id: string) {
    const r = await this.prisma.fiscalReport.findFirst({ where: { id, tenantId } });
    if (!r) throw new NotFoundException('Reporte no encontrado');
    await this.prisma.fiscalReport.delete({ where: { id } });
    return { success: true };
  }

  // ───────────────────── Cierre mensual ─────────────────────

  async listPeriods(tenantId: string) {
    return this.prisma.accountingPeriod.findMany({
      where: { tenantId },
      orderBy: [{ year: 'desc' }, { month: 'desc' }],
      take: 24,
    });
  }

  async closePeriod(tenantId: string, year: number, month: number, actor: AuditActor) {
    const { from, to } = monthRange(year, month);

    const existing = await this.prisma.accountingPeriod.findUnique({
      where: { tenantId_year_month: { tenantId, year, month } },
    });
    if (existing && existing.status !== 'OPEN') {
      throw new ConflictException('Este período ya está cerrado');
    }

    // Checklist: every reconciliation of the month must be reviewed.
    const pendingRecs = await this.prisma.cashReconciliation.count({
      where: { tenantId, status: 'PENDING_REVIEW', createdAt: { gte: from, lt: to } },
    });
    if (pendingRecs > 0) {
      throw new BadRequestException(
        `Hay ${pendingRecs} conciliación(es) de caja pendientes de revisión en este mes. Revísalas antes de cerrar.`,
      );
    }

    const [itbis, r607, r608, diffAgg] = await Promise.all([
      this.itbisSummary(tenantId, year, month),
      this.report607(tenantId, year, month),
      this.report608(tenantId, year, month),
      this.prisma.cashReconciliation.aggregate({
        where: { tenantId, createdAt: { gte: from, lt: to } },
        _sum: { difference: true },
      }),
    ]);

    const snapshot = {
      ventas: itbis.ventas,
      compras: itbis.compras,
      itbisBalance: itbis.balance,
      comprobantesEmitidos: r607.count,
      ventasSinNcf: r607.salesWithoutNcf,
      ncfAnulados: r608.count,
      diferenciaCajas: diffAgg._sum.difference ?? 0,
      closedAt: new Date().toISOString(),
    };

    const period = await this.prisma.accountingPeriod.upsert({
      where: { tenantId_year_month: { tenantId, year, month } },
      create: {
        tenantId,
        year,
        month,
        status: 'CLOSED',
        snapshot,
        closedById: actor.sub,
        closedAt: new Date(),
      },
      update: {
        status: 'CLOSED',
        snapshot,
        closedById: actor.sub,
        closedAt: new Date(),
      },
    });
    this.audit.log(actor, 'PERIOD_CLOSE', tenantId, { year, month });
    return period;
  }

  async approvePeriod(tenantId: string, year: number, month: number, actor: AuditActor) {
    const period = await this.prisma.accountingPeriod.findUnique({
      where: { tenantId_year_month: { tenantId, year, month } },
    });
    if (!period) throw new NotFoundException('Período no encontrado — ciérralo primero');
    if (period.status === 'APPROVED') throw new ConflictException('Período ya aprobado');
    if (period.status !== 'CLOSED') {
      throw new BadRequestException('El período debe cerrarse antes de aprobarse');
    }

    const updated = await this.prisma.accountingPeriod.update({
      where: { id: period.id },
      data: { status: 'APPROVED', approvedById: actor.sub, approvedAt: new Date() },
    });
    this.audit.log(actor, 'PERIOD_APPROVE', tenantId, { year, month });
    return updated;
  }

  async reopenPeriod(tenantId: string, year: number, month: number, actor: AuditActor) {
    const period = await this.prisma.accountingPeriod.findUnique({
      where: { tenantId_year_month: { tenantId, year, month } },
    });
    if (!period) throw new NotFoundException('Período no encontrado');
    const updated = await this.prisma.accountingPeriod.update({
      where: { id: period.id },
      data: { status: 'OPEN', approvedById: null, approvedAt: null },
    });
    this.audit.log(actor, 'PERIOD_REOPEN', tenantId, { year, month });
    return updated;
  }

  // ───────────────────── Dashboard contable ─────────────────────

  async dashboard(tenantId: string) {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    const { from, to } = monthRange(year, month);

    const [itbis, pendingRecs, failedEcf, period, cartera, cobradoMes, entriesAgg] = await Promise.all([
      this.itbisSummary(tenantId, year, month),
      this.prisma.cashReconciliation.count({
        where: { tenantId, status: 'PENDING_REVIEW' },
      }),
      this.prisma.ecfSubmission.count({
        where: { tenantId, status: 'FAILED' },
      }),
      this.prisma.accountingPeriod.findUnique({
        where: { tenantId_year_month: { tenantId, year, month } },
      }),
      this.prisma.creditSale.aggregate({
        where: { tenantId, status: { in: ['OPEN', 'OVERDUE'] } },
        _sum: { balance: true },
      }),
      this.prisma.creditPayment.aggregate({
        where: { tenantId, createdAt: { gte: from, lt: to } },
        _sum: { amount: true },
      }),
      this.prisma.accountingEntry.groupBy({
        by: ['type'],
        where: { tenantId, date: { gte: from, lt: to } },
        _sum: { amount: true },
      }),
    ]);

    const entriesByType: Record<string, number> = {};
    for (const e of entriesAgg) entriesByType[e.type] = Number(e._sum.amount ?? 0);

    const salesWithoutNcf = await this.prisma.sale.count({
      where: {
        tenantId,
        status: 'COMPLETED',
        ncf: null,
        ncfType: { in: ['CONSUMIDOR_FINAL', 'CREDITO_FISCAL', 'GUBERNAMENTAL', 'REGISTRO_UNICO_INGRESO'] },
        createdAt: { gte: from, lt: to },
      },
    });

    return {
      ...itbis,
      cartera: {
        porCobrar: Number(cartera._sum.balance ?? 0),
        cobradoMes: Number(cobradoMes._sum.amount ?? 0),
      },
      movimientosManuales: {
        ingresos: entriesByType.INCOME ?? 0,
        gastos: entriesByType.EXPENSE ?? 0,
        ajustes: entriesByType.ADJUSTMENT ?? 0,
      },
      alertas: {
        conciliacionesPendientes: pendingRecs,
        ecfFallidos: failedEcf,
        ventasFiscalesSinNcf: salesWithoutNcf,
      },
      periodoActual: period?.status ?? 'OPEN',
      categoriasGasto: DGII_EXPENSE_CATEGORIES,
    };
  }
}

function sum(nums: number[]): number {
  return parseFloat(nums.reduce((a, b) => a + b, 0).toFixed(2));
}

// Columnas legibles para las exportaciones XLSX de cada formato DGII.
const COLS_606: SheetColumn[] = [
  { header: 'RNC/Cédula', key: 'rncCedula', width: 16 },
  { header: 'Tipo ID', key: 'tipoId', width: 8 },
  { header: 'Categoría (01-11)', key: 'tipoBienServicio', width: 16 },
  { header: 'NCF', key: 'ncf', width: 20 },
  { header: 'Fecha', key: 'fecha', width: 12 },
  { header: 'Monto Facturado', key: 'montoFacturado', width: 16 },
  { header: 'ITBIS', key: 'itbisFacturado', width: 14 },
  { header: 'ITBIS Retenido', key: 'itbisRetenido', width: 14 },
  { header: 'ISR Retenido', key: 'isrRetenido', width: 14 },
  { header: 'Total', key: 'total', width: 14 },
  { header: 'Proveedor', key: 'proveedor', width: 30 },
];
const COLS_607: SheetColumn[] = [
  { header: 'RNC/Cédula', key: 'rncCedula', width: 16 },
  { header: 'Tipo ID', key: 'tipoId', width: 8 },
  { header: 'NCF', key: 'ncf', width: 20 },
  { header: 'Tipo Ingreso', key: 'tipoIngreso', width: 12 },
  { header: 'Fecha', key: 'fecha', width: 12 },
  { header: 'Monto Facturado', key: 'montoFacturado', width: 16 },
  { header: 'ITBIS', key: 'itbisFacturado', width: 14 },
  { header: 'Efectivo', key: 'efectivo', width: 12 },
  { header: 'Tarjeta', key: 'tarjeta', width: 12 },
  { header: 'Transferencia', key: 'transferencia', width: 14 },
  { header: 'Total', key: 'total', width: 14 },
  { header: 'Cliente', key: 'cliente', width: 30 },
];
const COLS_608: SheetColumn[] = [
  { header: 'NCF', key: 'ncf', width: 20 },
  { header: 'Fecha', key: 'fecha', width: 12 },
  { header: 'Tipo Anulación', key: 'tipoAnulacion', width: 14 },
  { header: 'Motivo', key: 'motivo', width: 30 },
  { header: 'Factura', key: 'factura', width: 16 },
  { header: 'Total', key: 'total', width: 14 },
];
const COLS_623: SheetColumn[] = [
  { header: 'RNC/Cédula', key: 'rncCedula', width: 16 },
  { header: 'Tipo ID', key: 'tipoId', width: 8 },
  { header: 'Proveedor', key: 'proveedor', width: 30 },
  { header: 'NCF', key: 'ncf', width: 20 },
  { header: 'Fecha', key: 'fecha', width: 12 },
  { header: 'Monto Facturado', key: 'montoFacturado', width: 16 },
  { header: 'ITBIS Retenido', key: 'itbisRetenido', width: 14 },
  { header: 'ISR Retenido', key: 'isrRetenido', width: 14 },
];
const COLS_IT1: SheetColumn[] = [
  { header: 'Concepto', key: 'concepto', width: 34 },
  { header: 'Monto', key: 'monto', width: 16 },
];
