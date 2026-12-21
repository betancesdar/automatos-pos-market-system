import { Controller, Get, Post, Patch, Body, Param, Query, Request } from '@nestjs/common';
import { PurchaseCreditNotesService } from './purchase-credit-notes.service';
import type { CreatePCNDto } from './purchase-credit-notes.service';

@Controller('purchase-credit-notes')
export class PurchaseCreditNotesController {
  constructor(private service: PurchaseCreditNotesService) {}

  @Get('next-number')
  nextNumber(@Query('tenantId') tenantId: string) {
    return this.service.nextNumber(tenantId).then((next) => ({ next }));
  }

  @Get('pending-invoices')
  pendingInvoices(@Query('tenantId') tenantId: string, @Query('supplierId') supplierId?: string) {
    return this.service.pendingInvoices(tenantId, supplierId);
  }

  @Get()
  list(@Query('tenantId') tenantId: string, @Query('status') status?: string) {
    return this.service.list(tenantId, status);
  }

  @Get(':id')
  get(@Param('id') id: string, @Query('tenantId') tenantId: string) {
    return this.service.get(tenantId, id);
  }

  @Post()
  create(@Body() body: CreatePCNDto & { tenantId: string }, @Request() req: { user?: { id?: string } }) {
    const { tenantId, ...dto } = body;
    return this.service.create(tenantId, dto, req.user?.id);
  }

  @Patch(':id/cancel')
  cancel(@Param('id') id: string, @Body() body: { tenantId: string }) {
    return this.service.cancel(body.tenantId, id);
  }
}
