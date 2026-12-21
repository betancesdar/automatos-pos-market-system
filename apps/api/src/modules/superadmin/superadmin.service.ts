import {
  Injectable,
  ConflictException,
  BadRequestException,
  NotFoundException,
} from '@nestjs/common';
import { randomInt } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { NcfType } from '@prisma/client';
import { readDbfBuffer, S, NUM } from '../../common/dbf.util';
import { hashPassword, validateRnc } from '../../common/password.util';
import { signToken } from '../../common/jwt.util';
import { effectivePermissions } from '../../common/permissions.catalog';

function defaultExpiry(): Date {
  const d = new Date();
  d.setFullYear(d.getFullYear() + 1); // Default to 1 year
  return d;
}

interface CreateTenantInput {
  name: string;
  rnc: string;
  phone?: string;
  address?: string;
  plan?: string;
  adminName: string;
  adminUsername?: string;
  adminEmail: string;
  adminPassword: string;
}

interface UpdateTenantInput {
  name?: string;
  rnc?: string;
  phone?: string;
  address?: string;
  plan?: string;
  planCode?: string;
  workflowMode?: string;
  showProductImages?: boolean;
  expiresAt?: Date;
}

const VALID_WORKFLOW_MODES = ['DIRECT', 'BILLER_CASHIER'];

interface RenewTenantInput {
  option: 'MONTH_1' | 'MONTH_6' | 'YEAR_1' | 'INDEFINITE';
}

@Injectable()
export class SuperadminService {
  constructor(private prisma: PrismaService) {}

  async getMetrics() {
    const [total, active, suspended] = await Promise.all([
      this.prisma.tenant.count(),
      this.prisma.tenant.count({ where: { isActive: true, expiresAt: { gte: new Date() } } }),
      this.prisma.tenant.count({
        where: {
          OR: [{ isActive: false }, { expiresAt: { lt: new Date() } }],
        },
      }),
    ]);
    return { totalTenants: total, activeTenants: active, suspendedTenants: suspended };
  }

  async listTenants() {
    return this.prisma.tenant.findMany({
      orderBy: { createdAt: 'desc' },
      include: {
        users: {
          where: { role: 'ADMIN' },
          select: { id: true, name: true, email: true },
          take: 1,
        },
        _count: { select: { users: true, products: true } },
      },
    });
  }

