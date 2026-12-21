import { BadRequestException } from '@nestjs/common';
import { CreditNotesService } from './credit-notes.service';

// Minimal Prisma mock — only what the tests exercise
const mockPrisma = {
  creditNote: {
    count: jest.fn(),
    aggregate: jest.fn(),
    update: jest.fn(),
    findFirst: jest.fn(),
    findMany: jest.fn(),
  },
  tenant: { findUnique: jest.fn() },
  creditSale: { findFirst: jest.fn(), update: jest.fn() },
  $transaction: jest.fn(),
} as any;

describe('CreditNotesService', () => {
  let svc: CreditNotesService;

  beforeEach(() => {
    jest.clearAllMocks();
    svc = new CreditNotesService(mockPrisma);
  });

  // ─── computeTotals ───────────────────────────────────────────────────────

  it('calculates subtotal, tax and total from items', () => {
    const items = [
      { description: 'Prod A', quantity: 2, unitPrice: 100, discountPct: 10, taxRate: 18 },
      { description: 'Prod B', quantity: 1, unitPrice: 50, discountPct: 0, taxRate: 0 },
    ];
    const { subtotal, discount, tax, total } = svc.computeTotals(items);
    // Prod A: gross=200, disc=20, taxable=180, tax=32.4, total=212.4
    // Prod B: gross=50,  disc=0,  taxable=50,  tax=0,   total=50
    expect(Number(subtotal)).toBeCloseTo(230);   // 180+50
    expect(Number(discount)).toBeCloseTo(20);
    expect(Number(tax)).toBeCloseTo(32.4);
    expect(Number(total)).toBeCloseTo(262.4);    // 230+32.4
  });

  it('computes zero tax when taxRate is 0', () => {
    const items = [{ description: 'Free', quantity: 3, unitPrice: 10, discountPct: 0, taxRate: 0 }];
    const { tax, total, subtotal } = svc.computeTotals(items);
    expect(Number(tax)).toBe(0);
    expect(Number(subtotal)).toBeCloseTo(30);
    expect(Number(total)).toBeCloseTo(30);
  });

  // ─── computePendingAmount ────────────────────────────────────────────────

  it('pendingAmount is total minus refunds and applications', () => {
    const { total } = svc.computeTotals([{ description: 'X', quantity: 1, unitPrice: 500 }]);
    const pending = svc.computePendingAmount(total, [{ amount: 100 }], [{ amount: 150 }]);
    expect(Number(pending)).toBeCloseTo(250); // 500 - 100 - 150
  });

  it('pendingAmount is capped at 0 and never negative', () => {
    const { total } = svc.computeTotals([{ description: 'X', quantity: 1, unitPrice: 100 }]);
    const pending = svc.computePendingAmount(total, [{ amount: 90 }], [{ amount: 90 }]); // 100-180 → cap to 0
    expect(Number(pending)).toBe(0);
  });

  it('pendingAmount equals total when no refunds or applications', () => {
    const { total } = svc.computeTotals([{ description: 'X', quantity: 2, unitPrice: 75 }]);
    const pending = svc.computePendingAmount(total, [], []);
    expect(Number(pending)).toBeCloseTo(Number(total));
  });

  // ─── kpis ────────────────────────────────────────────────────────────────

  it('kpis returns correct counts and pendingAmount sum', async () => {
    (mockPrisma.creditNote.count as jest.Mock)
      .mockResolvedValueOnce(10)   // total
      .mockResolvedValueOnce(3)    // pending
      .mockResolvedValueOnce(5);   // applied
    (mockPrisma.creditNote.aggregate as jest.Mock).mockResolvedValueOnce({
      _sum: { pendingAmount: 1500.5 },
    });

    const result = await svc.kpis('tenant-1');
    expect(result).toEqual({ total: 10, pending: 3, applied: 5, pendingAmount: 1500.5 });
  });

  it('kpis returns 0 for pendingAmount when null aggregate', async () => {
    (mockPrisma.creditNote.count as jest.Mock)
      .mockResolvedValueOnce(0).mockResolvedValueOnce(0).mockResolvedValueOnce(0);
    (mockPrisma.creditNote.aggregate as jest.Mock).mockResolvedValueOnce({ _sum: { pendingAmount: null } });

    const result = await svc.kpis('tenant-1');
    expect(result.pendingAmount).toBe(0);
  });

  // ─── cancelNote ─────────────────────────────────────────────────────────

  it('cancelNote updates status to CANCELLED', async () => {
    (mockPrisma.creditNote.findFirst as jest.Mock).mockResolvedValueOnce({
      id: 'cn-1', status: 'ISSUED', items: [], refunds: [], applications: [],
    });
    (mockPrisma.creditNote.update as jest.Mock).mockResolvedValueOnce({ id: 'cn-1', status: 'CANCELLED' });

    await svc.cancelNote('tenant-1', 'cn-1');
    expect(mockPrisma.creditNote.update).toHaveBeenCalledWith(
      expect.objectContaining({ data: { status: 'CANCELLED' } }),
    );
  });

  it('cancelNote throws BadRequestException if already CANCELLED', async () => {
    (mockPrisma.creditNote.findFirst as jest.Mock).mockResolvedValueOnce({
      id: 'cn-1', status: 'CANCELLED', items: [], refunds: [], applications: [],
    });

    await expect(svc.cancelNote('tenant-1', 'cn-1')).rejects.toThrow(BadRequestException);
  });
});
