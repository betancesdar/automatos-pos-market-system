import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { Prisma } from '@prisma/client';

const DOC_TYPES = ['FACTURA', 'COTIZACION', 'ORDEN_COMPRA', 'NOTA_CREDITO', 'CONDUCE', 'ORDEN_SERVICIO'];

export interface TemplateDto {
  name: string;
  docType: string;
  isDefault?: boolean;
  config: Record<string, unknown>;
}

@Injectable()
export class TemplatesService {
  constructor(private prisma: PrismaService) {}

  list(tenantId: string, docType?: string) {
    return this.prisma.documentTemplate.findMany({
      where: { tenantId, ...(docType ? { docType } : {}) },
      orderBy: [{ docType: 'asc' }, { isDefault: 'desc' }, { createdAt: 'asc' }],
    });
  }

  async create(tenantId: string, dto: TemplateDto) {
    const name = dto.name?.trim();
    if (!name) throw new BadRequestException('El nombre es obligatorio');
    if (!DOC_TYPES.includes(dto.docType)) throw new BadRequestException('Tipo de documento inválido');
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.documentTemplate.updateMany({ where: { tenantId, docType: dto.docType }, data: { isDefault: false } });
      }
      return tx.documentTemplate.create({
        data: { tenantId, name, docType: dto.docType, isDefault: dto.isDefault ?? false, config: (dto.config ?? {}) as Prisma.InputJsonValue },
      });
    });
  }

  async update(tenantId: string, id: string, dto: Partial<TemplateDto>) {
    const existing = await this.prisma.documentTemplate.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Plantilla no encontrada');
    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault) {
        await tx.documentTemplate.updateMany({ where: { tenantId, docType: existing.docType, id: { not: id } }, data: { isDefault: false } });
      }
      return tx.documentTemplate.update({
        where: { id },
        data: {
          ...(dto.name !== undefined ? { name: dto.name.trim() } : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
          ...(dto.config !== undefined ? { config: dto.config as Prisma.InputJsonValue } : {}),
        },
      });
    });
  }

  async setDefault(tenantId: string, id: string) {
    const existing = await this.prisma.documentTemplate.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Plantilla no encontrada');
    await this.prisma.$transaction([
      this.prisma.documentTemplate.updateMany({ where: { tenantId, docType: existing.docType }, data: { isDefault: false } }),
      this.prisma.documentTemplate.update({ where: { id }, data: { isDefault: true } }),
    ]);
    return { ok: true };
  }

  async remove(tenantId: string, id: string) {
    const existing = await this.prisma.documentTemplate.findFirst({ where: { id, tenantId } });
    if (!existing) throw new NotFoundException('Plantilla no encontrada');
    await this.prisma.documentTemplate.delete({ where: { id } });
    return { deleted: true };
  }
}
