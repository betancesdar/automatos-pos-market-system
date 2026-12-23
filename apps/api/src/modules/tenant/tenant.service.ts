import { Injectable, NotFoundException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { NcfType } from '@prisma/client';
import { Prisma } from '@prisma/client';
const D = (n: Prisma.Decimal.Value) => new Prisma.Decimal(n);
import { validateRnc } from '../../common/password.util';

interface NcfSequenceInput {
  type: NcfType;
  prefix: string;
  nextValue: number;
}

interface UpdateTenantInput {
  name?: string;
  rnc?: string;
  phone?: string;
  address?: string;
  commercialName?: string;
  receiptLogoUrl?: string;
  receiptFooter?: string;
  paperSize?: string;
  printerType?: string;
  printerNetworkIp?: string | null;
  printerNetworkPort?: number | null;
  sellWithoutStock?: boolean;
  managerPin?: string | null;
  ncfSequences?: NcfSequenceInput[];
}

export interface UpdateFiscalConfigInput {
  enabledTaxCodes?: string[];
  defaultTaxPercentage?: number;
  applyIsrRetention?: boolean;
  isrRetentionPct?: number;
  applyItbisRetention?: boolean;
  itbisRetentionPct?: number;
  enabledDgiiFormats?: string[];
  defaultExportFormat?: string;
  fiscalCloseAlertDays?: number | null;
  ncfWarningThreshold?: number;
  strictNcfValidation?: boolean;
  fiscalYearStartMonth?: number;
  autoVoidOnReturn?: boolean;
}

const VALID_PAPER_SIZES = ['58mm', '80mm'];
const VALID_PRINTER_TYPES = ['thermal', 'network', 'matrix'];
const VALID_EXPORT_FORMATS = ['txt', 'xlsx'];
const VALID_DGII_FORMATS = ['606', '607', '608', 'IT1', '623'];
const VALID_TAX_CODES = ['ITBIS_18', 'ITBIS_16', 'EXENTO', 'TASA_0'];
const VALID_TAX_TYPES = ['ITBIS', 'ISC', 'PropinalLegal', 'ExentoE', 'NoFacturable', 'CDT', 'Otro'];
const VALID_RETENTION_TYPES = ['RetencionITBIS', 'RetencionISR', 'Otro'];

export interface TaxInput {
  nombre: string;
  tipo: string;
  porcentaje: number;
  impuestoAcreditable?: boolean;
  cuentaContableVentas: string;
  cuentaContableCompras: string;
  descripcion?: string;
}

export interface RetentionInput {
  nombre: string;
  tipo: string;
  tipoDgii?: string;
  porcentaje: number;
  cuentaContableVentas?: string;
  cuentaContableCompras?: string;
  cuentaContableAsumidas?: string;
  descripcion?: string;
}

@Injectable()
export class TenantService {
  constructor(private prisma: PrismaService) {}

  async getTenant(tenantId: string) {
    const tenant = await this.prisma.tenant.findUnique({
      where: { id: tenantId },
      include: { ncfSequences: { orderBy: { type: 'asc' } } },
    });
    if (!tenant) throw new NotFoundException('Tenant not found');
    return tenant;
  }

  /**
   * Returns the fiscal config for a tenant, creating it with safe defaults if it
   * doesn't exist yet (upsert-on-read pattern — avoids a separate "init" step).
   */
  async getFiscalConfig(tenantId: string) {
    const existing = await this.prisma.tenantFiscalConfig.findUnique({ where: { tenantId } });
    if (existing) return this.serializeFiscalConfig(existing);

    // First access — create with defaults so the UI always gets a full object
    const created = await this.prisma.tenantFiscalConfig.create({ data: { tenantId } });
    return this.serializeFiscalConfig(created);
  }

  async updateFiscalConfig(tenantId: string, data: UpdateFiscalConfigInput) {
    // Validate inputs before touching the DB
    if (data.defaultExportFormat && !VALID_EXPORT_FORMATS.includes(data.defaultExportFormat)) {
      throw new BadRequestException(`defaultExportFormat must be one of: ${VALID_EXPORT_FORMATS.join(', ')}`);
    }
    if (data.enabledDgiiFormats) {
      const invalid = data.enabledDgiiFormats.filter((f) => !VALID_DGII_FORMATS.includes(f));
      if (invalid.length) throw new BadRequestException(`Invalid DGII formats: ${invalid.join(', ')}`);
    }
    if (data.enabledTaxCodes) {
      const invalid = data.enabledTaxCodes.filter((c) => !VALID_TAX_CODES.includes(c));
      if (invalid.length) throw new BadRequestException(`Invalid tax codes: ${invalid.join(', ')}`);
    }
    if (data.fiscalYearStartMonth !== undefined && (data.fiscalYearStartMonth < 1 || data.fiscalYearStartMonth > 12)) {
      throw new BadRequestException('fiscalYearStartMonth must be between 1 and 12');
    }
    if (data.ncfWarningThreshold !== undefined && data.ncfWarningThreshold < 1) {
      throw new BadRequestException('ncfWarningThreshold must be at least 1');
    }

    const updated = await this.prisma.tenantFiscalConfig.upsert({
      where: { tenantId },
      create: {
        tenantId,
        ...(data.enabledTaxCodes !== undefined && { enabledTaxCodes: data.enabledTaxCodes }),
        ...(data.defaultTaxPercentage !== undefined && { defaultTaxPercentage: D(data.defaultTaxPercentage) }),
        ...(data.applyIsrRetention !== undefined && { applyIsrRetention: data.applyIsrRetention }),
        ...(data.isrRetentionPct !== undefined && { isrRetentionPct: D(data.isrRetentionPct) }),
        ...(data.applyItbisRetention !== undefined && { applyItbisRetention: data.applyItbisRetention }),
        ...(data.itbisRetentionPct !== undefined && { itbisRetentionPct: D(data.itbisRetentionPct) }),
        ...(data.enabledDgiiFormats !== undefined && { enabledDgiiFormats: data.enabledDgiiFormats }),
        ...(data.defaultExportFormat !== undefined && { defaultExportFormat: data.defaultExportFormat }),
        ...(data.fiscalCloseAlertDays !== undefined && { fiscalCloseAlertDays: data.fiscalCloseAlertDays }),
        ...(data.ncfWarningThreshold !== undefined && { ncfWarningThreshold: data.ncfWarningThreshold }),
        ...(data.strictNcfValidation !== undefined && { strictNcfValidation: data.strictNcfValidation }),
        ...(data.fiscalYearStartMonth !== undefined && { fiscalYearStartMonth: data.fiscalYearStartMonth }),
        ...(data.autoVoidOnReturn !== undefined && { autoVoidOnReturn: data.autoVoidOnReturn }),
      },
      update: {
        ...(data.enabledTaxCodes !== undefined && { enabledTaxCodes: data.enabledTaxCodes }),
        ...(data.defaultTaxPercentage !== undefined && { defaultTaxPercentage: D(data.defaultTaxPercentage) }),
        ...(data.applyIsrRetention !== undefined && { applyIsrRetention: data.applyIsrRetention }),
        ...(data.isrRetentionPct !== undefined && { isrRetentionPct: D(data.isrRetentionPct) }),
        ...(data.applyItbisRetention !== undefined && { applyItbisRetention: data.applyItbisRetention }),
        ...(data.itbisRetentionPct !== undefined && { itbisRetentionPct: D(data.itbisRetentionPct) }),
        ...(data.enabledDgiiFormats !== undefined && { enabledDgiiFormats: data.enabledDgiiFormats }),
        ...(data.defaultExportFormat !== undefined && { defaultExportFormat: data.defaultExportFormat }),
        ...(data.fiscalCloseAlertDays !== undefined && { fiscalCloseAlertDays: data.fiscalCloseAlertDays }),
        ...(data.ncfWarningThreshold !== undefined && { ncfWarningThreshold: data.ncfWarningThreshold }),
        ...(data.strictNcfValidation !== undefined && { strictNcfValidation: data.strictNcfValidation }),
        ...(data.fiscalYearStartMonth !== undefined && { fiscalYearStartMonth: data.fiscalYearStartMonth }),
        ...(data.autoVoidOnReturn !== undefined && { autoVoidOnReturn: data.autoVoidOnReturn }),
      },
    });

    return this.serializeFiscalConfig(updated);
  }

  /** Convert Decimal fields to plain numbers for JSON serialization. */
  private serializeFiscalConfig(cfg: Awaited<ReturnType<typeof this.prisma.tenantFiscalConfig.findUniqueOrThrow>>) {
    return {
      ...cfg,
      defaultTaxPercentage: Number(cfg.defaultTaxPercentage),
      isrRetentionPct: Number(cfg.isrRetentionPct),
      itbisRetentionPct: Number(cfg.itbisRetentionPct),
    };
  }

  async updateTenant(tenantId: string, data: UpdateTenantInput) {
    const existing = await this.prisma.tenant.findUnique({ where: { id: tenantId } });
    if (!existing) throw new NotFoundException('Tenant not found');

    if (data.rnc && !validateRnc(data.rnc)) {
      throw new BadRequestException('RNC must be 9 or 11 digits');
    }
    if (data.paperSize && !VALID_PAPER_SIZES.includes(data.paperSize)) {
      throw new BadRequestException('paperSize must be one of: ' + VALID_PAPER_SIZES.join(', '));
    }
    if (data.printerType && !VALID_PRINTER_TYPES.includes(data.printerType)) {
      throw new BadRequestException('printerType must be one of: ' + VALID_PRINTER_TYPES.join(', '));
    }
    if (data.printerNetworkPort !== undefined && data.printerNetworkPort !== null) {
      if (data.printerNetworkPort < 1 || data.printerNetworkPort > 65535) {
        throw new BadRequestException('printerNetworkPort must be between 1 and 65535');
      }
    }

    return this.prisma.$transaction(async (tx) => {
      await tx.tenant.update({
        where: { id: tenantId },
        data: {
          name: data.name,
          rnc: data.rnc?.replace(/\D/g, '') || data.rnc,
          phone: data.phone,
          address: data.address,
          commercialName: data.commercialName,
          receiptLogoUrl: data.receiptLogoUrl,
          receiptFooter: data.receiptFooter,
          paperSize: data.paperSize,
          ...(data.printerType !== undefined && { printerType: data.printerType }),
          ...(data.printerNetworkIp !== undefined && { printerNetworkIp: data.printerNetworkIp }),
          ...(data.printerNetworkPort !== undefined && { printerNetworkPort: data.printerNetworkPort }),
          ...(data.sellWithoutStock !== undefined && { sellWithoutStock: data.sellWithoutStock }),
          ...(data.managerPin !== undefined && { managerPin: data.managerPin || null }),
        },
      });

      if (data.ncfSequences?.length) {
        for (const seq of data.ncfSequences) {
          await tx.nCFSequence.upsert({
            where: { tenantId_type: { tenantId, type: seq.type } },
            create: {
              tenantId,
              type: seq.type,
              prefix: seq.prefix,
              nextValue: seq.nextValue,
            },
            update: {
              prefix: seq.prefix,
              nextValue: seq.nextValue,
            },
          });
        }
      }

      return tx.tenant.findUnique({
        where: { id: tenantId },
        include: { ncfSequences: { orderBy: { type: 'asc' } } },
      });
    });
  }

  // ── Network Printer ───────────────────────────────────────────────────────

  async printToNetworkPrinter(tenantId: string, bytes: number[]) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { printerNetworkIp: true, printerNetworkPort: true } });
    if (!tenant) throw new NotFoundException('Tenant not found');
    if (!tenant.printerNetworkIp) throw new BadRequestException('No network printer configured');

    const ip = tenant.printerNetworkIp;
    const port = tenant.printerNetworkPort ?? 9100;
    const buffer = Buffer.from(bytes);

    await new Promise<void>((resolve, reject) => {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const net = require('net') as typeof import('net');
      const socket = net.createConnection({ host: ip, port }, () => {
        socket.write(buffer, () => {
          socket.end();
          resolve();
        });
      });
      socket.setTimeout(5000);
      socket.on('timeout', () => { socket.destroy(); reject(new Error('Printer connection timed out')); });
      socket.on('error', reject);
    });

    return { ok: true };
  }

  // ── Tax CRUD ─────────────────────────────────────────────────────────────

  private readonly DEFAULT_TAXES = [
    { nombre: 'ITBIS',     tipo: 'ITBIS',         porcentaje: 18, impuestoAcreditable: true,  cuentaContableVentas: 'ITBIS por pagar',    cuentaContableCompras: 'ITBIS a favor' },
    { nombre: 'ITBIS 16%', tipo: 'ITBIS',         porcentaje: 16, impuestoAcreditable: true,  cuentaContableVentas: 'ITBIS por pagar',    cuentaContableCompras: 'ITBIS a favor' },
    { nombre: 'ITBIS 0%',  tipo: 'ITBIS',         porcentaje: 0,  impuestoAcreditable: true,  cuentaContableVentas: 'ITBIS por pagar',    cuentaContableCompras: 'ITBIS a favor' },
    { nombre: 'Exento',    tipo: 'ExentoE',        porcentaje: 0,  impuestoAcreditable: true,  cuentaContableVentas: 'Impuestos por pagar', cuentaContableCompras: 'Impuestos a favor' },
    { nombre: 'Propina',   tipo: 'PropinalLegal',  porcentaje: 10, impuestoAcreditable: false, cuentaContableVentas: 'Propinas por pagar', cuentaContableCompras: 'Impuestos por pagar' },
    { nombre: 'CDT',       tipo: 'CDT',            porcentaje: 2,  impuestoAcreditable: false, cuentaContableVentas: 'Impuestos por pagar', cuentaContableCompras: 'Impuestos por pagar' },
  ];

  async listTaxes(tenantId: string) {
    const count = await this.prisma.tax.count({ where: { tenantId } });
    if (count === 0) {
      await this.prisma.tax.createMany({
        data: this.DEFAULT_TAXES.map((t) => ({
          tenantId,
          nombre: t.nombre,
          tipo: t.tipo,
          porcentaje: D(t.porcentaje),
          impuestoAcreditable: t.impuestoAcreditable,
          cuentaContableVentas: t.cuentaContableVentas,
          cuentaContableCompras: t.cuentaContableCompras,
        })),
      });
    }
    const taxes = await this.prisma.tax.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
    return taxes.map((t) => ({ ...t, porcentaje: Number(t.porcentaje) }));
  }

  async createTax(tenantId: string, data: TaxInput) {
    this.validateTaxInput(data);
    const tax = await this.prisma.tax.create({
      data: {
        tenantId,
        nombre: data.nombre.trim(),
        tipo: data.tipo,
        porcentaje: D(data.porcentaje),
        impuestoAcreditable: data.impuestoAcreditable ?? true,
        cuentaContableVentas: data.cuentaContableVentas,
        cuentaContableCompras: data.cuentaContableCompras,
        descripcion: data.descripcion?.trim() || null,
      },
    });
    return { ...tax, porcentaje: Number(tax.porcentaje) };
  }

  async updateTax(tenantId: string, taxId: string, data: TaxInput) {
    this.validateTaxInput(data);
    await this.findTax(tenantId, taxId);
    const tax = await this.prisma.tax.update({
      where: { id: taxId },
      data: {
        nombre: data.nombre.trim(),
        tipo: data.tipo,
        porcentaje: D(data.porcentaje),
        impuestoAcreditable: data.impuestoAcreditable ?? true,
        cuentaContableVentas: data.cuentaContableVentas,
        cuentaContableCompras: data.cuentaContableCompras,
        descripcion: data.descripcion?.trim() || null,
      },
    });
    return { ...tax, porcentaje: Number(tax.porcentaje) };
  }

  async toggleTax(tenantId: string, taxId: string) {
    const tax = await this.findTax(tenantId, taxId);
    const updated = await this.prisma.tax.update({
      where: { id: taxId },
      data: { activo: !tax.activo },
    });
    return { ...updated, porcentaje: Number(updated.porcentaje) };
  }

  async deleteTax(tenantId: string, taxId: string) {
    await this.findTax(tenantId, taxId);
    await this.prisma.tax.delete({ where: { id: taxId } });
    return { ok: true };
  }

  private async findTax(tenantId: string, taxId: string) {
    const tax = await this.prisma.tax.findFirst({ where: { id: taxId, tenantId } });
    if (!tax) throw new NotFoundException('Impuesto no encontrado');
    return tax;
  }

  private validateTaxInput(data: TaxInput) {
    if (!data.nombre?.trim()) throw new BadRequestException('El nombre es requerido');
    if (!VALID_TAX_TYPES.includes(data.tipo)) throw new BadRequestException('Tipo de impuesto inválido');
    if (data.porcentaje < 0 || data.porcentaje > 100) throw new BadRequestException('Porcentaje inválido');
    if (!data.cuentaContableVentas) throw new BadRequestException('Cuenta contable ventas requerida');
    if (!data.cuentaContableCompras) throw new BadRequestException('Cuenta contable compras requerida');
  }

  // ── Retention CRUD ────────────────────────────────────────────────────────

  private readonly DEFAULT_RETENTIONS = [
    { nombre: 'Retención ITBIS 30%',  tipo: 'RetencionITBIS', tipoDgii: null, porcentaje: 30,  cuentaContableVentas: 'Retención de ITBIS a favor', cuentaContableCompras: 'Retención ITBIS por pagar', cuentaContableAsumidas: 'Retenciones asumidas' },
    { nombre: 'Retención ITBIS 75%',  tipo: 'RetencionITBIS', tipoDgii: null, porcentaje: 75,  cuentaContableVentas: 'Retención de ITBIS a favor', cuentaContableCompras: 'Retención ITBIS por pagar', cuentaContableAsumidas: 'Retenciones asumidas' },
    { nombre: 'Retención ITBIS 100%', tipo: 'RetencionITBIS', tipoDgii: null, porcentaje: 100, cuentaContableVentas: 'Retención de ITBIS a favor', cuentaContableCompras: 'Retención ITBIS por pagar', cuentaContableAsumidas: 'Retenciones asumidas' },
    { nombre: 'Alquileres del 10%', tipo: 'RetencionISR', tipoDgii: 'Alquileres', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Alquileres del 15%', tipo: 'RetencionISR', tipoDgii: 'Alquileres', porcentaje: 15, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Honorarios por servicios del 10%', tipo: 'RetencionISR', tipoDgii: 'Honorarios por servicios independiente', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Honorarios por servicios del 15%', tipo: 'RetencionISR', tipoDgii: 'Honorarios por servicios independiente', porcentaje: 15, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Otras rentas Ley 11-92 del 10%', tipo: 'RetencionISR', tipoDgii: 'Otras rentas (Ley 11-92, Art. 309 lit. modificado por Ley 30-26)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Otras rentas Ley 11-92 del 15%', tipo: 'RetencionISR', tipoDgii: 'Otras rentas (Ley 11-92, Art. 309 lit. modificado por Ley 30-26)', porcentaje: 15, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Otras rentas Decreto 139-98 del 2%', tipo: 'RetencionISR', tipoDgii: 'Otras rentas (decreto 139-98, Art. 70 lit. a y b)', porcentaje: 2, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Otras rentas Decreto 139-98 del 3%', tipo: 'RetencionISR', tipoDgii: 'Otras rentas (decreto 139-98, Art. 70 lit. a y b)', porcentaje: 3, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Otras retenciones Norma 07-2007 del 2%', tipo: 'RetencionISR', tipoDgii: 'Otras retenciones (Norma 07-2007 modificado por ley 30-26)', porcentaje: 2, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Otras retenciones Norma 07-2007 del 3%', tipo: 'RetencionISR', tipoDgii: 'Otras retenciones (Norma 07-2007 modificado por ley 30-26)', porcentaje: 3, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Premios Ley 253-12 del 25%', tipo: 'RetencionISR', tipoDgii: 'Premios (Ley 253-12)', porcentaje: 25, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Transferencia de título y propiedades del 2%', tipo: 'RetencionISR', tipoDgii: 'Transferencia de título y propiedades', porcentaje: 2, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Dividendos del 10%', tipo: 'RetencionISR', tipoDgii: 'Dividendos (Ley 253-12)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses jurídicas no residentes Ley 253-12 del 10%', tipo: 'RetencionISR', tipoDgii: 'Intereses a persona jurídicas o entidades no residentes (Ley 253-12)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses jurídicas no residentes Ley 57-2007 del 5%', tipo: 'RetencionISR', tipoDgii: 'Intereses a persona jurídicas o entidades no residentes (Ley 57-2007)', porcentaje: 5, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses físicas no residentes Ley 253-12 del 10%', tipo: 'RetencionISR', tipoDgii: 'Intereses a personas físicas no residente (Ley 253-12)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses físicas no residentes Ley 57-2007 del 5%', tipo: 'RetencionISR', tipoDgii: 'Intereses a personas físicas no residente (Leyes 57-2007 y 253-12)', porcentaje: 5, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Remesas al exterior Ley 253-12 del 27%', tipo: 'RetencionISR', tipoDgii: 'Remesas al exterior (Ley 253-12)', porcentaje: 27, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses no financieras a físicas residentes del 10%', tipo: 'RetencionISR', tipoDgii: 'Intereses pagados por entidades no financieras a personas físicas residentes (Ley 253-12)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Pagos a proveedores del estado del 5%', tipo: 'RetencionISR', tipoDgii: 'Pagos a proveedores del estado (Ley 253-12)', porcentaje: 5, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Juegos telefónicos del 5%', tipo: 'RetencionISR', tipoDgii: 'Juegos telefónicos (Norma 08-2011)', porcentaje: 5, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Ganancia de capital del 1%', tipo: 'RetencionISR', tipoDgii: 'Ganancia de capital (Norma 07-2011)', porcentaje: 1, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Juegos vía internet del 10%', tipo: 'RetencionISR', tipoDgii: 'Juegos vía internet (Ley 139-11, Art. 7)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses financieras a jurídicas residentes del 1%', tipo: 'RetencionISR', tipoDgii: 'Interés pagados por entidades financieras a personas jurídicas, residentes (Norma 13-2011)', porcentaje: 1, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Intereses financieras a físicas residentes del 10%', tipo: 'RetencionISR', tipoDgii: 'Interés pagados por entidades financieras a personas jurídicas, residentes (Ley 253-12)', porcentaje: 10, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Ganadería carne bovina informal Norma 04-25 del 1%', tipo: 'RetencionISR', tipoDgii: 'Adquisición de bienes de personas físicas dedicadas al subsector de ganadería de carne bovina que son proveedores informales (Norma 04-25)', porcentaje: 1, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Regalías a no residentes Ley 30-26 del 15%', tipo: 'RetencionISR', tipoDgii: 'Regalías o derechos pagados a no residente (Art. 305-2 introducido por la Ley 30-26)', porcentaje: 15, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Licencias software y publicidad no residentes del 15%', tipo: 'RetencionISR', tipoDgii: 'Regalías o derechos pagados a no residente (Art. 305-2 introducido por la Ley 30-26)', porcentaje: 15, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
    { nombre: 'Remesas al exterior +1,000M Ley 30-26 del 30%', tipo: 'RetencionISR', tipoDgii: 'Remesas al exterior (Mayores a 1,000 millones - Ley 30-26)', porcentaje: 30, cuentaContableVentas: 'Retención de ISR a favor', cuentaContableCompras: 'Retención ISR por pagar', cuentaContableAsumidas: null },
  ];

  async listRetentions(tenantId: string) {
    const count = await this.prisma.retencion.count({ where: { tenantId } });
    if (count === 0) {
      await this.prisma.retencion.createMany({
        data: this.DEFAULT_RETENTIONS.map((r) => ({
          tenantId,
          nombre: r.nombre,
          tipo: r.tipo,
          tipoDgii: r.tipoDgii ?? null,
          porcentaje: D(r.porcentaje),
          cuentaContableVentas: r.cuentaContableVentas,
          cuentaContableCompras: r.cuentaContableCompras,
          cuentaContableAsumidas: r.cuentaContableAsumidas ?? null,
        })),
      });
    }
    const retentions = await this.prisma.retencion.findMany({
      where: { tenantId },
      orderBy: { createdAt: 'asc' },
    });
    return retentions.map((r) => ({ ...r, porcentaje: Number(r.porcentaje) }));
  }

  async createRetention(tenantId: string, data: RetentionInput) {
    this.validateRetentionInput(data);
    const r = await this.prisma.retencion.create({
      data: {
        tenantId,
        nombre: data.nombre.trim(),
        tipo: data.tipo,
        tipoDgii: data.tipoDgii?.trim() || null,
        porcentaje: D(data.porcentaje),
        cuentaContableVentas: data.cuentaContableVentas?.trim() || null,
        cuentaContableCompras: data.cuentaContableCompras?.trim() || null,
        cuentaContableAsumidas: data.cuentaContableAsumidas?.trim() || null,
        descripcion: data.descripcion?.trim() || null,
      },
    });
    return { ...r, porcentaje: Number(r.porcentaje) };
  }

  async updateRetention(tenantId: string, retentionId: string, data: RetentionInput) {
    this.validateRetentionInput(data);
    await this.findRetention(tenantId, retentionId);
    const r = await this.prisma.retencion.update({
      where: { id: retentionId },
      data: {
        nombre: data.nombre.trim(),
        tipo: data.tipo,
        tipoDgii: data.tipoDgii?.trim() || null,
        porcentaje: D(data.porcentaje),
        cuentaContableVentas: data.cuentaContableVentas?.trim() || null,
        cuentaContableCompras: data.cuentaContableCompras?.trim() || null,
        cuentaContableAsumidas: data.cuentaContableAsumidas?.trim() || null,
        descripcion: data.descripcion?.trim() || null,
      },
    });
    return { ...r, porcentaje: Number(r.porcentaje) };
  }

  async toggleRetention(tenantId: string, retentionId: string) {
    const r = await this.findRetention(tenantId, retentionId);
    const updated = await this.prisma.retencion.update({
      where: { id: retentionId },
      data: { activo: !r.activo },
    });
    return { ...updated, porcentaje: Number(updated.porcentaje) };
  }

  async deleteRetention(tenantId: string, retentionId: string) {
    await this.findRetention(tenantId, retentionId);
    await this.prisma.retencion.delete({ where: { id: retentionId } });
    return { ok: true };
  }

  private async findRetention(tenantId: string, retentionId: string) {
    const r = await this.prisma.retencion.findFirst({ where: { id: retentionId, tenantId } });
    if (!r) throw new NotFoundException('Retención no encontrada');
    return r;
  }

  // ── DGII Account Mappings ─────────────────────────────────────────────────

  async getDgiiMappings(tenantId: string, report: '606' | '607') {
    const types = report === '607'
      ? (['INCOME'] as const)
      : (['EXPENSE', 'ASSET'] as const);

    const accounts = await this.prisma.account.findMany({
      where: { tenantId, isMovement: true, type: { in: [...types] }, active: true },
      include: { dgiiMappings: { where: { tenantId } } },
      orderBy: [{ type: 'asc' }, { code: 'asc' }],
    });

    return accounts.map((a) => ({
      id: a.id,
      code: a.code,
      name: a.name,
      type: a.type,
      mapping: a.dgiiMappings[0] ?? null,
    }));
  }

  async upsertDgiiMapping(tenantId: string, accountId: string, data: { report606Cat?: string | null; report606Type?: string | null; report607Cat?: string | null }) {
    const account = await this.prisma.account.findFirst({ where: { id: accountId, tenantId } });
    if (!account) throw new NotFoundException('Cuenta no encontrada');

    return this.prisma.dgiiAccountMapping.upsert({
      where: { tenantId_accountId: { tenantId, accountId } },
      create: { tenantId, accountId, ...data },
      update: { ...data },
    });
  }

  private validateRetentionInput(data: RetentionInput) {
    if (!data.nombre?.trim()) throw new BadRequestException('El nombre es requerido');
    if (!VALID_RETENTION_TYPES.includes(data.tipo)) throw new BadRequestException('Tipo de retención inválido');
    if (data.tipo === 'RetencionISR' && !data.tipoDgii?.trim()) {
      throw new BadRequestException('El tipo de retención ante la DGII es requerido para Retención de ISR');
    }
    if (data.porcentaje < 0 || data.porcentaje > 100) throw new BadRequestException('Porcentaje inválido');
  }
}
