import { Test } from '@nestjs/testing';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PrismaService } from '../../prisma/prisma.service';
import { AiAssistantClient } from '../ai-assistant/ai-assistant.client';

const mockPrisma = {
  purchaseOrder: {
    findFirst: jest.fn(),
    findMany: jest.fn(),
    create: jest.fn(),
    update: jest.fn(),
  },
  supplier: { findFirst: jest.fn() },
  supplierInvoiceItem: { findMany: jest.fn() },
};

const mockAi = {
  configured: true,
  health: jest.fn(),
  chat: jest.fn(),
};

async function buildService() {
  const module = await Test.createTestingModule({
    providers: [
      PurchaseOrdersService,
      { provide: PrismaService, useValue: mockPrisma },
      { provide: AiAssistantClient, useValue: mockAi },
    ],
  }).compile();
  return module.get<PurchaseOrdersService>(PurchaseOrdersService);
}

beforeEach(() => jest.resetAllMocks());

describe('PurchaseOrdersService — unit', () => {
  describe('nextNumber', () => {
    it('returns last+1 when records exist', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue({ number: 7 });
      const svc = await buildService();
      expect(await svc.nextNumber('t1')).toBe(8);
    });

    it('returns 1 when no records exist', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(null);
      const svc = await buildService();
      expect(await svc.nextNumber('t1')).toBe(1);
    });
  });

  describe('create line total calculation', () => {
    it('computes total with tax and discount', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue({ number: 0 });
      mockPrisma.purchaseOrder.create.mockImplementation(({ data }: any) => ({
        ...data,
        id: 'po-1',
        lines: data.lines.create,
      }));
      const svc = await buildService();
      const result = await svc.create('t1', {
        date: '2026-12-21',
        lines: [{ description: 'Arroz', price: 100, discountPct: 10, taxRate: 18, quantity: 2 }],
      });
      // base = 200, disc = 20, taxable = 180, tax = 32.4, total = 212.4
      const created = mockPrisma.purchaseOrder.create.mock.calls[0][0];
      const lineTotal = Number(created.data.lines.create[0].total);
      expect(lineTotal).toBeCloseTo(212.4, 1);
    });
  });

  describe('generateSuggestion — AI path', () => {
    it('uses AI and returns lines when configured and available', async () => {
      mockPrisma.supplier.findFirst.mockResolvedValue({ id: 's1', name: 'Distribuidora XYZ' });
      mockPrisma.supplierInvoiceItem.findMany
        .mockResolvedValueOnce([
          { productId: 'p1', rawName: 'Arroz', product: { id: 'p1', name: 'Arroz', stock: 2, cost: 50 } },
        ])
        .mockResolvedValueOnce([]);
      mockAi.health.mockResolvedValue(true);
      mockAi.chat.mockResolvedValue({
        content: '',
        toolCalls: [{
          function: {
            name: 'suggest_purchase_order',
            arguments: { lines: [{ productId: 'p1', description: 'Arroz', suggestedQuantity: 10, unitPrice: 50 }] },
          },
        }],
      });
      const svc = await buildService();
      const result = await svc.generateSuggestion('t1', 's1');
      expect(result.source).toBe('ai');
      expect(result.aiAvailable).toBe(true);
      expect(result.lines).toHaveLength(1);
      expect(result.lines[0].description).toBe('Arroz');
      expect(result.lines[0].suggestedQuantity).toBe(10);
    });
  });

  describe('generateSuggestion — fallback', () => {
    it('falls back to rule-based when AI not configured', async () => {
      mockAi.configured = false;
      mockPrisma.supplier.findFirst.mockResolvedValue({ id: 's1', name: 'Proveedor' });
      mockPrisma.supplierInvoiceItem.findMany
        .mockResolvedValueOnce([
          { productId: 'p1', rawName: 'Leche', product: { id: 'p1', name: 'Leche', stock: 1, cost: 30 } },
        ])
        .mockResolvedValueOnce([
          { productId: 'p1', quantity: '30' },
        ]);
      const svc = await buildService();
      const result = await svc.generateSuggestion('t1', 's1');
      expect(result.source).toBe('rules');
      expect(result.lines.length).toBeGreaterThanOrEqual(1);
      // Restore
      mockAi.configured = true;
    });

    it('falls back to rule-based when AI throws', async () => {
      mockAi.health.mockResolvedValue(true);
      mockAi.chat.mockRejectedValue(new Error('Connection refused'));
      mockPrisma.supplier.findFirst.mockResolvedValue({ id: 's1', name: 'Proveedor' });
      mockPrisma.supplierInvoiceItem.findMany
        .mockResolvedValueOnce([
          { productId: 'p2', rawName: 'Aceite', product: { id: 'p2', name: 'Aceite', stock: 0, cost: 120 } },
        ])
        .mockResolvedValueOnce([
          { productId: 'p2', quantity: '15' },
        ]);
      const svc = await buildService();
      const result = await svc.generateSuggestion('t1', 's1');
      expect(result.source).toBe('rules');
    });
  });

  describe('generateSuggestion — rule-based logic', () => {
    it('only suggests products that need reorder (stock < reorderPoint)', async () => {
      mockAi.health.mockResolvedValue(false);
      mockPrisma.supplier.findFirst.mockResolvedValue({ id: 's1', name: 'Proveedor' });
      mockPrisma.supplierInvoiceItem.findMany
        .mockResolvedValueOnce([
          { productId: 'p1', rawName: 'A', product: { id: 'p1', name: 'A', stock: 50, cost: 10 } }, // well stocked
          { productId: 'p2', rawName: 'B', product: { id: 'p2', name: 'B', stock: 1, cost: 20 } },  // low stock
        ])
        .mockResolvedValueOnce([
          { productId: 'p2', quantity: '30' }, // only p2 has usage
        ]);
      const svc = await buildService();
      const result = await svc.generateSuggestion('t1', 's1');
      // p1 has stock 50, reorderPoint = max(5, ceil(0)) = 5, 50 > 5 → not suggested
      // p2 has stock 1, usage = 30/3 = 10/mo, reorderPoint = max(5,10) = 10, 10-1=9 → suggested
      expect(result.lines.every(l => l.suggestedQuantity > 0)).toBe(true);
      const p1Line = result.lines.find(l => l.productId === 'p1');
      expect(p1Line).toBeUndefined();
    });
  });

  describe('updateStatus transitions', () => {
    it('allows DRAFT → SENT', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue({ status: 'DRAFT' });
      mockPrisma.purchaseOrder.update.mockResolvedValue({ id: 'po1', status: 'SENT' });
      const svc = await buildService();
      const result = await svc.updateStatus('t1', 'po1', 'SENT');
      expect(result.status).toBe('SENT');
    });

    it('allows CANCELLED from any state', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue({ status: 'APPROVED' });
      mockPrisma.purchaseOrder.update.mockResolvedValue({ id: 'po1', status: 'CANCELLED' });
      const svc = await buildService();
      const result = await svc.updateStatus('t1', 'po1', 'CANCELLED');
      expect(result.status).toBe('CANCELLED');
    });

    it('throws BadRequestException for invalid transition', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue({ status: 'RECEIVED' });
      const svc = await buildService();
      await expect(svc.updateStatus('t1', 'po1', 'DRAFT')).rejects.toThrow(BadRequestException);
    });

    it('throws NotFoundException when PO does not exist', async () => {
      mockPrisma.purchaseOrder.findFirst.mockResolvedValue(null);
      const svc = await buildService();
      await expect(svc.updateStatus('t1', 'missing', 'SENT')).rejects.toThrow(NotFoundException);
    });
  });
});
