import { Controller, Get, Post, Param, Body, UseGuards } from '@nestjs/common';
import { DebitNotesService } from './debit-notes.service';
import type { CreateDebitNoteInput } from './debit-notes.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import { UserId } from '../../common/user.decorator';

@Controller('debit-notes')
@UseGuards(JwtAuthGuard)
export class DebitNotesController {
  constructor(private readonly debitNotesService: DebitNotesService) {}

  @RequirePermissions('sales.view')
  @Get()
  list(@TenantId() tenantId: string) {
    return this.debitNotesService.list(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.debitNotesService.get(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Post()
  create(@TenantId() tenantId: string, @UserId() userId: string, @Body() body: Record<string, unknown>) {
    return this.debitNotesService.create(tenantId, userId, body as unknown as CreateDebitNoteInput);
  }

  @RequirePermissions('sales.manage')
  @Post(':id/cancel')
  cancel(@TenantId() tenantId: string, @Param('id') id: string, @Body('pin') pin: string) {
    return this.debitNotesService.cancel(tenantId, id, pin);
  }
}
