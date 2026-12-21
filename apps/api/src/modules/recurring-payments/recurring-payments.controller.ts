import { Controller, Get, Post, Patch, Body, Param, Query, Request } from '@nestjs/common';
import { RecurringPaymentsService } from './recurring-payments.service';
import type { CreateRecurringPaymentDto } from './recurring-payments.service';

@Controller('recurring-payments')
export class RecurringPaymentsController {
  constructor(private service: RecurringPaymentsService) {}

  @Get('next-number')
  nextNumber(@Query('tenantId') tenantId: string) {
    return this.service.nextNumber(tenantId).then((next) => ({ next }));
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
  create(@Body() body: CreateRecurringPaymentDto & { tenantId: string }, @Request() req: { user?: { id?: string } }) {
    const { tenantId, ...dto } = body;
    return this.service.create(tenantId, dto, req.user?.id);
  }

  @Patch(':id/status')
  updateStatus(
    @Param('id') id: string,
    @Body() body: { tenantId: string; status: string },
  ) {
    return this.service.updateStatus(body.tenantId, id, body.status);
  }
}
