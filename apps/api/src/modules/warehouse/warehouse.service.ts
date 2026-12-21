import { Injectable, BadRequestException, NotFoundException, ConflictException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class WarehouseService {
  constructor(private prisma: PrismaService) {}

  async list(tenantId: string) {
    return this.prisma.warehouse.findMany({
      where: { tenantId },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
      include: { _count: { select: { stocks: true } } },
    });
  }

  async create(tenantId: string, data: { name: string; description?: string; address?: string; isDefault?: boolean }) {
    const name = data.name?.trim();
    if (!name) throw new BadRequestException('El nombre del almacén es obligatorio');
    const dup = await this.prisma.warehouse.findFirst({ where: { tenantId, name } });
    if (dup) throw new ConflictException('Ya existe un almacén con ese nombre');

    if (data.isDefault) {
      await this.prisma.warehouse.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } });
    }

    return this.prisma.warehouse.create({
      data: {
        tenantId,
        name,
        description: data.description?.trim() || null,
        address: data.address?.trim() || null,
        isDefault: data.isDefault ?? false,
      },
    });
  }

  async update(tenantId: string, id: string, data: { name?: string; description?: string; address?: string; isDefault?: boolean; isActive?: boolean }) {
    const wh = await this.prisma.warehouse.findFirst({ where: { id, tenantId } });
    if (!wh) throw new NotFoundException('Almacén no encontrado');

    if (data.name) {
      const dup = await this.prisma.warehouse.findFirst({ where: { tenantId, name: data.name.trim(), id: { not: id } } });
      if (dup) throw new ConflictException('Ya existe un almacén con ese nombre');
    }

    if (data.isDefault) {
      await this.prisma.warehouse.updateMany({ where: { tenantId, isDefault: true }, data: { isDefault: false } });
    }

    return this.prisma.warehouse.update({
      where: { id },
      data: {
        ...(data.name !== undefined && { name: data.name.trim() }),
        ...(data.description !== undefined && { description: data.description?.trim() || null }),
        ...(data.address !== undefined && { address: data.address?.trim() || null }),
        ...(data.isDefault !== undefined && { isDefault: data.isDefault }),
        ...(data.isActive !== undefined && { isActive: data.isActive }),
      },
    });
  }

  async remove(tenantId: string, id: string) {
    const wh = await this.prisma.warehouse.findFirst({ where: { id, tenantId }, include: { _count: { select: { stocks: true } } } });
    if (!wh) throw new NotFoundException('Almacén no encontrado');
    if (wh.isDefault) throw new BadRequestException('No se puede eliminar el almacén predeterminado');
    await this.prisma.warehouse.delete({ where: { id } });
    return { deleted: true };
  }

  // --- Stock per warehouse ---

  async listStock(tenantId: string, warehouseId: string) {
    const wh = await this.prisma.warehouse.findFirst({ where: { id: warehouseId, tenantId } });
    if (!wh) throw new NotFoundException('Almacén no encontrado');
    return this.prisma.warehouseStock.findMany({
      where: { warehouseId, tenantId },
      include: { product: { select: { id: true, name: true, sku: true, barcode: true, brand: true } } },
      orderBy: { product: { name: 'asc' } },
    });
  }

  async setStock(tenantId: string, warehouseId: string, productId: string, quantity: number) {
    if (quantity < 0) throw new BadRequestException('La cantidad no puede ser negativa');
    const wh = await this.prisma.warehouse.findFirst({ where: { id: warehouseId, tenantId } });
    if (!wh) throw new NotFoundException('Almacén no encontrado');
    return this.prisma.warehouseStock.upsert({
      where: { warehouseId_productId: { warehouseId, productId } },
      create: { tenantId, warehouseId, productId, quantity },
      update: { quantity },
    });
  }

  // --- Transfers ---

  async transfer(tenantId: string, body: { fromWarehouseId: string; toWarehouseId: string; productId: string; quantity: number }) {
    const { fromWarehouseId, toWarehouseId, productId, quantity } = body;
    if (quantity <= 0) throw new BadRequestException('La cantidad debe ser mayor a 0');
    if (fromWarehouseId === toWarehouseId) throw new BadRequestException('El origen y destino deben ser diferentes');

    const [from, to] = await Promise.all([
      this.prisma.warehouse.findFirst({ where: { id: fromWarehouseId, tenantId } }),
      this.prisma.warehouse.findFirst({ where: { id: toWarehouseId, tenantId } }),
    ]);
    if (!from) throw new NotFoundException('Almacén origen no encontrado');
    if (!to) throw new NotFoundException('Almacén destino no encontrado');

    const fromStock = await this.prisma.warehouseStock.findUnique({
      where: { warehouseId_productId: { warehouseId: fromWarehouseId, productId } },
    });
    if (!fromStock || fromStock.quantity < quantity) {
      throw new BadRequestException('Stock insuficiente en el almacén origen');
    }

    await this.prisma.$transaction([
      this.prisma.warehouseStock.update({
        where: { warehouseId_productId: { warehouseId: fromWarehouseId, productId } },
        data: { quantity: { decrement: quantity } },
      }),
      this.prisma.warehouseStock.upsert({
        where: { warehouseId_productId: { warehouseId: toWarehouseId, productId } },
        create: { tenantId, warehouseId: toWarehouseId, productId, quantity },
        update: { quantity: { increment: quantity } },
      }),
    ]);

    return { transferred: quantity, from: from.name, to: to.name };
  }
}
