import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { readDbfBuffer, DbfRow, S, NUM } from '../../common/dbf.util';

function slugify(name: string): string {
  return name.trim().toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Z0-9]+/g, '_').replace(/^_|_$/g, '') || 'CAT';
}

export type MigrationType = 'products' | 'customers';

export interface FieldMapping {
  dbfField: string;
  targetField: string | null; // null = skip
}

export interface PreviewResult {
  type: MigrationType;
  totalRecords: number;
  fields: string[];
  mapping: FieldMapping[];
  sample: Record<string, string | number | boolean | null>[];
}

export interface ImportResult {
  created: number;
  updated: number;
  skipped: number;
  errors: string[];
}

// Deterministic semantic mappings for FoxPro → Automatos
const PRODUCTS_MAPPING: Record<string, string> = {
  PROD_CODIG: 'sku',
  PROD_NOMBR: 'name',
  PROD_MARCA: 'brand',
  PROD_UBICA: 'zone',
  PROD_CODBA: 'barcode',
  PROD_COSTO: 'cost',
  PROD_PRECI: 'price',
  PROD_EXIST: 'stock',
  PROD_MINIM: 'quantityMin',
  PROD_MAXIM: 'quantityMax',
  DEPA_CODIG: 'category',
  PROD_ITBIS: 'applyItbis',
  PROD_UNIDA: 'uom',
  PROD_FECHA: 'createdAt',
};

const CUSTOMERS_MAPPING: Record<string, string> = {
  CLIE_NOMBR: 'name',
  CLIE_CEDUL: 'docNumber',
  CLIE_TELEF: 'phone',
  CLIE_DIREC: 'address',
  CLIE_LIMIT: 'creditLimit',
  CLIE_BALAN: 'balance',
};

@Injectable()
export class MigrationService {
  constructor(private prisma: PrismaService) {}

  preview(buf: Buffer, type: MigrationType): PreviewResult {
    const rows: DbfRow[] = [];
    let totalRecords = 0;
    for (const row of readDbfBuffer(buf)) {
      totalRecords++;
      if (rows.length < 15) rows.push(row);
    }

    const fields = rows.length ? Object.keys(rows[0]) : [];
    const baseMap = type === 'products' ? PRODUCTS_MAPPING : CUSTOMERS_MAPPING;

    const mapping: FieldMapping[] = fields.map((f) => ({
      dbfField: f,
      targetField: baseMap[f] ?? null,
    }));

    return {
      type,
      totalRecords,
      fields,
      mapping,
      sample: rows.slice(0, 10).map((r) =>
        Object.fromEntries(
          Object.entries(r).map(([k, v]) => [k, v instanceof Date ? v.toISOString().slice(0, 10) : v]),
        ),
      ),
    };
  }

  async importProducts(tenantId: string, buf: Buffer, mapping: FieldMapping[]): Promise<ImportResult> {
    const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };
    const fieldMap = new Map(mapping.map((m) => [m.dbfField, m.targetField]));

    // Cache zones and categories to avoid N+1 lookups
    const zoneCache = new Map<string, string>(); // name → id
    const categoryCache = new Map<string, string>(); // name → id

    const rows: DbfRow[] = [];
    for (const row of readDbfBuffer(buf)) rows.push(row);

