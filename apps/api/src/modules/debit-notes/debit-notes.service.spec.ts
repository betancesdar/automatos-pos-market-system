import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DebitNotesService } from './debit-notes.service';

const mockPrisma = {
  debitNote: {
    count: jest.fn(),
    aggregate: jest.fn(),
    update: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
  tenant: { findUnique: jest.fn() },
  creditSale: { findMany: jest.fn() },
  $transaction: jest.fn(),
} as any;

describe('DebitNotesService', () => {
  let svc: DebitNotesService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new DebitNotesService(mockPrisma);
  });

  // ─── computeTotals ───────────────────────────────────────────────────────

  it('calculates subtotal, tax and total from items', () => {
    const items = [
      { description: 'Cargo A', quantity: 2, unitPrice: 100, discountPct: 10, taxRate: 18 },
      { description: 'Cargo B', quantity: 1, unitPrice: 50, discountPct: 0, taxRate: 0 },
    ];
    const { subtotal, discount, tax, total } = svc.computeTotals(items);
    // Cargo A: gross=200, disc=20, taxable=180, tax=32.4
    // Cargo B: gross=50, disc=0, taxable=50, tax=0
    expect(Number(subtotal)).toBeCloseTo(230);
    expect(Number(discount)).toBeCloseTo(20);
    expect(Number(tax)).toBeCloseTo(32.4);
    expect(Number(total)).toBeCloseTo(262.4);
  });

  it('computes zero tax when taxRate is 0', () => {
    const items = [{ description: 'Interés', quantity: 1, unitPrice: 500, taxRate: 0 }];
    const { tax, total, subtotal } = svc.computeTotals(items);
    expect(Number(tax)).toBe(0);
    expect(Number(subtotal)).toBeCloseTo(500);
    expect(Number(total)).toBeCloseTo(500);
  });

  // ─── kpis ────────────────────────────────────────────────────────────────

  it('returns kpi counts and pendingAmount', async () => {
    mockPrisma.debitNote.count
      .mockResolvedValueOnce(10)   // total
      .mockResolvedValueOnce(3)    // pending
      .mockResolvedValueOnce(5);   // applied
    mockPrisma.debitNote.aggregate.mockResolvedValueOnce({ _sum: { pendingAmount: '1500.00' } });

    const result = await svc.kpis('t1');
    expect(result.total).toBe(10);
    expect(result.pending).toBe(3);
    expect(result.applied).toBe(5);
    expect(result.pendingAmount).toBe(1500);
  });

  it('kpis returns 0 pendingAmount when aggregate returns null', async () => {
    mockPrisma.debitNote.count.mockResolvedValue(0);
    mockPrisma.debitNote.aggregate.mockResolvedValueOnce({ _sum: { pendingAmount: null } });

    const result = await svc.kpis('t1');
    expect(result.pendingAmount).toBe(0);
  });

  // ─── list ────────────────────────────────────────────────────────────────

  it('lists debit notes with pagination', async () => {
    const rows = [{ id: '1', number: 1, status: 'ISSUED' }];
    mockPrisma.debitNote.findMany.mockResolvedValueOnce(rows);
    mockPrisma.debitNote.count.mockResolvedValueOnce(1);

    const result = await svc.list('t1', { page: 1 });
    expect(result.data).toEqual(rows);
    expect(result.total).toBe(1);
    expect(result.page).toBe(1);
  });

  // ─── get ─────────────────────────────────────────────────────────────────

  it('throws NotFoundException when debit note not found', async () => {
    mockPrisma.debitNote.findFirst.mockResolvedValueOnce(null);
    await expect(svc.get('t1', 'nonexistent')).rejects.toThrow(NotFoundException);
  });

  // ─── cancel ──────────────────────────────────────────────────────────────

  it('throws BadRequestException when cancelling an already cancelled note', async () => {
    mockPrisma.debitNote.findFirst.mockResolvedValueOnce({ id: '1', status: 'CANCELLED', items: [] });
    await expect(svc.cancel('t1', '1')).rejects.toThrow(BadRequestException);
  });

  it('cancels an ISSUED note and sets pendingAmount to 0', async () => {
    mockPrisma.debitNote.findFirst.mockResolvedValueOnce({ id: '1', status: 'ISSUED', items: [] });
    mockPrisma.debitNote.update.mockResolvedValueOnce({ id: '1', status: 'CANCELLED', pendingAmount: '0.00', items: [] });

    const result = await svc.cancel('t1', '1');
    expect(result.status).toBe('CANCELLED');
    expect(mockPrisma.debitNote.update).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: '1' },
        data: expect.objectContaining({ status: 'CANCELLED' }),
      }),
    );
  });
});
