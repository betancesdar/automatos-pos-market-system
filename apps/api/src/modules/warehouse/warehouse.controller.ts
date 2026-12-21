import { Controller, Get, Post, Put, Delete, Body, Param, UseGuards } from '@nestjs/common';
import { WarehouseService } from './warehouse.service';
import { JwtAuthGuard, RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

class WarehouseDto {
  name: string;
  description?: string;
  address?: string;
  isDefault?: boolean;
  isActive?: boolean;
}

class StockDto {
  quantity: number;
}

class TransferDto {
  fromWarehouseId: string;
  toWarehouseId: string;
  productId: string;
  quantity: number;
}

@Controller('warehouses')
@UseGuards(JwtAuthGuard)
export class WarehouseController {
  constructor(private readonly warehouseService: WarehouseService) {}

  @RequirePermissions('catalog.view')
  @Get()
  list(@TenantId() tenantId: string) {
    return this.warehouseService.list(tenantId);
  }

  @RequirePermissions('catalog.manage')
  @Post()
  create(@TenantId() tenantId: string, @Body() body: WarehouseDto) {
    return this.warehouseService.create(tenantId, body);
  }

  @RequirePermissions('catalog.manage')
  @Put(':id')
  update(@TenantId() tenantId: string, @Param('id') id: string, @Body() body: WarehouseDto) {
    return this.warehouseService.update(tenantId, id, body);
  }

  @RequirePermissions('catalog.manage')
  @Delete(':id')
  remove(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.warehouseService.remove(tenantId, id);
  }

  @RequirePermissions('catalog.view')
  @Get(':id/stock')
  listStock(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.warehouseService.listStock(tenantId, id);
  }

  @RequirePermissions('catalog.manage')
  @Put(':warehouseId/stock/:productId')
  setStock(
    @TenantId() tenantId: string,
    @Param('warehouseId') warehouseId: string,
    @Param('productId') productId: string,
    @Body() body: StockDto,
  ) {
    return this.warehouseService.setStock(tenantId, warehouseId, productId, body.quantity);
  }

  @RequirePermissions('catalog.manage')
  @Post('transfer')
  transfer(@TenantId() tenantId: string, @Body() body: TransferDto) {
    return this.warehouseService.transfer(tenantId, body);
  }
}