    for (const row of rows) {
      try {
        const get = (target: string) => {
          const field = [...fieldMap.entries()].find(([, t]) => t === target)?.[0];
          return field ? row[field] : undefined;
        };

        const name = S(get('name'));
        if (!name) { result.skipped++; continue; }

        const rawSku = S(get('sku'));
        const sku = rawSku || undefined;
        const rawBarcode = S(get('barcode')).replace(/\s/g, '').slice(0, 30);
        const barcode = rawBarcode || undefined;
        const cost = NUM(get('cost'));
        const price = NUM(get('price')) || cost;
        const stock = Math.round(NUM(get('stock')));
        const quantityMin = NUM(get('quantityMin'));
        const quantityMax = NUM(get('quantityMax')) || undefined;
        const brand = S(get('brand')) || null;
        const uom = S(get('uom')) || 'Unidad';
        const applyItbisRaw = S(get('applyItbis'));
        const taxPercentage = /^[SsYy]$/.test(applyItbisRaw) ? 18 : 0;

        // Zone lookup/create
        let zoneId: string | undefined;
        const zoneName = S(get('zone'));
        if (zoneName) {
          if (zoneCache.has(zoneName)) {
            zoneId = zoneCache.get(zoneName);
          } else {
            const existing = await this.prisma.zone.findFirst({ where: { tenantId, name: zoneName } });
            if (existing) {
              zoneId = existing.id;
            } else {
              const created = await this.prisma.zone.create({ data: { tenantId, name: zoneName } });
              zoneId = created.id;
            }
            zoneCache.set(zoneName, zoneId!);
          }
        }

        // Category lookup/create
        let categoryId: string | undefined;
        const catName = S(get('category'));
        if (catName) {
          if (categoryCache.has(catName)) {
            categoryId = categoryCache.get(catName);
          } else {
            const slug = slugify(catName);
            const existing = await this.prisma.category.findFirst({ where: { tenantId, slug } });
            if (existing) {
              categoryId = existing.id;
            } else {
              const created = await this.prisma.category.create({ data: { tenantId, name: catName, slug } });
              categoryId = created.id;
            }
            categoryCache.set(catName, categoryId!);
          }
        }

        const productData = {
          name,
          brand,
          cost,
          price,
          stock,
          quantityMin,
          quantityMax: quantityMax ?? null,
          taxPercentage,
          uom,
          zoneId: zoneId ?? null,
          categoryId: categoryId ?? null,
          tenantId,
        };

        // Upsert on sku if present, else try barcode, else just create
        if (sku) {
          const existing = await this.prisma.product.findUnique({ where: { sku_tenantId: { sku, tenantId } } });
          if (existing) {
            await this.prisma.product.update({ where: { id: existing.id }, data: { ...productData, barcode: barcode ?? existing.barcode } });
            result.updated++;
          } else {
            await this.prisma.product.create({ data: { ...productData, sku, barcode } });
            result.created++;
          }
        } else if (barcode) {
          const existing = await this.prisma.product.findUnique({ where: { barcode_tenantId: { barcode, tenantId } } });
          if (existing) {
            await this.prisma.product.update({ where: { id: existing.id }, data: productData });
            result.updated++;
          } else {
            await this.prisma.product.create({ data: { ...productData, barcode } });
            result.created++;
          }
        } else {
          // No unique key — check by name to avoid duplicates
          const existing = await this.prisma.product.findFirst({ where: { tenantId, name } });
          if (existing) {
            await this.prisma.product.update({ where: { id: existing.id }, data: productData });
            result.updated++;
          } else {
            await this.prisma.product.create({ data: productData });
            result.created++;
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (result.errors.length < 20) result.errors.push(msg);
      }
    }
    return result;
  }

  async importCustomers(tenantId: string, buf: Buffer, mapping: FieldMapping[]): Promise<ImportResult> {
    const result: ImportResult = { created: 0, updated: 0, skipped: 0, errors: [] };
    const fieldMap = new Map(mapping.map((m) => [m.dbfField, m.targetField]));

    const rows: DbfRow[] = [];
    for (const row of readDbfBuffer(buf)) rows.push(row);

    for (const row of rows) {
      try {
        const get = (target: string) => {
          const field = [...fieldMap.entries()].find(([, t]) => t === target)?.[0];
          return field ? row[field] : undefined;
        };

        const name = S(get('name'));
        if (!name) { result.skipped++; continue; }

        const docNumber = S(get('docNumber')).replace(/\D/g, '') || null;
        const phone = S(get('phone')) || null;
        const address = S(get('address')) || null;
        const creditLimit = NUM(get('creditLimit'));
        const balance = NUM(get('balance'));

        const data = { name, docNumber, phone, address, creditLimit, balance, tenantId };

        if (docNumber) {
          const existing = await this.prisma.customer.findFirst({ where: { tenantId, docNumber } });
          if (existing) {
            await this.prisma.customer.update({ where: { id: existing.id }, data });
            result.updated++;
          } else {
            await this.prisma.customer.create({ data });
            result.created++;
          }
        } else {
          const existing = await this.prisma.customer.findFirst({ where: { tenantId, name } });
          if (existing) {
            await this.prisma.customer.update({ where: { id: existing.id }, data });
            result.updated++;
          } else {
            await this.prisma.customer.create({ data });
            result.created++;
          }
        }
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        if (result.errors.length < 20) result.errors.push(msg);
      }
    }
    return result;
  }
}
