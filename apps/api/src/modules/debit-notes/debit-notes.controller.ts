import { Controller, Get, Post, Patch, Param, Body, Query, UseGuards } from '@nestjs/common';
import { DebitNotesService } from './debit-notes.service';
import type { CreateDebitNoteInput, CreateDebitNoteFullDto } from './debit-notes.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import { UserId } from '../../common/user.decorator';

@Controller('debit-notes')
@UseGuards(JwtAuthGuard)
export class DebitNotesController {
  constructor(private readonly debitNotesService: DebitNotesService) {}

  @RequirePermissions('sales.view')
  @Get('kpis')
  kpis(@TenantId() tenantId: string) {
    return this.debitNotesService.kpis(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get('next-number')
  nextNumber(@TenantId() tenantId: string) {
    return this.debitNotesService.nextNumberPreview(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get('customer-sales')
  customerSales(@TenantId() tenantId: string, @Query('customerId') customerId: string) {
    return this.debitNotesService.customerSales(tenantId, customerId);
  }

  @RequirePermissions('sales.view')
  @Get()
  list(
    @TenantId() tenantId: string,
    @Query('status') status?: string,
    @Query('page') page?: string,
  ) {
    return this.debitNotesService.list(tenantId, {
      status,
      page: page ? parseInt(page, 10) : 1,
    });
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.debitNotesService.get(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Post()
  create(@TenantId() tenantId: string, @UserId() userId: string, @Body() body: Record<string, unknown>) {
    if (body.pin !== undefined) {
      return this.debitNotesService.create(tenantId, userId, body as unknown as CreateDebitNoteInput);
    }
    return this.debitNotesService.createFull(tenantId, userId, body as unknown as CreateDebitNoteFullDto);
  }

  @RequirePermissions('sales.manage')
  @Patch(':id/cancel')
  cancel(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.debitNotesService.cancel(tenantId, id);
  }
}
