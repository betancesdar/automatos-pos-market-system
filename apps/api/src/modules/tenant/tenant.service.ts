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
const VALID_EXPORT_FORMATS = ['txt', 'xlsx'];
const VALID_DGII_FORMATS = ['606', '607', '608', 'IT1', '623'];
const VALID_TAX_CODES = ['ITBIS_18', 'ITBIS_16', 'EXENTO', 'TASA_0'];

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
}
