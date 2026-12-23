import { Controller, Get, Put, Post, Patch, Delete, Body, Param, Query } from '@nestjs/common';
import { TenantService } from './tenant.service';
import type { UpdateFiscalConfigInput, TaxInput, RetentionInput } from './tenant.service';
import { NcfType } from '@prisma/client';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

class UpdateTenantDto {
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
  ncfSequences?: { type: NcfType; prefix: string; nextValue: number }[];
}

@Controller('tenant')
export class TenantController {
  constructor(private readonly tenantService: TenantService) {}

  // All roles: the POS needs the tenant profile (receipt config, workflowMode).
  @Get()
  getTenant(@TenantId() tenantId: string) {
    return this.tenantService.getTenant(tenantId);
  }

  @RequirePermissions('tenant.manage')
  @Put()
  updateTenant(@TenantId() tenantId: string, @Body() body: UpdateTenantDto) {
    return this.tenantService.updateTenant(tenantId, body);
  }

  // GET /tenant/fiscal-config — readable by any authenticated user (POS needs
  // defaultTaxPercentage and strictNcfValidation at checkout time).
  @Get('fiscal-config')
  getFiscalConfig(@TenantId() tenantId: string) {
    return this.tenantService.getFiscalConfig(tenantId);
  }

  // PUT /tenant/fiscal-config — only admins with tenant.manage
  @RequirePermissions('tenant.manage')
  @Put('fiscal-config')
  updateFiscalConfig(@TenantId() tenantId: string, @Body() body: UpdateFiscalConfigInput) {
    return this.tenantService.updateFiscalConfig(tenantId, body);
  }

  // POST /tenant/print-network — any authenticated user (POS cashier can print)
  @Post('print-network')
  printToNetworkPrinter(@TenantId() tenantId: string, @Body() body: { bytes: number[] }) {
    return this.tenantService.printToNetworkPrinter(tenantId, body.bytes ?? []);
  }

  // ── Tax endpoints ────────────────────────────────────────────────────────

  @Get('taxes')
  listTaxes(@TenantId() tenantId: string) {
    return this.tenantService.listTaxes(tenantId);
  }

  @RequirePermissions('tenant.manage')
  @Post('taxes')
  createTax(@TenantId() tenantId: string, @Body() body: TaxInput) {
    return this.tenantService.createTax(tenantId, body);
  }

  @RequirePermissions('tenant.manage')
  @Put('taxes/:id')
  updateTax(@TenantId() tenantId: string, @Param('id') id: string, @Body() body: TaxInput) {
    return this.tenantService.updateTax(tenantId, id, body);
  }

  @RequirePermissions('tenant.manage')
  @Patch('taxes/:id/toggle')
  toggleTax(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.tenantService.toggleTax(tenantId, id);
  }

  @RequirePermissions('tenant.manage')
  @Delete('taxes/:id')
  deleteTax(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.tenantService.deleteTax(tenantId, id);
  }

  // ── Retention endpoints ──────────────────────────────────────────────────

  @Get('retentions')
  listRetentions(@TenantId() tenantId: string) {
    return this.tenantService.listRetentions(tenantId);
  }

  @RequirePermissions('tenant.manage')
  @Post('retentions')
  createRetention(@TenantId() tenantId: string, @Body() body: RetentionInput) {
    return this.tenantService.createRetention(tenantId, body);
  }

  @RequirePermissions('tenant.manage')
  @Put('retentions/:id')
  updateRetention(@TenantId() tenantId: string, @Param('id') id: string, @Body() body: RetentionInput) {
    return this.tenantService.updateRetention(tenantId, id, body);
  }

  @RequirePermissions('tenant.manage')
  @Patch('retentions/:id/toggle')
  toggleRetention(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.tenantService.toggleRetention(tenantId, id);
  }

  @RequirePermissions('tenant.manage')
  @Delete('retentions/:id')
  deleteRetention(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.tenantService.deleteRetention(tenantId, id);
  }

  // ── DGII account mapping endpoints ──────────────────────────────────────

  @Get('dgii-mappings')
  getDgiiMappings(@TenantId() tenantId: string, @Query('report') report: string) {
    const r = report === '607' ? '607' : '606';
    return this.tenantService.getDgiiMappings(tenantId, r);
  }

  @RequirePermissions('tenant.manage')
  @Put('dgii-mappings/:accountId')
  upsertDgiiMapping(
    @TenantId() tenantId: string,
    @Param('accountId') accountId: string,
    @Body() body: { report606Cat?: string | null; report606Type?: string | null; report607Cat?: string | null },
  ) {
    return this.tenantService.upsertDgiiMapping(tenantId, accountId, body);
  }
}