  async setTenantActive(tenantId: string, isActive: boolean) {
    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: { isActive },
    });
  }

  /**
   * Reseteo universal de datos operacionales del tenant.
   * Borra todas las transacciones (ventas, créditos, caja, contabilidad, compras)
   * pero preserva la configuración: Tenant, Users, Products, Categories, Suppliers,
   * Customers (saldo → 0), NCFSequences, EcfConfig, Roles, AccountMapping, etc.
   */
  async resetTenantData(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant no encontrado');

    await this.prisma.$transaction(async (tx) => {
      // 1. Crédito (PromissoryNote → CreditPayment → Installment → CreditSale)
      await tx.promissoryNote.deleteMany({ where: { creditSale: { tenantId } } });
      await tx.creditPayment.deleteMany({ where: { tenantId } });
      await tx.installment.deleteMany({ where: { creditSale: { tenantId } } });
      await tx.creditSale.deleteMany({ where: { tenantId } });

      // 2. Cotizaciones
      await tx.quoteItem.deleteMany({ where: { quote: { tenantId } } });
      await tx.quote.deleteMany({ where: { tenantId } });

      // 3. Pedidos
      await tx.orderItem.deleteMany({ where: { order: { tenantId } } });
      await tx.orderDailyCounter.deleteMany({ where: { tenantId } });
      await tx.order.deleteMany({ where: { tenantId } });

      // 4. e-CF
      await tx.ecfSubmission.deleteMany({ where: { tenantId } });

      // 5. Ventas
      await tx.saleItem.deleteMany({ where: { sale: { tenantId } } });
      await tx.sale.deleteMany({ where: { tenantId } });

      // 6. Caja
      await tx.cashDrawerLog.deleteMany({ where: { tenantId } });
      await tx.cashMovement.deleteMany({ where: { tenantId } });
      await tx.cashReconciliation.deleteMany({ where: { tenantId } });
      await tx.cashSession.deleteMany({ where: { tenantId } });

      // 7. Contabilidad
      await tx.journalLine.deleteMany({ where: { journalEntry: { tenantId } } });
      await tx.journalEntry.deleteMany({ where: { tenantId } });
      await tx.accountingEntry.deleteMany({ where: { tenantId } });
      await tx.accountingPeriod.deleteMany({ where: { tenantId } });

      // 8. Compras
      await tx.supplierInvoiceItem.deleteMany({ where: { supplierInvoice: { tenantId } } });
      await tx.supplierPayment.deleteMany({ where: { tenantId } });
      await tx.supplierInvoice.deleteMany({ where: { tenantId } });

      // 9. Movimientos de inventario y reportes fiscales
      await tx.stockMovement.deleteMany({ where: { tenantId } });
      await tx.fiscalReport.deleteMany({ where: { tenantId } });

      // 10. Resetear saldo de clientes a 0
      await tx.customer.updateMany({ where: { tenantId }, data: { balance: 0 } });

      // 11. Reiniciar contador de pagarés
      await tx.tenant.update({ where: { id: tenantId }, data: { promissoryCounter: 0 } });
    }, { timeout: 60_000 });

    return { ok: true, tenantId, message: 'Datos operacionales eliminados correctamente' };
  }

  async createTenant(data: CreateTenantInput) {
    if (!data.name?.trim()) throw new BadRequestException('Business name is required');
    if (!validateRnc(data.rnc)) throw new BadRequestException('RNC must be 9 or 11 digits');
    if (!data.adminEmail?.trim()) throw new BadRequestException('Admin email is required');
    if (!data.adminPassword || data.adminPassword.length < 4) {
      throw new BadRequestException('Admin password must be at least 4 characters');
    }

    const rnc = data.rnc.replace(/\D/g, '');
    const existingRnc = await this.prisma.tenant.findUnique({ where: { rnc } });
    if (existingRnc) throw new ConflictException('RNC already registered');

    const existingEmail = await this.prisma.user.findUnique({
      where: { email: data.adminEmail.trim().toLowerCase() },
    });
    if (existingEmail) throw new ConflictException('Admin email already in use');

    return this.prisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          name: data.name.trim(),
          rnc,
          phone: data.phone,
          address: data.address,
          plan: data.plan || 'BASIC',
          isActive: true,
          expiresAt: defaultExpiry(),
        },
      });

      await tx.nCFSequence.createMany({
        data: [
          { tenantId: tenant.id, type: NcfType.CONSUMIDOR_FINAL, prefix: 'B02', nextValue: 1 },
          { tenantId: tenant.id, type: NcfType.CREDITO_FISCAL, prefix: 'B01', nextValue: 1 },
          { tenantId: tenant.id, type: NcfType.GUBERNAMENTAL, prefix: 'B15', nextValue: 1 },
        ],
      });

      const admin = await tx.user.create({
        data: {
          name: data.adminName.trim(),
          // The provisioning UI may omit a username; derive a globally unique
          // login from the email local-part and new tenant ID in that case.
          username: (data.adminUsername?.trim() || `${data.adminEmail.split('@')[0]}-${tenant.id.slice(0, 6)}`).toLowerCase(),
          email: data.adminEmail.trim().toLowerCase(),
          password: hashPassword(data.adminPassword),
          role: 'ADMIN',
          tenantId: tenant.id,
        },
        select: { id: true, name: true, email: true, role: true },
      });

      return { tenant, admin };
    });
  }

  /**
   * Generate impersonation token for a tenant.
   * Returns a short-lived JWT scoped to the tenant with ADMIN role.
   */
  async impersonateTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: {
        users: {
          where: { role: 'ADMIN' },
          select: { id: true, name: true, email: true, username: true },
          take: 1,
        },
      },
    });

    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    const adminUser = tenant.users[0];
    if (!adminUser) {
      throw new BadRequestException('Tenant has no admin user');
    }

    // Generate a short-lived token (1 hour) for impersonation
    const token = signToken({
      sub: adminUser.id,
      username: adminUser.username,
      email: adminUser.email,
      role: 'ADMIN',
      tenantId: tenant.id,
      permissions: effectivePermissions('ADMIN'),
    });

    return {
      token,
      tenant: {
        id: tenant.id,
        name: tenant.name,
        rnc: tenant.rnc,
        plan: tenant.plan,
      },
      user: adminUser,
    };
  }

  /**
   * Lista TODOS los usuarios de un tenant (plan de contingencia / soporte).
   */
  async listTenantUsers(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { id: true } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return this.prisma.user.findMany({
      where: { tenantId },
      select: { id: true, name: true, email: true, username: true, role: true, createdAt: true },
      orderBy: [{ role: 'asc' }, { name: 'asc' }],
    });
  }

  /**
   * Resetea la contraseña de un usuario de un tenant. Si no se pasa una nueva,
   * genera una temporal legible y la DEVUELVE en claro (única vez) para que el
   * super admin se la entregue al cliente. La contraseña se guarda hasheada.
   */
  async resetUserPassword(tenantId: string, userId: string, newPassword?: string) {
    const user = await this.prisma.user.findFirst({
      where: { id: userId, tenantId },
      select: { id: true, name: true, email: true, username: true },
    });
    if (!user) throw new NotFoundException('User not found in this tenant');

    let password = (newPassword ?? '').trim();
    const generated = !password;
    if (generated) {
      // Temporal legible: p.ej. "Temp-7421"
      password = `Temp-${randomInt(1000, 9999)}`;
    }
    if (password.length < 4) {
      throw new BadRequestException('Password must be at least 4 characters');
    }

    await this.prisma.user.update({
      where: { id: user.id },
      data: { password: hashPassword(password) },
    });

    return {
      user: { id: user.id, name: user.name, email: user.email, username: user.username },
      // En claro SOLO si la generamos nosotros (para mostrarla una vez en pantalla).
      temporaryPassword: generated ? password : undefined,
      generated,
    };
  }

  /**
   * Update tenant details
   */
  async updateTenant(tenantId: string, data: UpdateTenantInput) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    // Validate RNC if provided
    if (data.rnc) {
      const cleanRnc = data.rnc.replace(/\D/g, '');
      if (!validateRnc(cleanRnc)) {
        throw new BadRequestException('RNC must be 9 or 11 digits');
      }

      // Check if RNC is already taken by another tenant
      const existing = await this.prisma.tenant.findFirst({
        where: { rnc: cleanRnc, id: { not: tenantId } },
      });
      if (existing) {
        throw new ConflictException('RNC already in use by another tenant');
      }

      data.rnc = cleanRnc;
    }

    if (data.workflowMode && !VALID_WORKFLOW_MODES.includes(data.workflowMode)) {
      throw new BadRequestException(
        `workflowMode must be one of: ${VALID_WORKFLOW_MODES.join(', ')}`,
      );
    }

    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        name: data.name?.trim(),
        rnc: data.rnc,
        phone: data.phone,
        address: data.address,
        plan: data.plan,
        planCode: data.planCode,
        workflowMode: data.workflowMode,
        showProductImages: data.showProductImages,
        expiresAt: data.expiresAt,
      },
    });
  }

  /**
   * Renew/Extend tenant expiration date and activate
   */
  async renewTenant(tenantId: string, input: RenewTenantInput) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) {
      throw new NotFoundException('Tenant not found');
    }

    let newExpiry: Date;
    const now = new Date();

    switch (input.option) {
      case 'MONTH_1':
        newExpiry = new Date(now);
        newExpiry.setMonth(newExpiry.getMonth() + 1);
        break;
      case 'MONTH_6':
        newExpiry = new Date(now);
        newExpiry.setMonth(newExpiry.getMonth() + 6);
        break;
      case 'YEAR_1':
        newExpiry = new Date(now);
        newExpiry.setFullYear(newExpiry.getFullYear() + 1);
        break;
      case 'INDEFINITE':
        newExpiry = new Date('2099-12-31');
        break;
      default:
        throw new BadRequestException('Invalid renewal option');
    }

    return this.prisma.tenant.update({
      where: { id: tenantId },
      data: {
        expiresAt: newExpiry,
        isActive: true,
      },
    });
  }

  /**
   * Delete tenant and associated data (with cascading)
   */
  async deleteTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant not found');

    // Step 1: clear all operational data (handles inter-model FK ordering)
    await this.resetTenantData(tenantId);

    // Step 2: delete remaining catalog/config in dependency-safe order
    await this.prisma.$transaction(async (tx) => {
      await tx.creditNoteItem.deleteMany({ where: { creditNote: { tenantId } } });
      await tx.creditNote.deleteMany({ where: { tenantId } });
      await tx.debitNoteItem.deleteMany({ where: { debitNote: { tenantId } } });
      await tx.debitNote.deleteMany({ where: { tenantId } });
      await tx.warehouseStock.deleteMany({ where: { tenantId } });
      await tx.warehouse.deleteMany({ where: { tenantId } });
      await tx.stockMovement.deleteMany({ where: { tenantId } });
      await tx.product.deleteMany({ where: { tenantId } });
      await tx.category.deleteMany({ where: { tenantId } });
      await tx.zone.deleteMany({ where: { tenantId } });
      await tx.supplier.deleteMany({ where: { tenantId } });
      await tx.account.deleteMany({ where: { tenantId } });
      await tx.customer.deleteMany({ where: { tenantId } });
      await tx.documentTemplate.deleteMany({ where: { tenantId } });
      await tx.nCFSequence.deleteMany({ where: { tenantId } });
      await tx.user.deleteMany({ where: { tenantId } });
    }, { timeout: 30_000 });

    // Step 3: delete the tenant itself
    await this.prisma.tenant.delete({ where: { id: tenantId } });

    return { success: true, message: 'Tenant deleted successfully' };
  }

  // ───────────────────── Métricas de ventas por tenant ─────────────────────

  async tenantMetrics(tenantId: string, range: 'today' | '7d' | '30d' = '30d') {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!tenant) throw new NotFoundException('Tenant not found');

    const now = new Date();
    const from = new Date(now);
    if (range === 'today') from.setHours(0, 0, 0, 0);
    else if (range === '7d') from.setDate(from.getDate() - 7);
    else from.setDate(from.getDate() - 30);

    const [agg, byDayRaw] = await Promise.all([
      this.prisma.sale.aggregate({
        where: { tenantId, status: 'COMPLETED', createdAt: { gte: from } },
        _sum: { total: true, itbis: true },
        _count: true,
      }),
      this.prisma.$queryRaw<{ day: Date; count: bigint; revenue: number }[]>`
        SELECT date_trunc('day', "createdAt") AS day,
               count(*) AS count,
               COALESCE(sum(total), 0) AS revenue
        FROM "Sale"
        WHERE "tenantId" = ${tenantId} AND status = 'COMPLETED' AND "createdAt" >= ${from}
        GROUP BY 1 ORDER BY 1`,
    ]);

    return {
      range,
      salesCount: agg._count,
      revenue: agg._sum.total ?? 0,
      itbis: agg._sum.itbis ?? 0,
      byDay: byDayRaw.map((r) => ({
        day: r.day.toISOString().slice(0, 10),
        count: Number(r.count),
        revenue: parseFloat(Number(r.revenue).toFixed(2)),
      })),
    };
  }

  /** Aggregate revenue of the last 30 days across all tenants (one query). */
  async revenueByTenant() {
    const from = new Date();
    from.setDate(from.getDate() - 30);

    const grouped = await this.prisma.sale.groupBy({
      by: ['tenantId'],
      where: { status: 'COMPLETED', createdAt: { gte: from } },
      _sum: { total: true },
      _count: true,
    });
    const tenants = await this.prisma.tenant.findMany({
      select: { id: true, name: true },
    });
    const nameById = new Map(tenants.map((t) => [t.id, t.name]));

    return grouped
      .map((g) => ({
        tenantId: g.tenantId,
        tenantName: nameById.get(g.tenantId) ?? '(eliminado)',
        salesCount: g._count,
        revenue: parseFloat((g._sum.total ?? 0).toFixed(2)),
      }))
      .sort((a, b) => b.revenue - a.revenue);
  }

  // ───────────────────── Secuencias NCF por tenant ─────────────────────

  async listNcfSequences(tenantId: string) {
    return this.prisma.nCFSequence.findMany({
      where: { tenantId },
      orderBy: { type: 'asc' },
    });
  }

  async upsertNcfSequence(
    tenantId: string,
    data: { type: NcfType; prefix: string; nextValue: number },
  ) {
    if (!data.prefix?.trim()) throw new BadRequestException('prefix requerido');
    if (!Number.isInteger(data.nextValue) || data.nextValue < 1) {
      throw new BadRequestException('nextValue debe ser un entero >= 1');
    }
    return this.prisma.nCFSequence.upsert({
      where: { tenantId_type: { tenantId, type: data.type } },
      create: { tenantId, type: data.type, prefix: data.prefix.trim(), nextValue: data.nextValue },
      update: { prefix: data.prefix.trim(), nextValue: data.nextValue },
    });
  }

  async deleteNcfSequence(tenantId: string, type: NcfType) {
    await this.prisma.nCFSequence.deleteMany({ where: { tenantId, type } });
    return { success: true };
  }

  // ───────────────────── Planes ─────────────────────

  async listPlans() {
    return this.prisma.plan.findMany({
      orderBy: { monthlyPrice: 'asc' },
      include: { _count: { select: { tenants: true } } },
    });
  }

  async upsertPlan(data: {
    code: string;
    name: string;
    monthlyPrice?: number;
    maxUsers?: number;
    maxProducts?: number;
  }) {
    if (!data.code?.trim() || !data.name?.trim()) {
      throw new BadRequestException('code y name son requeridos');
    }
    const code = data.code.trim().toUpperCase();
    return this.prisma.plan.upsert({
      where: { code },
      create: {
        code,
        name: data.name.trim(),
        monthlyPrice: data.monthlyPrice ?? 0,
        maxUsers: data.maxUsers ?? 5,
        maxProducts: data.maxProducts ?? 1000,
      },
      update: {
        name: data.name.trim(),
        monthlyPrice: data.monthlyPrice,
        maxUsers: data.maxUsers,
        maxProducts: data.maxProducts,
      },
    });
  }

  async deletePlan(code: string) {
    const inUse = await this.prisma.tenant.count({ where: { planCode: code } });
    if (inUse > 0) {
      throw new ConflictException(`Hay ${inUse} tenant(s) usando este plan`);
    }
    await this.prisma.plan.delete({ where: { code } });
    return { success: true };
  }

  // ───────────────────── Migración FoxPro ─────────────────────

  /**
   * Migra Productos y/o Clientes desde buffers de archivos .DBF subidos por el
   * super admin. Idempotente: productos por SKU, clientes por tag [fox:CODIGO].
   * Los nombres de producto se limpian (patrones con fechas embebidas) y se
   * asigna categoría automáticamente por keywords.
   */
  async migrateFromDbf(
    tenantId: string,
    files: { productos?: Buffer; clientes?: Buffer },
  ): Promise<{
    products?: { ok: number; errors: number; categorized: number };
    customers?: { created: number; updated: number; errors: number };
  }> {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      select: { id: true },
    });
    if (!tenant) throw new NotFoundException('Tenant not found');

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const result: {
      products?: { ok: number; errors: number; categorized: number };
      customers?: { created: number; updated: number; errors: number };
    } = {};

    // ── Productos ──
    if (files.productos) {
      const buf = files.productos;
      const rows: Array<{
        sku: string;
        barcode: string | null;
        name: string;
        uom: string;
        basePrice: number;
        price: number;
        cost: number;
        taxPercentage: number;
        stock: number;
        inferredCategory: string | null;
      }> = [];
      const seenBarcode = new Set<string>();

      for (const r of readDbfBuffer(buf)) {
        if (S(r.PROD_STATU) !== 'S') continue;
        const sku = S(r.PROD_CODIG);
        if (!sku) continue;
        const refer = S(r.PROD_REFER);
        const taxed = S(r.PROD_ITBIS) === 'S';
        const price = round2(NUM(r.PROD_PRECI));
        const basePrice = taxed && price > 0 ? round2(price / 1.18) : price;
        const cost = round2(NUM(r.PROD_COSUL) || NUM(r.PROD_COSPR));
        const stock = Math.max(0, Math.round(NUM(r.PROD_EXIS2) || NUM(r.PROD_ALMAC)));
        const looksBarcode = /^\d{6,}$/.test(refer) && refer !== sku;
        let barcode: string | null = looksBarcode ? refer : null;
        if (barcode) {
          if (seenBarcode.has(barcode)) barcode = null;
          else seenBarcode.add(barcode);
        }
        const rawName = S(r.PROD_NOMBR) || `Producto ${sku}`;
        const cleanName = cleanProductName(rawName);
        rows.push({
          sku,
          barcode,
          name: cleanName,
          uom: S(r.PROD_UNIDA) || 'Unidad',
          basePrice,
          price,
          cost,
          taxPercentage: taxed ? 18 : 0,
          stock,
          inferredCategory: inferCategory(cleanName),
        });
      }

      // Build/upsert categories that were inferred
      const categoryNames = [...new Set(rows.map((r) => r.inferredCategory).filter(Boolean) as string[])];
      const categoryIdMap = new Map<string, string>();
      for (const catName of categoryNames) {
        const slug = catName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '-').replace(/[^a-z0-9-]/g, '');
        const cat = await this.prisma.category.upsert({
          where: { slug_tenantId: { slug, tenantId } },
          create: { tenantId, name: catName, slug },
          update: {},
          select: { id: true },
        });
        categoryIdMap.set(catName, cat.id);
      }

      let ok = 0;
      let errors = 0;
      let categorized = 0;
      const CHUNK = 50;
      for (let i = 0; i < rows.length; i += CHUNK) {
        await Promise.all(
          rows.slice(i, i + CHUNK).map(async (m) => {
            try {
              const categoryId = m.inferredCategory ? categoryIdMap.get(m.inferredCategory) ?? null : null;
              await this.prisma.product.upsert({
                where: { sku_tenantId: { sku: m.sku, tenantId } },
                create: {
                  tenantId,
                  sku: m.sku,
                  barcode: m.barcode,
                  name: m.name,
                  uom: m.uom,
                  basePrice: m.basePrice,
                  price: m.price,
                  cost: m.cost,
                  taxPercentage: m.taxPercentage,
                  stock: m.stock,
                  ...(categoryId ? { categoryId } : {}),
                },
                update: {
                  name: m.name,
                  uom: m.uom,
                  basePrice: m.basePrice,
                  price: m.price,
                  cost: m.cost,
                  taxPercentage: m.taxPercentage,
                  stock: m.stock,
                  ...(m.barcode ? { barcode: m.barcode } : {}),
                  ...(categoryId ? { categoryId } : {}),
                },
              });
              ok++;
              if (categoryId) categorized++;
            } catch {
              errors++;
            }
          }),
        );
      }
      result.products = { ok, errors, categorized };
    }

    // ── Clientes ──
    if (files.clientes) {
      const buf = files.clientes;
      const existing = await this.prisma.customer.findMany({
        where: { tenantId, notes: { startsWith: '[fox:' } },
        select: { id: true, notes: true },
      });
      const byCode = new Map<string, string>();
      for (const c of existing) {
        const mm = c.notes?.match(/^\[fox:([^\]]+)\]/);
        if (mm) byCode.set(mm[1], c.id);
      }

      let created = 0;
      let updated = 0;
      let errors = 0;
      const digits = (v: string) => v.replace(/\D/g, '');

      for (const r of readDbfBuffer(buf)) {
        const name = S(r.CLIE_NOMBR);
        if (!name) continue;
        const legacyCode = S(r.CLIE_CODIG);
        const ced = digits(S(r.CLIE_CEDUL));
        let docType: 'RNC' | 'CEDULA' | 'NONE' = 'NONE';
        if (ced.length === 9) docType = 'RNC';
        else if (ced.length === 11) docType = 'CEDULA';
        const email = S(r.CLIE_MAIL);
        const address = [S(r.CLIE_DIREC), S(r.CLIE_CIUDA)]
          .filter(Boolean)
          .join(', ');
        const data = {
          name,
          docType,
          docNumber: ced || null,
          phone: S(r.CLIE_TELEF) || S(r.CLIE_CELUL) || null,
          email: email.includes('@') ? email : null,
          address: address || null,
          creditLimit: round2(NUM(r.CLIE_LIMIT)),
          balance: round2(NUM(r.CLIE_BALAN)),
          isActive: S(r.CLIE_STATU) === 'S',
          notes: `[fox:${legacyCode}]`,
        };
        try {
          const id = byCode.get(legacyCode);
          if (id) {
            await this.prisma.customer.update({ where: { id }, data });
            updated++;
          } else {
            await this.prisma.customer.create({ data: { tenantId, ...data } });
            created++;
          }
        } catch {
          errors++;
        }
      }
      result.customers = { created, updated, errors };
    }

    return result;
  }
}

