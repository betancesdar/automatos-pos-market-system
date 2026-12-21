import { Controller, Get, Post, Param, Body, UseGuards } from '@nestjs/common';
import { CreditNotesService } from './credit-notes.service';
import type { CreateCreditNoteInput } from './credit-notes.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import { UserId } from '../../common/user.decorator';

@Controller('credit-notes')
@UseGuards(JwtAuthGuard)
export class CreditNotesController {
  constructor(private readonly creditNotesService: CreditNotesService) {}

  @RequirePermissions('sales.view')
  @Get()
  list(@TenantId() tenantId: string) {
    return this.creditNotesService.list(tenantId);
  }

  @RequirePermissions('sales.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.creditNotesService.get(tenantId, id);
  }

  @RequirePermissions('sales.manage')
  @Post()
  create(@TenantId() tenantId: string, @UserId() userId: string, @Body() body: Record<string, unknown>) {
    return this.creditNotesService.create(tenantId, userId, body as unknown as CreateCreditNoteInput);
  }

  @RequirePermissions('sales.manage')
  @Post(':id/cancel')
  cancel(@TenantId() tenantId: string, @Param('id') id: string, @Body('pin') pin: string) {
    return this.creditNotesService.cancel(tenantId, id, pin);
  }
}
