/**
 * Integration tests: full service flow with mock Prisma (no network, no DB).
 * Tests cover: create→list→get, AI-generate→save, empty history, AI timeout contingency.
 */
import { Test } from '@nestjs/testing';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AiAssistantClient } from '../ai-assistant/ai-assistant.client';

function makePrismaMock() {
  const store: Record<string, any> = {};
  let counter = 0;

  return {
    purchaseOrder: {
      findFirst: jest.fn(async ({ where }: any) => {
        if (where.id) return store[where.id] ?? null;
        // next-number query: return last by number desc
        const tenantItems = Object.values(store).filter((p: any) => p.tenantId === where.tenantId);
        if (tenantItems.length === 0) return null;
        return tenantItems.sort((a: any, b: any) => b.number - a.number)[0];
      }),
      findMany: jest.fn(async ({ where }: any) => {
        return Object.values(store).filter((p: any) => p.tenantId === where.tenantId);
      }),
      create: jest.fn(async ({ data }: any) => {
        const id = `po-${++counter}`;
        const po = { ...data, id, lines: data.lines?.create ?? [], supplier: null };
        store[id] = po;
        return po;
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const po = store[where.id];
        if (!po) throw new Error('Not found');
        Object.assign(po, data);
        return po;
      }),
    },
    supplier: {
      findFirst: jest.fn(),
    },
    supplierInvoiceItem: {
      findMany: jest.fn(),
    },
  };
}

const mockAi = {
  configured: true,
  health: jest.fn(),
  chat: jest.fn(),
};

async function buildSvc(prisma: ReturnType<typeof makePrismaMock>) {
  const module = await Test.createTestingModule({
    providers: [
      PurchaseOrdersService,
      { provide: PrismaService, useValue: prisma },
      { provide: AiAssistantClient, useValue: mockAi },
    ],
  }).compile();
  return module.get<PurchaseOrdersService>(PurchaseOrdersService);
}

beforeEach(() => jest.resetAllMocks());

describe('PurchaseOrdersService — integration', () => {
  it('create → list → get full flow', async () => {
    const prisma = makePrismaMock();
    const svc = await buildSvc(prisma);

    const po = await svc.create('tenant1', {
      date: '2026-12-21',
      supplierId: null,
      lines: [{ description: 'Pasta', price: 50, quantity: 10 }],
    });
    expect(po.number).toBe(1);
    expect(po.status).toBe('DRAFT');

    const list = await svc.list('tenant1');
    expect(list).toHaveLength(1);

    const fetched = await svc.get('tenant1', po.id!);
    expect(fetched.id).toBe(po.id);
  });

  it('generate from AI and resulting PO saved with aiGenerated=true', async () => {
    const prisma = makePrismaMock();
    prisma.supplier.findFirst.mockResolvedValue({ id: 's1', name: 'Proveedor AI Test' });
    prisma.supplierInvoiceItem.findMany
      .mockResolvedValueOnce([
        { productId: 'p1', rawName: 'Sal', product: { id: 'p1', name: 'Sal', stock: 2, cost: 10 } },
      ])
      .mockResolvedValueOnce([]);
    mockAi.health.mockResolvedValue(true);
    mockAi.chat.mockResolvedValue({
      content: '',
      toolCalls: [{
        function: {
          name: 'suggest_purchase_order',
          arguments: { lines: [{ productId: 'p1', description: 'Sal', suggestedQuantity: 20, unitPrice: 10 }] },
        },
      }],
    });

    const svc = await buildSvc(prisma);
    const suggestion = await svc.generateSuggestion('tenant1', 's1');
    expect(suggestion.source).toBe('ai');
    expect(suggestion.lines).toHaveLength(1);

    // Save the suggested PO
    const po = await svc.create('tenant1', {
      date: '2026-12-21',
      supplierId: 's1',
      aiGenerated: true,
      lines: suggestion.lines.map(l => ({
        productId: l.productId,
        description: l.description,
        price: l.unitPrice,
        quantity: l.suggestedQuantity,
      })),
    });
    expect(po.aiGenerated).toBe(true);
  });

  it('generate returns empty when supplier has no invoice history', async () => {
    const prisma = makePrismaMock();
    prisma.supplier.findFirst.mockResolvedValue({ id: 's2', name: 'Nuevo Proveedor' });
    prisma.supplierInvoiceItem.findMany.mockResolvedValue([]);
    const svc = await buildSvc(prisma);
    const result = await svc.generateSuggestion('tenant1', 's2');
    expect(result.lines).toHaveLength(0);
  });

  it('contingency: AI timeout, rule-based suggestion completes', async () => {
    const prisma = makePrismaMock();
    prisma.supplier.findFirst.mockResolvedValue({ id: 's3', name: 'Proveedor Contingencia' });
    prisma.supplierInvoiceItem.findMany
      .mockResolvedValueOnce([
        { productId: 'p3', rawName: 'Azúcar', product: { id: 'p3', name: 'Azúcar', stock: 0, cost: 60 } },
      ])
      .mockResolvedValueOnce([
        { productId: 'p3', quantity: '30' },
      ]);
    // AI health returns true but chat times out/throws
    mockAi.health.mockResolvedValue(true);
    mockAi.chat.mockRejectedValue(new Error('Request timeout after 90000ms'));

    const svc = await buildSvc(prisma);
    const result = await svc.generateSuggestion('tenant1', 's3');
    // Must complete despite AI failure
    expect(result.source).toBe('rules');
    expect(result.lines.length).toBeGreaterThan(0);
    expect(result.lines[0].suggestedQuantity).toBeGreaterThan(0);
  });
});
