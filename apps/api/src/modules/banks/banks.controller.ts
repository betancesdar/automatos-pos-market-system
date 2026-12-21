import { Controller, Get, Post, Patch, Body, Param, Query, Req } from '@nestjs/common';
import { BanksService } from './banks.service';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';
import type { TokenPayload } from '../../common/jwt.util';
import type { Request } from 'express';

@RequirePermissions('accounting.view')
@Controller('banks')
export class BanksController {
  constructor(private banks: BanksService) {}

  @Get()
  listAccounts(@TenantId() tenantId: string) {
    return this.banks.listAccounts(tenantId);
  }

  @Get('summary')
  summary(@TenantId() tenantId: string) {
    return this.banks.summary(tenantId);
  }

  @Get('chart')
  chart(@TenantId() tenantId: string, @Query('months') months?: string) {
    return this.banks.chartData(tenantId, months ? parseInt(months) : 6);
  }

  @RequirePermissions('accounting.manage')
  @Post()
  createAccount(
    @TenantId() tenantId: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.banks.createAccount(tenantId, body as Parameters<BanksService['createAccount']>[1]);
  }

  @RequirePermissions('accounting.manage')
  @Patch(':id')
  updateAccount(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() body: Record<string, unknown>,
  ) {
    return this.banks.updateAccount(tenantId, id, body as Parameters<BanksService['updateAccount']>[2]);
  }

  @Get(':id')
  getAccount(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.banks.getAccount(tenantId, id, from, to);
  }

  @RequirePermissions('accounting.manage')
  @Post(':id/transactions')
  createTransaction(
    @TenantId() tenantId: string,
    @Param('id') accountId: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { user: TokenPayload },
  ) {
    return this.banks.createTransaction(tenantId, accountId, {
      ...(body as Parameters<BanksService['createTransaction']>[2]),
      createdById: req.user.sub,
    });
  }

  @RequirePermissions('accounting.manage')
  @Patch('transactions/:txId/reconcile')
  reconcile(
    @TenantId() tenantId: string,
    @Param('txId') txId: string,
    @Body() body: { isReconciled: boolean },
  ) {
    return this.banks.reconcileTransaction(tenantId, txId, body.isReconciled);
  }

  @RequirePermissions('accounting.manage')
  @Post('transfer')
  transfer(
    @TenantId() tenantId: string,
    @Body() body: Record<string, unknown>,
    @Req() req: Request & { user: TokenPayload },
  ) {
    return this.banks.transfer(tenantId, {
      ...(body as Parameters<BanksService['transfer']>[1]),
      createdById: req.user.sub,
    });
  }
}