// ─── Helpers de migración ───────────────────────────────────────────────────

function cleanProductName(raw: string): string {
  return raw
    // Strip trailing "- - DD-MM-YYYY ..." or "- DD/MM/YYYY ..." patterns (bad FoxPro entries)
    .replace(/[\s\-]+\d{1,2}[-/]\d{1,2}[-/]\d{2,4}.*$/, '')
    .replace(/^[\s\-]+|[\s\-]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const CATEGORY_KEYWORDS: Array<[RegExp, string]> = [
  [/\b(aceite|ajonjol[íi])\b/i, 'Aceites'],
  [/\b(arroz)\b/i, 'Arroz'],
  [/\b(azucar|az[uú]car)\b/i, 'Azúcar'],
  [/\b(cafe|caf[eé]|nescaf[eé])\b/i, 'Café'],
  [/\b(cereal|corn\s*flakes|avena|granola)\b/i, 'Cereales'],
  [/\b(embutido|salami|jam[oó]n|salchicha|longaniza)\b/i, 'Embutidos'],
  [/\b(detergente|jabon\s+ropa|lavanderia)\b/i, 'Detergentes'],
  [/\b(champú|shampoo|acondicionador)\b/i, 'Cuidado Personal'],
  [/\b(desodorante|colonia|perfume)\b/i, 'Cuidado Personal'],
  [/\b(jabón|jabon|gel\s+ba[nñ]o)\b/i, 'Cuidado Personal'],
  [/\b(leche|yogur|queso|mantequilla|crema)\b/i, 'Lácteos'],
  [/\b(pan|galleta|bizcocho|cake|pastelito)\b/i, 'Panadería y Repostería'],
  [/\b(harina|maizena|maicena)\b/i, 'Harinas'],
  [/\b(pasta|espagueti|macarron|fideos?)\b/i, 'Pastas'],
  [/\b(salsa|ketchup|mayones|mostaza|vinagre)\b/i, 'Salsas y Condimentos'],
  [/\b(sal\b|pimienta|orégano|sazon|hierba|especia|culantro|aj[ií])\b/i, 'Especias y Condimentos'],
  [/\b(pollo|carne|cerdo|res|pescado|atún|atun|sardina)\b/i, 'Carnes y Proteínas'],
  [/\b(tomate|cebolla|ajo|papa|pl[aá]tano|yuca|habichuela)\b/i, 'Frutas y Verduras'],
  [/\b(refresco|jugo|agua\s+mineral|bebida|cerveza|ron|whisky|vino)\b/i, 'Bebidas'],
  [/\b(dulce|caramelo|chicle|chocolate|confites?|candy)\b/i, 'Dulces y Confitería'],
  [/\b(cigarrillo|tabaco)\b/i, 'Tabaco'],
  [/\b(panal|pa[nñ]al|toalla\s+sanitaria|kotex|tampón)\b/i, 'Higiene Personal'],
  [/\b(papel\s+higi[eé]nico|toalla\s+cocina|servilleta|pa[nñ]uelo)\b/i, 'Papel y Cartón'],
  [/\b(bombillo|foco|candela|vela|pila|bateria)\b/i, 'Artículos del Hogar'],
  [/\b(botella|vaso|plato|tenedor|cuchara|cuchillo|envase)\b/i, 'Artículos del Hogar'],
  [/\b(cloro|desinfectante|lysol|limpiador|amoniaco)\b/i, 'Productos de Limpieza'],
  [/\b(llave|tornillo|tuerca|clavo|martillo|cinta|pegamento)\b/i, 'Ferretería'],
  [/\b(medicina|medicamento|pastilla|vitamina|analg[eé]sico)\b/i, 'Farmacia'],
  [/\b(helado|mantecado)\b/i, 'Helados'],
  [/\b(frijol|habichuela|lenteja|gandul)\b/i, 'Granos y Legumbres'],
];

function inferCategory(name: string): string | null {
  const lower = name.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const [re, cat] of CATEGORY_KEYWORDS) {
    if (re.test(lower)) return cat;
  }
  return null;
}
