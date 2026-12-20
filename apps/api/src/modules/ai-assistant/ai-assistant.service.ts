import { Injectable, ServiceUnavailableException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { LedgerService } from '../accounting/ledger.service';
import { Prisma } from '@prisma/client';
import {
  AiAssistantClient, type ChatMessage, type OllamaTool, type OllamaToolCall,
} from './ai-assistant.client';

const money = (n: Prisma.Decimal.Value | number) =>
  `RD$ ${Number(n).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function monthDefaults(): { from: string; to: string } {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth(), 1).toISOString().slice(0, 10);
  const to = now.toISOString().slice(0, 10);
  return { from, to };
}

interface ToolDef {
  tool: OllamaTool;
  run: (tenantId: string, args: Record<string, unknown>) => Promise<unknown>;
}

@Injectable()
export class AiAssistantService {
  constructor(
    private prisma: PrismaService,
    private ledger: LedgerService,
    private client: AiAssistantClient,
  ) {}

  // ─────────────────────── Herramientas (deterministas) ───────────────────────

  protected tools(): ToolDef[] {
    return [
      {
        tool: {
          type: 'function',
          function: {
            name: 'ventas_resumen',
            description: 'Total de ventas, número de transacciones e ITBIS cobrado en un rango de fechas. Úsalo para "¿cuánto vendí?".',
            parameters: {
              type: 'object',
              properties: {
                desde: { type: 'string', description: 'Fecha inicio YYYY-MM-DD. Si no se da, el mes actual.' },
                hasta: { type: 'string', description: 'Fecha fin YYYY-MM-DD. Si no se da, hoy.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const { from, to } = this.range(args);
          const toEnd = new Date(to); toEnd.setHours(23, 59, 59, 999);
          const agg = await this.prisma.sale.aggregate({
            where: { tenantId, status: { not: 'VOIDED' }, createdAt: { gte: new Date(from), lte: toEnd } },
            _sum: { total: true, itbis: true },
            _count: true,
          });
          return {
            desde: from, hasta: to,
            total_ventas: money(agg._sum.total ?? 0),
            transacciones: agg._count,
            itbis_cobrado: money(agg._sum.itbis ?? 0),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'cuentas_por_pagar',
            description: 'Saldo que el negocio le debe a proveedores. Si se indica un proveedor, da el saldo de ese; si no, el total general.',
            parameters: {
              type: 'object',
              properties: { proveedor: { type: 'string', description: 'Nombre (o parte) del proveedor. Opcional.' } },
            },
          },
        },
        run: async (tenantId, args) => {
          const proveedor = (args.proveedor as string | undefined)?.trim();
          if (proveedor) {
            const s = await this.prisma.supplier.findFirst({
              where: { tenantId, name: { contains: proveedor, mode: 'insensitive' } },
            });
            if (!s) return { encontrado: false, mensaje: `No se encontró el proveedor "${proveedor}".` };
            return { proveedor: s.name, saldo_por_pagar: money(s.balance) };
          }
          const agg = await this.prisma.supplier.aggregate({ where: { tenantId }, _sum: { balance: true } });
          return { total_por_pagar: money(agg._sum.balance ?? 0) };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'cuentas_por_cobrar',
            description: 'Saldo total que los clientes le deben al negocio (crédito/fiado).',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const agg = await this.prisma.customer.aggregate({ where: { tenantId }, _sum: { balance: true } });
          const overdue = await this.prisma.creditSale.aggregate({
            where: { tenantId, status: 'OVERDUE' }, _sum: { balance: true },
          });
          return {
            total_por_cobrar: money(agg._sum.balance ?? 0),
            en_mora: money(overdue._sum.balance ?? 0),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'estado_resultados',
            description: 'Ingresos, gastos y utilidad neta (ganancia) de un rango de fechas. Úsalo para "¿cuánto gané?", "¿cuál fue mi margen/utilidad?".',
            parameters: {
              type: 'object',
              properties: {
                desde: { type: 'string', description: 'YYYY-MM-DD. Si no se da, el mes actual.' },
                hasta: { type: 'string', description: 'YYYY-MM-DD. Si no se da, hoy.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const { from, to } = this.range(args);
          const is = await this.ledger.incomeStatement(tenantId, from, to);
          return {
            desde: from, hasta: to,
            ingresos: money(is.totalIncome),
            gastos: money(is.totalExpense),
            utilidad_neta: money(is.netIncome),
            nota: 'Requiere que los asientos del período estén generados en Contabilidad.',
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'inventario_bajo',
            description: 'Productos cuyo stock está en o por debajo del mínimo configurado (hay que reabastecer).',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const rows = await this.prisma.$queryRaw<{ name: string; stock: number; quantityMin: number }[]>`
            SELECT name, stock, "quantityMin" FROM "Product"
            WHERE "tenantId" = ${tenantId} AND "quantityMin" > 0 AND stock <= "quantityMin"
            ORDER BY stock ASC LIMIT 25`;
          return {
            cantidad: rows.length,
            productos: rows.map((r) => ({ producto: r.name, stock: r.stock, minimo: r.quantityMin })),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'inventario_resumen',
            description: 'Resumen del inventario: total de productos, cuántos tienen stock, cuántos no tienen precio y cuántos no tienen categoría.',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const [total, conStock, sinPrecio, sinCategoria] = await Promise.all([
            this.prisma.product.count({ where: { tenantId } }),
            this.prisma.product.count({ where: { tenantId, stock: { gt: 0 } } }),
            this.prisma.product.count({ where: { tenantId, price: 0 } }),
            this.prisma.product.count({ where: { tenantId, categoryId: null } }),
          ]);
          return { total_productos: total, con_stock: conStock, sin_precio: sinPrecio, sin_categoria: sinCategoria };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'productos_sin_precio',
            description: 'Lista hasta 20 productos con precio en cero que necesitan ser cotizados.',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const rows = await this.prisma.product.findMany({
            where: { tenantId, price: 0 },
            select: { name: true, sku: true, stock: true },
            take: 20,
            orderBy: { name: 'asc' },
          });
          return { cantidad: rows.length, productos: rows.map((r) => ({ nombre: r.name, sku: r.sku, stock: r.stock })) };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'buscar_producto',
            description: 'Busca un producto por nombre o código de barras. Devuelve precio, costo, stock y categoría.',
            parameters: {
              type: 'object',
              properties: {
                nombre: { type: 'string', description: 'Nombre o parte del nombre del producto.' },
                barcode: { type: 'string', description: 'Código de barras exacto.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const nombre = (args.nombre as string | undefined)?.trim();
          const barcode = (args.barcode as string | undefined)?.trim();
          if (!nombre && !barcode) return { error: 'Proporciona un nombre o código de barras.' };
          const where: Prisma.ProductWhereInput = { tenantId };
          if (barcode) where.barcode = barcode;
          else if (nombre) where.name = { contains: nombre, mode: 'insensitive' };
          const products = await this.prisma.product.findMany({
            where,
            select: { name: true, sku: true, barcode: true, price: true, cost: true, stock: true, category: { select: { name: true } } },
            take: 5,
          });
          if (!products.length) return { encontrado: false, mensaje: 'Producto no encontrado.' };
          return {
            encontrado: true,
            productos: products.map((p) => ({
              nombre: p.name,
              sku: p.sku,
              barcode: p.barcode,
              precio: money(p.price),
              costo: money(p.cost),
              stock: p.stock,
              categoria: p.category?.name ?? 'Sin categoría',
            })),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'productos_mas_vendidos',
            description: 'Los productos más vendidos (por cantidad) en un rango de fechas.',
            parameters: {
              type: 'object',
              properties: {
                desde: { type: 'string', description: 'YYYY-MM-DD. Si no se da, el mes actual.' },
                hasta: { type: 'string', description: 'YYYY-MM-DD. Si no se da, hoy.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const { from, to } = this.range(args);
          const toEnd = new Date(to); toEnd.setHours(23, 59, 59, 999);
          const grouped = await this.prisma.saleItem.groupBy({
            by: ['productId'],
            where: { sale: { tenantId, status: { not: 'VOIDED' }, createdAt: { gte: new Date(from), lte: toEnd } } },
            _sum: { quantity: true },
            orderBy: { _sum: { quantity: 'desc' } },
            take: 5,
          });
          const ids = grouped.map((g) => g.productId);
          const products = await this.prisma.product.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
          const byId = new Map(products.map((p) => [p.id, p.name]));
          return {
            desde: from, hasta: to,
            top: grouped.map((g) => ({ producto: byId.get(g.productId) ?? 'Producto', unidades: g._sum.quantity ?? 0 })),
          };
        },
      },
      // ── 8 nuevas herramientas (Frente 5) ─────────────────────────────────────
      {
        tool: {
          type: 'function',
          function: {
            name: 'buscar_cliente',
            description: 'Busca un cliente por nombre, cédula o RNC. Devuelve saldo pendiente, límite de crédito e historial de créditos.',
            parameters: {
              type: 'object',
              properties: {
                nombre: { type: 'string', description: 'Nombre o parte del nombre del cliente.' },
                documento: { type: 'string', description: 'Cédula o RNC exacto.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const nombre = (args.nombre as string | undefined)?.trim();
          const doc = (args.documento as string | undefined)?.trim();
          if (!nombre && !doc) return { error: 'Proporciona nombre o número de documento.' };
          const customer = await this.prisma.customer.findFirst({
            where: {
              tenantId,
              ...(doc ? { docNumber: doc } : { name: { contains: nombre!, mode: 'insensitive' } }),
            },
            include: {
              creditSales: {
                select: { id: true, principal: true, balance: true, status: true, createdAt: true },
                orderBy: { createdAt: 'desc' },
                take: 5,
              },
            },
          });
          if (!customer) return { encontrado: false, mensaje: 'Cliente no encontrado.' };
          return {
            encontrado: true,
            nombre: customer.name,
            documento: customer.docNumber ?? 'N/A',
            telefono: customer.phone ?? 'N/A',
            saldo_pendiente: money(customer.balance),
            limite_credito: money(customer.creditLimit),
            creditos: customer.creditSales.map((c) => ({
              estado: c.status,
              principal: money(c.principal),
              saldo: money(c.balance),
              fecha: c.createdAt.toISOString().slice(0, 10),
            })),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'alertas_negocio',
            description: 'Alertas proactivas del negocio: productos con stock bajo Y créditos vencidos. Úsalo para "¿qué debo atender hoy?".',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const [stockBajo, creditosVencidos] = await Promise.all([
            this.prisma.$queryRaw<{ name: string; stock: number; quantityMin: number }[]>`
              SELECT name, stock, "quantityMin" FROM "Product"
              WHERE "tenantId" = ${tenantId} AND "quantityMin" > 0 AND stock <= "quantityMin"
              ORDER BY stock ASC LIMIT 10`,
            this.prisma.creditSale.findMany({
              where: { tenantId, status: 'OVERDUE' },
              include: { customer: { select: { name: true } } },
              take: 10,
              orderBy: { updatedAt: 'asc' },
            }),
          ]);
          return {
            stock_bajo: {
              cantidad: stockBajo.length,
              productos: stockBajo.map((r) => ({ producto: r.name, stock: r.stock, minimo: r.quantityMin })),
            },
            creditos_vencidos: {
              cantidad: creditosVencidos.length,
              detalles: creditosVencidos.map((c) => ({
                cliente: c.customer.name,
                saldo: money(c.balance),
              })),
            },
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'flujo_caja_hoy',
            description: 'Resumen del flujo de caja de hoy: ventas cobradas en efectivo, ingresos manuales y egresos de caja.',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
          const manana = new Date(hoy); manana.setDate(manana.getDate() + 1);
          const [ventasEfectivo, movimientos] = await Promise.all([
            this.prisma.sale.aggregate({
              where: { tenantId, status: { not: 'VOIDED' }, paymentMethod: 'CASH', createdAt: { gte: hoy, lt: manana } },
              _sum: { total: true },
              _count: true,
            }),
            this.prisma.cashMovement.findMany({
              where: { tenantId, createdAt: { gte: hoy, lt: manana } },
              select: { type: true, amount: true, reason: true },
            }),
          ]);
          const ingresos = movimientos.filter((m) => m.type === 'INFLOW').reduce((s, m) => s + m.amount, 0);
          const egresos = movimientos.filter((m) => m.type === 'OUTFLOW').reduce((s, m) => s + m.amount, 0);
          return {
            fecha: hoy.toISOString().slice(0, 10),
            ventas_efectivo: money(ventasEfectivo._sum.total ?? 0),
            transacciones: ventasEfectivo._count,
            ingresos_manuales: money(ingresos),
            egresos_manuales: money(egresos),
            flujo_neto: money((ventasEfectivo._sum.total ?? 0) + ingresos - egresos),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'ventas_por_cajero',
            description: 'Total de ventas agrupado por cajero en un rango de fechas. Muestra quién vendió más.',
            parameters: {
              type: 'object',
              properties: {
                desde: { type: 'string', description: 'YYYY-MM-DD. Si no se da, el mes actual.' },
                hasta: { type: 'string', description: 'YYYY-MM-DD. Si no se da, hoy.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const { from, to } = this.range(args);
          const toEnd = new Date(to); toEnd.setHours(23, 59, 59, 999);
          type Row = { cajero: string; ventas: number; total: number };
          const rows = await this.prisma.$queryRaw<Row[]>`
            SELECT u.name as cajero, COUNT(s.id)::int as ventas, COALESCE(SUM(s.total), 0) as total
            FROM "Sale" s
            JOIN "CashSession" cs ON s."cashSessionId" = cs.id
            JOIN "User" u ON cs."userId" = u.id
            WHERE s."tenantId" = ${tenantId}
              AND s.status != 'VOIDED'
              AND s."createdAt" >= ${new Date(from)}
              AND s."createdAt" <= ${toEnd}
            GROUP BY u.name
            ORDER BY total DESC
            LIMIT 10`;
          return {
            desde: from, hasta: to,
            cajeros: rows.map((r) => ({ cajero: r.cajero, transacciones: r.ventas, total: money(r.total) })),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'comparar_periodos',
            description: 'Compara ventas, transacciones e ITBIS del mes actual vs el mes anterior. Úsalo para "¿cómo voy comparado con el mes pasado?".',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const now = new Date();
          const mesActualDesde = new Date(now.getFullYear(), now.getMonth(), 1);
          const mesActualHasta = now;
          const mesAnteriorDesde = new Date(now.getFullYear(), now.getMonth() - 1, 1);
          const mesAnteriorHasta = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59, 999);
          const query = (desde: Date, hasta: Date) =>
            this.prisma.sale.aggregate({
              where: { tenantId, status: { not: 'VOIDED' }, createdAt: { gte: desde, lte: hasta } },
              _sum: { total: true, itbis: true },
              _count: true,
            });
          const [actual, anterior] = await Promise.all([query(mesActualDesde, mesActualHasta), query(mesAnteriorDesde, mesAnteriorHasta)]);
          const totalActual = actual._sum.total ?? 0;
          const totalAnterior = anterior._sum.total ?? 0;
          const diff = totalAnterior > 0 ? ((totalActual - totalAnterior) / totalAnterior) * 100 : null;
          return {
            mes_actual: { total: money(totalActual), transacciones: actual._count, itbis: money(actual._sum.itbis ?? 0) },
            mes_anterior: { total: money(totalAnterior), transacciones: anterior._count, itbis: money(anterior._sum.itbis ?? 0) },
            variacion: diff !== null ? `${diff >= 0 ? '+' : ''}${diff.toFixed(1)}%` : 'N/A (sin datos del mes anterior)',
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'clientes_top',
            description: 'Los clientes que más han comprado (en monto total) en un rango de fechas.',
            parameters: {
              type: 'object',
              properties: {
                desde: { type: 'string', description: 'YYYY-MM-DD. Si no se da, el mes actual.' },
                hasta: { type: 'string', description: 'YYYY-MM-DD. Si no se da, hoy.' },
                limite: { type: 'number', description: 'Cuántos clientes mostrar. Por defecto 5.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const { from, to } = this.range(args);
          const toEnd = new Date(to); toEnd.setHours(23, 59, 59, 999);
          const lim = Math.min(Number(args.limite) || 5, 20);
          type Row = { cliente: string; compras: number; total: number };
          const rows = await this.prisma.$queryRaw<Row[]>`
            SELECT COALESCE(s."clientName", 'Cliente Genérico') as cliente,
                   COUNT(s.id)::int as compras,
                   SUM(s.total) as total
            FROM "Sale" s
            WHERE s."tenantId" = ${tenantId}
              AND s.status != 'VOIDED'
              AND s."clientName" IS NOT NULL
              AND s."createdAt" >= ${new Date(from)}
              AND s."createdAt" <= ${toEnd}
            GROUP BY s."clientName"
            ORDER BY total DESC
            LIMIT ${lim}`;
          return {
            desde: from, hasta: to,
            clientes: rows.map((r) => ({ cliente: r.cliente, compras: r.compras, total: money(r.total) })),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'cuotas_proximas',
            description: 'Cuotas de crédito que vencen en los próximos 7 días. Úsalo para "¿qué cobros tengo esta semana?".',
            parameters: { type: 'object', properties: {} },
          },
        },
        run: async (tenantId) => {
          const hoy = new Date(); hoy.setHours(0, 0, 0, 0);
          const en7dias = new Date(hoy); en7dias.setDate(en7dias.getDate() + 7); en7dias.setHours(23, 59, 59, 999);
          const cuotas = await this.prisma.installment.findMany({
            where: {
              creditSale: { tenantId },
              status: 'PENDING',
              dueDate: { gte: hoy, lte: en7dias },
            },
            include: { creditSale: { include: { customer: { select: { name: true } } } } },
            orderBy: { dueDate: 'asc' },
            take: 20,
          });
          return {
            periodo: `${hoy.toISOString().slice(0, 10)} al ${en7dias.toISOString().slice(0, 10)}`,
            cantidad: cuotas.length,
            cuotas: cuotas.map((c) => ({
              cliente: c.creditSale.customer.name,
              monto: money(c.amount),
              vence: c.dueDate.toISOString().slice(0, 10),
              cuota_num: c.number,
            })),
          };
        },
      },
      {
        tool: {
          type: 'function',
          function: {
            name: 'analisis_categoria',
            description: 'Ventas desglosadas por categoría de producto en un rango de fechas. Úsalo para "¿qué categoría vende más?".',
            parameters: {
              type: 'object',
              properties: {
                desde: { type: 'string', description: 'YYYY-MM-DD. Si no se da, el mes actual.' },
                hasta: { type: 'string', description: 'YYYY-MM-DD. Si no se da, hoy.' },
              },
            },
          },
        },
        run: async (tenantId, args) => {
          const { from, to } = this.range(args);
          const toEnd = new Date(to); toEnd.setHours(23, 59, 59, 999);
          type Row = { categoria: string; unidades: number; ingresos: number };
          const rows = await this.prisma.$queryRaw<Row[]>`
            SELECT COALESCE(cat.name, 'Sin categoría') as categoria,
                   SUM(si.quantity)::float as unidades,
                   SUM(si.quantity * si.price) as ingresos
            FROM "SaleItem" si
            JOIN "Sale" s ON si."saleId" = s.id
            JOIN "Product" p ON si."productId" = p.id
            LEFT JOIN "Category" cat ON p."categoryId" = cat.id
            WHERE s."tenantId" = ${tenantId}
              AND s.status != 'VOIDED'
              AND s."createdAt" >= ${new Date(from)}
              AND s."createdAt" <= ${toEnd}
            GROUP BY cat.name
            ORDER BY ingresos DESC
            LIMIT 15`;
          return {
            desde: from, hasta: to,
            categorias: rows.map((r) => ({ categoria: r.categoria, unidades: Math.round(r.unidades), ingresos: money(r.ingresos) })),
          };
        },
      },
    ];
  }

  private range(args: Record<string, unknown>): { from: string; to: string } {
    const d = monthDefaults();
    const from = typeof args.desde === 'string' && args.desde ? args.desde : d.from;
    const to = typeof args.hasta === 'string' && args.hasta ? args.hasta : d.to;
    return { from, to };
  }

  // ─────────────────────── Orquestación del chat ───────────────────────

  async health() {
    return { available: await this.client.health() };
  }

  /**
   * Lee una foto/imagen de una factura de proveedor con el modelo de visión y
   * devuelve los datos extraídos (proveedor, NCF, fecha, líneas) con sugerencia
   * de producto existente por nombre. El usuario SIEMPRE revisa antes de aplicar.
   */
  async scanInvoice(tenantId: string, imageBase64: string) {
    if (!this.client.configured) {
      throw new ServiceUnavailableException('El asistente IA no está configurado en este servidor.');
    }
    if (!(await this.client.health())) {
      throw new ServiceUnavailableException('El asistente no está disponible ahora mismo. Intenta más tarde.');
    }

    const prompt =
      `Eres un lector experto de facturas de proveedores de República Dominicana. ` +
      `Lee la imagen y extrae los datos. Responde ÚNICAMENTE con un JSON válido, sin texto antes ni después, con esta forma exacta:\n` +
      `{"supplierName": string|null, "rnc": string|null, "ncf": string|null, "date": "YYYY-MM-DD"|null, "lines": [{"rawName": string, "quantity": number, "unitCost": number}]}\n` +
      `Reglas: "unitCost" es el costo por unidad (no el total de la línea). Si un dato no aparece, usa null. Si no hay líneas, usa []. No inventes productos que no estén en la factura.`;

    const raw = await this.client.scanImage(prompt, imageBase64);
    const parsed = extractJson(raw);
    if (!parsed) {
      return { ok: false, supplierName: null, rnc: null, ncf: null, date: null, lines: [], note: 'No se pudo interpretar la factura. Intenta con una foto más nítida o captura las líneas a mano.' };
    }

    const rawLines = Array.isArray(parsed.lines) ? parsed.lines : [];
    const products = await this.prisma.product.findMany({
      where: { tenantId },
      select: { id: true, name: true, barcode: true, sku: true },
    });
    const byName = new Map(products.map((p) => [normalizeName(p.name), p]));

    const lines = rawLines
      .map((l) => {
        const rawName = String((l as Record<string, unknown>).rawName ?? '').trim();
        if (!rawName) return null;
        const quantity = Number((l as Record<string, unknown>).quantity) || 1;
        const unitCost = Number((l as Record<string, unknown>).unitCost) || 0;
        const match = byName.get(normalizeName(rawName)) ?? null;
        return { rawName, quantity, unitCost, productId: match?.id ?? null, matchedName: match?.name ?? null };
      })
      .filter(Boolean);

    return {
      ok: true,
      supplierName: typeof parsed.supplierName === 'string' ? parsed.supplierName : null,
      rnc: typeof parsed.rnc === 'string' ? parsed.rnc : null,
      ncf: typeof parsed.ncf === 'string' ? parsed.ncf : null,
      date: typeof parsed.date === 'string' ? parsed.date : null,
      lines,
    };
  }

  async chat(tenantId: string, userName: string, history: { role: 'user' | 'assistant'; content: string }[], message: string) {
    if (!this.client.configured) {
      throw new ServiceUnavailableException('El asistente IA no está configurado en este servidor.');
    }
    if (!(await this.client.health())) {
      throw new ServiceUnavailableException('El asistente no está disponible ahora mismo. Intenta más tarde.');
    }

    const defs = this.tools();
    const toolList = defs.map((d) => d.tool);
    const toolMap = new Map(defs.map((d) => [d.tool.function.name, d]));

    const today = new Date().toISOString().slice(0, 10);
    const messages: ChatMessage[] = [
      {
        role: 'system',
        content:
          `Eres "Automatos AI", el asistente del sistema Automatos para comercios en República Dominicana. ` +
          `Ayudas al dueño y al contador respondiendo sobre su negocio.\n` +
          `Herramientas disponibles: ventas_resumen, cuentas_por_pagar, cuentas_por_cobrar, estado_resultados, inventario_bajo, inventario_resumen, productos_sin_precio, buscar_producto, productos_mas_vendidos, buscar_cliente, alertas_negocio, flujo_caja_hoy, ventas_por_cajero, comparar_periodos, clientes_top, cuotas_proximas, analisis_categoria.\n` +
          `REGLAS ESTRICTAS:\n` +
          `1. Para CUALQUIER cifra, monto o dato del negocio SIEMPRE llama una herramienta. NUNCA inventes ni estimes números.\n` +
          `2. Llama la herramienta DE INMEDIATO. NUNCA le pidas fechas ni datos al usuario: todos los parámetros son OPCIONALES y por defecto usan el mes actual. Si el usuario dice "este mes", "hoy", o no especifica, llama la herramienta SIN parámetros.\n` +
          `3. Para "¿qué debo atender?" o alertas generales, usa alertas_negocio. Para flujo de efectivo del día, usa flujo_caja_hoy. Para comparar con el mes pasado, usa comparar_periodos.\n` +
          `4. Si ninguna herramienta cubre la pregunta, dilo con honestidad en vez de inventar.\n` +
          `5. Después de recibir el resultado de la herramienta, redacta la respuesta final en español dominicano, clara y breve. Montos en RD$.\n` +
          `6. Hoy es ${today}. El usuario es ${userName}.`,
      },
      ...history.slice(-6).map((h) => ({ role: h.role, content: h.content }) as ChatMessage),
      { role: 'user', content: message },
    ];

    // Hasta 4 rondas: el modelo pide datos (tools), nosotros ejecutamos, y redacta.
    for (let i = 0; i < 4; i++) {
      const res = await this.client.chat(messages, toolList);
      if (!res.toolCalls.length) {
        return { reply: res.content.trim() || 'No pude generar una respuesta.', available: true };
      }
      messages.push({ role: 'assistant', content: res.content ?? '', tool_calls: res.toolCalls });
      for (const call of res.toolCalls) {
        const result = await this.runTool(tenantId, call);
        messages.push({ role: 'tool', tool_name: call.function.name, content: JSON.stringify(result) });
      }
    }
    // Si agotó las rondas, una última redacción sin tools.
    const final = await this.client.chat(messages, []);
    return { reply: final.content.trim() || 'No pude completar la respuesta.', available: true };
  }

  private async runTool(tenantId: string, call: OllamaToolCall): Promise<unknown> {
    const def = this.tools().find((d) => d.tool.function.name === call.function.name);
    if (!def) return { error: `Herramienta desconocida: ${call.function.name}` };
    try {
      let raw: unknown = call.function.arguments;
      if (typeof raw === 'string') {
        try { raw = JSON.parse(raw); } catch { raw = {}; }
      }
      const args = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
      return await def.run(tenantId, args);
    } catch (e) {
      return { error: e instanceof Error ? e.message : 'Error ejecutando la consulta' };
    }
  }
}

function normalizeName(s: string): string {
  return (s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Extrae el primer objeto JSON del texto del modelo (tolera prosa alrededor). */
function extractJson(text: string): Record<string, unknown> | null {
  if (!text) return null;
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    return JSON.parse(candidate.slice(start, end + 1)) as Record<string, unknown>;
  } catch {
    return null;
  }
}
