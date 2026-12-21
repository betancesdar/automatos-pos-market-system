import { Injectable, BadRequestException, NotFoundException, UnauthorizedException } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

export interface CreditNoteItemInput {
  productId?: string;
  description: string;
  quantity: number;
  unitPrice: number;
}

export interface CreateCreditNoteInput {
  saleId?: string;
  customerId?: string;
  reason: string;
  pin: string;
  items: CreditNoteItemInput[];
}

@Injectable()
export class CreditNotesService {
  constructor(private prisma: PrismaService) {}

  private async verifyPin(tenantId: string, pin: string) {
    const tenant = await this.prisma.tenant.findUnique({ where: { id: tenantId }, select: { managerPin: true } });
    if (!tenant?.managerPin) throw new BadRequestException('El PIN de gerencia no está configurado. Configúralo en Ajustes.');
    if (tenant.managerPin !== pin) throw new UnauthorizedException('PIN incorrecto');
  }

  async list(tenantId: string) {
    return this.prisma.creditNote.findMany({
      where: { tenantId },
      include: { items: true },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
  }

  async get(tenantId: string, id: string) {
    const note = await this.prisma.creditNote.findFirst({ where: { id, tenantId }, include: { items: true } });
    if (!note) throw new NotFoundException('Nota de crédito no encontrada');
    return note;
  }

  async create(tenantId: string, userId: string, input: CreateCreditNoteInput) {
    if (!input.reason?.trim()) throw new BadRequestException('La razón es obligatoria');
    if (!input.items?.length) throw new BadRequestException('Debe incluir al menos un ítem');
    await this.verifyPin(tenantId, input.pin);

    const total = input.items.reduce((s, i) => s + i.quantity * i.unitPrice, 0);

    return this.prisma.$transaction(async (tx) => {
      const result = await tx.$queryRaw<{ n: number }[]>`
        UPDATE "Tenant" SET "creditNoteCounter" = "creditNoteCounter" + 1
        WHERE id = ${tenantId} RETURNING "creditNoteCounter" AS n`;
      const number = result[0].n;

      return tx.creditNote.create({
        data: {
          tenantId,
          number,
          saleId: input.saleId || null,
          customerId: input.customerId || null,
          reason: input.reason.trim(),
          total,
          createdById: userId,
          items: {
            create: input.items.map((i) => ({
              productId: i.productId || null,
              description: i.description,
              quantity: i.quantity,
              unitPrice: i.unitPrice,
              total: i.quantity * i.unitPrice,
            })),
          },
        },
        include: { items: true },
      });
    });
  }

  async cancel(tenantId: string, id: string, pin: string) {
    await this.verifyPin(tenantId, pin);
    const note = await this.get(tenantId, id);
    if (note.status === 'CANCELLED') throw new BadRequestException('La nota ya está cancelada');
    return this.prisma.creditNote.update({ where: { id }, data: { status: 'CANCELLED' }, include: { items: true } });
  }
}
