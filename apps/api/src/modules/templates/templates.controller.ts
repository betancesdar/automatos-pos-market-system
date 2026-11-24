import { Controller, Get, Post, Patch, Delete, Body, Param, Query, UseGuards } from '@nestjs/common';
import { TemplatesService, type TemplateDto } from './templates.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

@Controller('templates')
@UseGuards(JwtAuthGuard)
export class TemplatesController {
  constructor(private readonly templates: TemplatesService) {}

  @RequirePermissions('catalog.view')
  @Get()
  list(@TenantId() tenantId: string, @Query('docType') docType?: string) {
    return this.templates.list(tenantId, docType);
  }

  @RequirePermissions('tenant.manage')
  @Post()
  create(@TenantId() tenantId: string, @Body() body: TemplateDto) {
    return this.templates.create(tenantId, body);
  }

  @RequirePermissions('tenant.manage')
  @Patch(':id')
  update(@TenantId() tenantId: string, @Param('id') id: string, @Body() body: Partial<TemplateDto>) {
    return this.templates.update(tenantId, id, body);
  }

  @RequirePermissions('tenant.manage')
  @Post(':id/default')
  setDefault(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.templates.setDefault(tenantId, id);
  }

  @RequirePermissions('tenant.manage')
  @Delete(':id')
  remove(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.templates.remove(tenantId, id);
  }
}
