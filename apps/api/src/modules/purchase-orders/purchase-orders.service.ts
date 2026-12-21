import { Injectable, BadRequestException, NotFoundException, Logger } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';
import { AiAssistantClient } from '../ai-assistant/ai-assistant.client';

const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);

export interface POLineDto {
  productId?: string | null;
  description: string;
  price: number;
  discountPct?: number;
  taxRate?: number;
  quantity?: number;
  observations?: string | null;
}

export interface CreatePODto {
  supplierId?: string | null;
  currency?: string;
  date: string;
  deliveryDate?: string | null;
  ncfType?: string | null;
  terms?: string | null;
  notes?: string | null;
  comments?: string | null;
  aiGenerated?: boolean;
  lines: POLineDto[];
}

export interface SuggestedLine {
  productId?: string | null;
  description: string;
  suggestedQuantity: number;
  unitPrice: number;
}

const VALID_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['SENT', 'CANCELLED'],
  SENT: ['APPROVED', 'CANCELLED'],
  APPROVED: ['RECEIVED', 'CANCELLED'],
  RECEIVED: [],
  CANCELLED: [],
};

const INCLUDE = {
  supplier: { select: { id: true, name: true, rnc: true, phone: true } },
  lines: { include: { product: { select: { id: true, name: true, stock: true } } } },
} satisfies Prisma.PurchaseOrderInclude;

@Injectable()
export class PurchaseOrdersService {
  private readonly logger = new Logger(PurchaseOrdersService.name);

  constructor(
    private prisma: PrismaService,
    private ai: AiAssistantClient,
  ) {}

  async nextNumber(tenantId: string): Promise<number> {
    const last = await this.prisma.purchaseOrder.findFirst({
      where: { tenantId }, orderBy: { number: 'desc' }, select: { number: true },
    });
    return (last?.number ?? 0) + 1;
  }

  list(tenantId: string, status?: string) {
    return this.prisma.purchaseOrder.findMany({
      where: { tenantId, ...(status ? { status } : {}) },
      include: { supplier: { select: { id: true, name: true, rnc: true } } },
      orderBy: { date: 'desc' },
    });
  }

