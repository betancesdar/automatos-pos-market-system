import { Controller, Get, Post, Patch, Body, Param, Query } from '@nestjs/common';
import { RecurringSalesService } from './recurring-sales.service';
import type { CreateRecurringSaleDto } from './recurring-sales.service';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

@Controller('recurring-sales')
export class RecurringSalesController {
  constructor(private readonly svc: RecurringSalesService) {}

  @RequirePermissions('sales.view')
  @Get('next-number')
  nextNumber(@TenantId() tenantId: string) {
    return this.svc.nextNumber(tenantId).then((n) => ({ number: n }));
  }

  @RequirePermissions('sales.view')
  @Get()
  list(@TenantId() tenantId: string, @Query('status') status?: string) {
    return this.svc.list(tenantId, status);
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.svc.get(tenantId, id);
  }

  @RequirePermissions('sales.create')
  @Post()
  create(@TenantId() tenantId: string, @Body() body: CreateRecurringSaleDto) {
    return this.svc.create(tenantId, body);
  }

  @RequirePermissions('sales.create')
  @Patch(':id/status')
  updateStatus(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() body: { status: string },
  ) {
    return this.svc.updateStatus(tenantId, id, body.status);
  }
}
