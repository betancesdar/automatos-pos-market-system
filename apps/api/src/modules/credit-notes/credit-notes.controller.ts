import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { CreditNotesService } from './credit-notes.service';
import type { CreateCreditNoteInput, CreateCreditNoteFullDto } from './credit-notes.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import { UserId } from '../../common/user.decorator';

@Controller('credit-notes')
@UseGuards(JwtAuthGuard)
export class CreditNotesController {
  constructor(private readonly svc: CreditNotesService) {}

  @RequirePermissions('sales.view')
  @Get('kpis')
  kpis(@TenantId() tenantId: string) {
    return this.svc.kpis(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get('pending-invoices')
  pendingInvoices(@TenantId() tenantId: string, @Query('customerId') customerId: string) {
    return this.svc.pendingCustomerInvoices(tenantId, customerId);
  }

  @RequirePermissions('sales.view')
  @Get()
  list(
    @TenantId() tenantId: string,
    @Query('status') status?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
  ) {
    return this.svc.list(tenantId, { status, search, page: page ? parseInt(page) : 1 });
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.svc.get(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Post()
  create(@TenantId() tenantId: string, @UserId() userId: string, @Body() body: Record<string, unknown>) {
    // If body has 'items' and no 'pin' (or pin is undefined) → full accounting create
    if (body.items && !body.pin) {
      return this.svc.createFull(tenantId, userId, body as unknown as CreateCreditNoteFullDto);
    }
    // Legacy POS path
    return this.svc.create(tenantId, userId, body as unknown as CreateCreditNoteInput);
  }

  @RequirePermissions('sales.manage')
  @Patch(':id/cancel')
  cancelNote(@TenantId() tenantId: string, @Param('id') id: string, @Body('pin') pin?: string) {
    if (pin) return this.svc.cancel(tenantId, id, pin);
    return this.svc.cancelNote(tenantId, id);
  }
}
