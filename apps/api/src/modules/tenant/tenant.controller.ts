import { Controller, Get, Put, Body } from '@nestjs/common';
import { TenantService } from './tenant.service';
import type { UpdateFiscalConfigInput } from './tenant.service';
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
}