  async get(tenantId: string, id: string) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, tenantId }, include: INCLUDE });
    if (!po) throw new NotFoundException('Orden de compra no encontrada');
    return po;
  }

  async create(tenantId: string, dto: CreatePODto, createdById?: string) {
    const number = await this.nextNumber(tenantId);

    let subtotal = D(0);
    let taxTotal = D(0);

    const lines = (dto.lines ?? []).map(l => {
      const qty = D(l.quantity ?? 1);
      const price = D(l.price ?? 0);
      const discPct = D(l.discountPct ?? 0);
      const taxPct = D(l.taxRate ?? 0);

      const base = price.mul(qty);
      const disc = base.mul(discPct).div(100);
      const taxable = base.sub(disc);
      const tax = taxable.mul(taxPct).div(100);
      const total = taxable.add(tax);

      subtotal = subtotal.add(base.sub(disc));
      taxTotal = taxTotal.add(tax);

      return {
        productId: l.productId ?? null,
        description: l.description,
        price: D(l.price ?? 0),
        discountPct: D(l.discountPct ?? 0),
        taxRate: D(l.taxRate ?? 0),
        quantity: qty,
        observations: l.observations ?? null,
        total,
      };
    });

    return this.prisma.purchaseOrder.create({
      data: {
        tenantId,
        number,
        supplierId: dto.supplierId ?? null,
        currency: dto.currency ?? 'DOP',
        date: new Date(dto.date),
        deliveryDate: dto.deliveryDate ? new Date(dto.deliveryDate) : null,
        ncfType: dto.ncfType ?? null,
        terms: dto.terms ?? null,
        notes: dto.notes ?? null,
        comments: dto.comments ?? null,
        aiGenerated: dto.aiGenerated ?? false,
        status: 'DRAFT',
        subtotal,
        discount: D(0),
        tax: taxTotal,
        total: subtotal.add(taxTotal),
        createdById: createdById ?? null,
        lines: { create: lines },
      },
      include: INCLUDE,
    });
  }

  async updateStatus(tenantId: string, id: string, newStatus: string) {
    const po = await this.prisma.purchaseOrder.findFirst({ where: { id, tenantId }, select: { status: true } });
    if (!po) throw new NotFoundException('Orden de compra no encontrada');

    const allowed = VALID_TRANSITIONS[po.status] ?? [];
    if (!allowed.includes(newStatus)) {
      throw new BadRequestException(`No se puede pasar de ${po.status} a ${newStatus}`);
    }

    return this.prisma.purchaseOrder.update({ where: { id }, data: { status: newStatus }, include: INCLUDE });
  }

  async generateSuggestion(tenantId: string, supplierId: string): Promise<{ lines: SuggestedLine[]; source: 'ai' | 'rules'; aiAvailable: boolean }> {
    const supplier = await this.prisma.supplier.findFirst({ where: { id: supplierId, tenantId } });
    if (!supplier) throw new NotFoundException('Proveedor no encontrado');

    // Products sold by this supplier (from invoice history)
    const invoiceItems = await this.prisma.supplierInvoiceItem.findMany({
      where: { supplierInvoice: { tenantId, supplierId } },
      include: { product: { select: { id: true, name: true, stock: true, cost: true } } },
      distinct: ['productId'],
    });

    const productsWithStock = invoiceItems
      .filter(item => item.product !== null)
      .map(item => ({
        productId: item.productId!,
        name: item.product!.name,
        stock: item.product!.stock,
        cost: Number(item.product!.cost),
        rawName: item.rawName,
      }));

    if (productsWithStock.length === 0) {
      return { lines: [], source: 'rules', aiAvailable: false };
    }

    let aiAvailable = false;
    if (this.ai.configured) {
      aiAvailable = await this.ai.health().catch(() => false);
    }

    if (this.ai.configured && aiAvailable) {
      try {
        const productContext = productsWithStock
          .map(p => `- ${p.name} (productId: ${p.productId}): stock actual = ${p.stock} unidades, costo unitario ≈ RD$${p.cost}`)
          .join('\n');

        const result = await this.ai.chat(
          [
            {
              role: 'system',
              content: `Eres un asistente de compras para un minimarket en República Dominicana.
Analiza el inventario actual y sugiere una orden de compra para el proveedor indicado.
Considera: productos con stock bajo (< 10 unidades), productos con alta rotación, y el historial de compras.
Devuelve solo los productos que genuinamente necesiten reposición.
Responde ÚNICAMENTE llamando a la herramienta suggest_purchase_order.`,
            },
            {
              role: 'user',
              content: `Proveedor: ${supplier.name}\n\nProductos disponibles de este proveedor:\n${productContext}`,
            },
          ],
          [
            {
              type: 'function',
              function: {
                name: 'suggest_purchase_order',
                description: 'Genera una lista de líneas sugeridas para la orden de compra',
                parameters: {
                  type: 'object',
                  properties: {
                    lines: {
                      type: 'array',
                      items: {
                        type: 'object',
                        properties: {
                          productId: { type: 'string' },
                          description: { type: 'string' },
                          suggestedQuantity: { type: 'number' },
                          unitPrice: { type: 'number' },
                        },
                        required: ['description', 'suggestedQuantity'],
                      },
                    },
                  },
                  required: ['lines'],
                },
              },
            },
          ],
        );

        const toolCall = result.toolCalls.find(tc => tc.function.name === 'suggest_purchase_order');
        if (toolCall) {
          const args = toolCall.function.arguments as { lines?: Array<{ productId?: string; description: string; suggestedQuantity: number; unitPrice?: number }> };
          const lines: SuggestedLine[] = (args.lines ?? []).map(l => {
            const product = productsWithStock.find(p => p.productId === l.productId);
            return {
              productId: l.productId ?? product?.productId ?? null,
              description: l.description,
              suggestedQuantity: l.suggestedQuantity,
              unitPrice: l.unitPrice ?? product?.cost ?? 0,
            };
          });
          return { lines, source: 'ai', aiAvailable: true };
        }
      } catch (err) {
        this.logger.warn(`AI suggestion failed, falling back to rules: ${(err as Error).message}`);
      }
    }

    // Rule-based fallback: 90-day average monthly usage
    const since = new Date();
    since.setDate(since.getDate() - 90);

    const usageMap = new Map<string, number>();
    const usageItems = await this.prisma.supplierInvoiceItem.findMany({
      where: { supplierInvoice: { tenantId, supplierId, date: { gte: since } }, productId: { not: null } },
      select: { productId: true, quantity: true },
    });
    for (const item of usageItems) {
      if (item.productId) {
        usageMap.set(item.productId, (usageMap.get(item.productId) ?? 0) + Number(item.quantity));
      }
    }

    const lines: SuggestedLine[] = productsWithStock
      .map(p => {
        const totalUsage = usageMap.get(p.productId) ?? 0;
        const avgMonthlyUsage = totalUsage / 3; // 90 days ÷ 3 = monthly
        const reorderPoint = Math.max(5, Math.ceil(avgMonthlyUsage));
        const suggestedQuantity = Math.max(0, reorderPoint - p.stock);
        return { productId: p.productId, description: p.name, suggestedQuantity, unitPrice: p.cost };
      })
      .filter(l => l.suggestedQuantity > 0);

    return { lines, source: 'rules', aiAvailable };
  }
}
