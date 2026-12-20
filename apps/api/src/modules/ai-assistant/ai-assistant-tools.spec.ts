/**
 * Unit tests for Frente-5 AI tools.
 *
 * We test that:
 * 1. The 8 new tools are registered (tool name list).
 * 2. Selected run() functions return the expected shape given mock Prisma responses.
 *
 * We instantiate AiAssistantService directly (bypassing NestJS DI) so there's
 * no module-bootstrap overhead that would hit the 5s beforeEach timeout.
 */

import { AiAssistantService } from './ai-assistant.service';

type Svc = AiAssistantService & {
  tools(): { tool: { function: { name: string } }; run: (t: string, a: Record<string, unknown>) => Promise<unknown> }[];
};

describe('AiAssistantService — Frente-5 tools', () => {
  let svc: Svc;
  let prismaMock: Record<string, jest.Mock | Record<string, jest.Mock>>;

  beforeEach(() => {
    prismaMock = {};
    // Cast to any: we only need the properties each test actually touches
    svc = new AiAssistantService(
      prismaMock as never,
      {} as never,
      {} as never,
    ) as Svc;
  });

  // ── Tool registration ─────────────────────────────────────────────────────

  const NEW_TOOLS = [
    'buscar_cliente', 'alertas_negocio', 'flujo_caja_hoy',
    'ventas_por_cajero', 'comparar_periodos', 'clientes_top',
    'cuotas_proximas', 'analisis_categoria',
  ];

  it('registers all 8 new tools', () => {
    const names = new Set(svc.tools().map((d) => d.tool.function.name));
    for (const name of NEW_TOOLS) {
      expect(names.has(name)).toBe(true);
    }
  });

  it('total tool count is 17 (9 original + 8 new)', () => {
    expect(svc.tools()).toHaveLength(17);
  });

  // ── buscar_cliente ────────────────────────────────────────────────────────

  describe('buscar_cliente', () => {
    it('returns error when no nombre nor documento provided', async () => {
      const run = getToolRun(svc, 'buscar_cliente');
      const result = await run('tenant-1', {});
      expect(result).toMatchObject({ error: expect.any(String) });
    });

    it('returns encontrado: false when customer not found', async () => {
      prismaMock.customer = { findFirst: jest.fn().mockResolvedValue(null) };
      const run = getToolRun(svc, 'buscar_cliente');
      const result = await run('tenant-1', { nombre: 'NoExiste' });
      expect(result).toMatchObject({ encontrado: false });
    });

    it('returns customer info when found', async () => {
      prismaMock.customer = {
        findFirst: jest.fn().mockResolvedValue({
          name: 'Juan Pérez', docNumber: '12345678901', phone: '809-123-4567',
          balance: 1500, creditLimit: 5000,
          creditSales: [{ id: 'cs1', principal: 2000, balance: 1500, status: 'OPEN', createdAt: new Date('2026-01-01') }],
        }),
      };
      const run = getToolRun(svc, 'buscar_cliente');
      const result = await run('tenant-1', { nombre: 'Juan' }) as Record<string, unknown>;
      expect(result.encontrado).toBe(true);
      expect(result.nombre).toBe('Juan Pérez');
      expect((result.creditos as unknown[]).length).toBe(1);
    });
  });

  // ── alertas_negocio ───────────────────────────────────────────────────────

  describe('alertas_negocio', () => {
    it('returns stock_bajo and creditos_vencidos sections', async () => {
      prismaMock.$queryRaw = jest.fn().mockResolvedValue([
        { name: 'Aceite 1L', stock: 2, quantityMin: 5 },
      ]);
      prismaMock.creditSale = {
        findMany: jest.fn().mockResolvedValue([
          { customer: { name: 'María García' }, balance: 3000 },
        ]),
      };
      const run = getToolRun(svc, 'alertas_negocio');
      const result = await run('tenant-1', {}) as Record<string, unknown>;
      expect(result).toHaveProperty('stock_bajo');
      expect(result).toHaveProperty('creditos_vencidos');
      const sb = result.stock_bajo as { cantidad: number; productos: unknown[] };
      expect(sb.cantidad).toBe(1);
      const cv = result.creditos_vencidos as { cantidad: number };
      expect(cv.cantidad).toBe(1);
    });
  });

  // ── comparar_periodos ─────────────────────────────────────────────────────

  describe('comparar_periodos', () => {
    it('computes positive variacion when current > previous', async () => {
      prismaMock.sale = {
        aggregate: jest.fn()
          .mockResolvedValueOnce({ _sum: { total: 120000, itbis: 10000 }, _count: 50 }) // actual
          .mockResolvedValueOnce({ _sum: { total: 100000, itbis: 9000 }, _count: 40 }), // anterior
      };
      const run = getToolRun(svc, 'comparar_periodos');
      const result = await run('tenant-1', {}) as Record<string, unknown>;
      expect((result.variacion as string).startsWith('+')).toBe(true);
    });

    it('reports N/A when no previous month data', async () => {
      prismaMock.sale = {
        aggregate: jest.fn()
          .mockResolvedValueOnce({ _sum: { total: 50000, itbis: 5000 }, _count: 20 })
          .mockResolvedValueOnce({ _sum: { total: 0, itbis: 0 }, _count: 0 }),
      };
      const run = getToolRun(svc, 'comparar_periodos');
      const result = await run('tenant-1', {}) as Record<string, unknown>;
      expect(result.variacion).toBe('N/A (sin datos del mes anterior)');
    });
  });

  // ── cuotas_proximas ───────────────────────────────────────────────────────

  describe('cuotas_proximas', () => {
    it('returns cuotas list with correct shape', async () => {
      prismaMock.installment = {
        findMany: jest.fn().mockResolvedValue([
          {
            number: 2, amount: 1500, dueDate: new Date(),
            creditSale: { customer: { name: 'Pedro Martínez' } },
          },
        ]),
      };
      const run = getToolRun(svc, 'cuotas_proximas');
      const result = await run('tenant-1', {}) as Record<string, unknown>;
      expect(result.cantidad).toBe(1);
      const cuotas = result.cuotas as { cliente: string; monto: string; cuota_num: number }[];
      expect(cuotas[0].cliente).toBe('Pedro Martínez');
      expect(cuotas[0].cuota_num).toBe(2);
    });
  });
});

// Helper: extract the run function for a named tool
function getToolRun(svc: Svc, name: string) {
  const def = svc.tools().find((d) => d.tool.function.name === name);
  if (!def) throw new Error(`Tool not found: ${name}`);
  return def.run.bind(svc);
}
