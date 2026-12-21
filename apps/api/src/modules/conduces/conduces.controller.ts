import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { ConducesService } from './conduces.service';
import type { CreateConduceDto } from './conduces.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import { UserId } from '../../common/user.decorator';

@Controller('conduces')
@UseGuards(JwtAuthGuard)
export class ConducesController {
  constructor(private readonly conducesService: ConducesService) {}

  @RequirePermissions('sales.view')
  @Get('kpis')
  kpis(@TenantId() tenantId: string) {
    return this.conducesService.kpis(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get('next-number')
  nextNumber(@TenantId() tenantId: string) {
    return this.conducesService.nextNumberPreview(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get()
  list(
    @TenantId() tenantId: string,
    @Query('status') status?: string,
    @Query('docType') docType?: string,
    @Query('page') page?: string,
  ) {
    return this.conducesService.list(tenantId, { status, docType, page: page ? parseInt(page, 10) : 1 });
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.conducesService.get(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Post()
  create(@TenantId() tenantId: string, @UserId() userId: string, @Body() body: CreateConduceDto) {
    return this.conducesService.create(tenantId, userId, body);
  }

  @RequirePermissions('sales.manage')
  @Patch(':id/deliver')
  deliver(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.conducesService.markDelivered(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Patch(':id/cancel')
  cancel(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.conducesService.cancel(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Patch(':id/status')
  updateStatus(@TenantId() tenantId: string, @Param('id') id: string, @Body('status') status: string) {
    return this.conducesService.updateStatus(tenantId, id, status);
  }
}
