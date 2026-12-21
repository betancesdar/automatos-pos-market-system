import { Controller, Get, Post, Delete, Body, Param, Query } from '@nestjs/common';
import { ReceivedPaymentsService } from './received-payments.service';
import type { ReceivedPaymentLineDto } from './received-payments.service';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

@Controller('received-payments')
export class ReceivedPaymentsController {
  constructor(private readonly svc: ReceivedPaymentsService) {}

  @RequirePermissions('sales.view')
  @Get('next-number')
  nextNumber(@TenantId() tenantId: string) {
    return this.svc.nextNumber(tenantId).then((n) => ({ number: n }));
  }

  @RequirePermissions('sales.view')
  @Get('pending-invoices')
  pendingInvoices(@TenantId() tenantId: string, @Query('customerId') customerId: string) {
    return this.svc.pendingInvoices(tenantId, customerId);
  }

  @RequirePermissions('sales.view')
  @Get('income')
  listIncome(
    @TenantId() tenantId: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
  ) {
    return this.svc.listIncome(tenantId, { search, page: page ? parseInt(page) : 1 });
  }

  @RequirePermissions('sales.view')
  @Get()
  list(
    @TenantId() tenantId: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
  ) {
    return this.svc.list(tenantId, { search, page: page ? parseInt(page) : 1 });
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.svc.get(tenantId, id);
  }

  @RequirePermissions('sales.create')
  @Post()
  create(@TenantId() tenantId: string, @Body() body: ReceivedPaymentLineDto) {
    return this.svc.create(tenantId, body);
  }

  @RequirePermissions('sales.create')
  @Delete(':id')
  remove(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.svc.remove(tenantId, id);
  }
}
