import { Controller, Get, Post, Patch, Param, Body, Query } from '@nestjs/common';
import type { CreateExpenseDto } from './expenses.service';
import { ExpensesService } from './expenses.service';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import { UserId } from '../../common/user.decorator';

@Controller('expenses')
export class ExpensesController {
  constructor(private readonly svc: ExpensesService) {}

  @RequirePermissions('tenant.manage')
  @Get()
  list(
    @TenantId() tenantId: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('status') status?: string,
  ) {
    return this.svc.list(tenantId, from, to, status);
  }

  @RequirePermissions('tenant.manage')
  @Get('next-number')
  nextNumber(@TenantId() tenantId: string) {
    return this.svc.nextNumber(tenantId).then((n) => ({ number: n }));
  }

  @RequirePermissions('tenant.manage')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.svc.get(tenantId, id);
  }

  @RequirePermissions('tenant.manage')
  @Post()
  create(
    @TenantId() tenantId: string,
    @UserId() userId: string,
    @Body() dto: CreateExpenseDto,
  ) {
    return this.svc.create(tenantId, dto, userId);
  }

  @RequirePermissions('tenant.manage')
  @Patch(':id/void')
  void(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.svc.void(tenantId, id);
  }
}
