import { Controller, Get, Post, Patch, Query, Param, Body } from '@nestjs/common';
import { PurchaseOrdersService, CreatePODto } from './purchase-orders.service';

@Controller('purchase-orders')
export class PurchaseOrdersController {
  constructor(private svc: PurchaseOrdersService) {}

  @Get('next-number')
  nextNumber(@Query('tenantId') tenantId: string) {
    return this.svc.nextNumber(tenantId);
  }

  @Post('generate')
  generate(
    @Query('tenantId') tenantId: string,
    @Query('supplierId') supplierId: string,
  ) {
    return this.svc.generateSuggestion(tenantId, supplierId);
  }

  @Get()
  list(@Query('tenantId') tenantId: string, @Query('status') status?: string) {
    return this.svc.list(tenantId, status);
  }

  @Get(':id')
  get(@Param('id') id: string, @Query('tenantId') tenantId: string) {
    return this.svc.get(tenantId, id);
  }

  @Post()
  create(@Body() body: CreatePODto & { tenantId: string; createdById?: string }) {
    const { tenantId, createdById, ...dto } = body;
    return this.svc.create(tenantId, dto, createdById);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() body: { tenantId: string; status: string },
  ) {
    return this.svc.updateStatus(body.tenantId, id, body.status);
  }
}
