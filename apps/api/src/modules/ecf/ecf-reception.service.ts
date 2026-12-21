import {
  Injectable,
  Logger,
  NotFoundException,
  BadRequestException,
  ConflictException,
} from '@nestjs/common';
import { createHmac, timingSafeEqual, createHash } from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { PronesoftClient, PronesoftApiError } from './pronesoft.client';
import { Prisma } from '@prisma/client';

@Injectable()
export class EcfReceptionService {
  private readonly logger = new Logger(EcfReceptionService.name);
  private readonly PLATFORM_ID = 'default';

  constructor(
    private prisma: PrismaService,
    private pronesoft: PronesoftClient,
  ) {}

  private async resolveMatrizCreds() {
    const c = await this.prisma.platformEcfConfig.findUnique({ where: { id: this.PLATFORM_ID } });
    if (!c?.enabled) throw new BadRequestException('e-CF de plataforma no configurado');
    if (!c.prodClientId || !c.prodClientSecretEnc) {
      throw new BadRequestException('Faltan credenciales Pronesoft de la empresa matriz');
    }
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { decryptSecret } = require('./ecf-crypto.util') as typeof import('./ecf-crypto.util');
    return { environment: 'prod', clientId: c.prodClientId, clientSecret: decryptSecret(c.prodClientSecretEnc) };
  }

  private async resolveBusinessId(tenantId: string): Promise<string | null> {
    const link = await this.prisma.tenantEcfConfig.findUnique({ where: { tenantId } });
    return link?.pronesoftBusinessId ?? null;
  }

  // ─── webhook ───────────────────────────────────────────────────────────────

  verifyWebhookSignature(rawBody: Buffer, signature: string, mainSecret: string, receiverRnc?: string): boolean {
    if (!signature?.startsWith('sha256=')) return false;
    const receivedHmac = signature.slice(7);
    const secrets = [mainSecret];
    if (receiverRnc) secrets.push(createHash('sha256').update(mainSecret + receiverRnc).digest('hex'));
    for (const secret of secrets) {
      const expected = createHmac('sha256', secret).update(rawBody).digest('hex');
      try {
        if (timingSafeEqual(Buffer.from(expected, 'hex'), Buffer.from(receivedHmac, 'hex'))) return true;
      } catch { /* length mismatch */ }
    }
    return false;
  }

  async handleWebhook(rawBody: Buffer, signature: string): Promise<{ ok: boolean }> {
    const webhookSecret = process.env.PRONESOFT_WEBHOOK_SECRET;
    if (!webhookSecret) {
      this.logger.warn('PRONESOFT_WEBHOOK_SECRET no configurado — webhook ignorado');
      return { ok: true };
    }

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody.toString('utf8'));
    } catch {
      this.logger.warn('Webhook Pronesoft: body no es JSON válido');
      return { ok: true };
    }

    const data = (payload.data as Record<string, unknown>) ?? {};
    const receiverRnc = (payload.receiverRnc as string) ?? (data.receiverRnc as string) ?? undefined;
    if (!this.verifyWebhookSignature(rawBody, signature, webhookSecret, receiverRnc)) {
      this.logger.warn('Webhook Pronesoft: firma inválida');
      return { ok: true };
    }

    const event = payload.event as string;
    const docId = (payload.id as string) ?? (payload.documentId as string);

    if (docId) {
      const existing = await this.prisma.receivedEcf.findFirst({
        where: { webhookIdempotencyKey: `${event}:${docId}` },
      });
      if (existing) return { ok: true };
    }

    if (event === 'document.received') {
      await this.processDocumentReceived(payload, docId);
    } else if (event === 'commercial.approval') {
      await this.processCommercialApproval(payload, docId);
    }

    return { ok: true };
  }

  private async processDocumentReceived(payload: Record<string, unknown>, pronesoftDocId: string) {
    const data = (payload.data as Record<string, unknown>) ?? payload;
    const receiverRnc = (data.receiverRnc as string) ?? '';
    const tenantLink = await this.prisma.tenantEcfConfig.findFirst({ where: { pronesoftRnc: receiverRnc } });
    if (!tenantLink) {
      this.logger.warn(`Webhook: no se encontró tenant para RNC receptor ${receiverRnc}`);
      return;
    }

    const encf = (data.encf as string) ?? (data.eNCF as string) ?? '';
    const senderRnc = (data.senderRnc as string) ?? (data.rncEmisor as string) ?? '';
    const totalAmount = parseFloat(String(data.totalAmount ?? data.montoTotal ?? 0));
    const totalItbis = parseFloat(String(data.totalItbis ?? data.totalITBIS ?? 0));
    const tipoEcf = (data.tipoEcf as string) ?? (data.tipoECF as string) ?? encf.slice(1, 3) ?? 'E31';

    let detail: Record<string, unknown> = data;
    let xmlContent: string | null = null;
    try {
      const creds = await this.resolveMatrizCreds();
      const businessId = tenantLink.pronesoftBusinessId ?? null;
      const full = await this.pronesoft.getReceivedDocument(creds, businessId, pronesoftDocId);
      detail = full;
      xmlContent = (full.xmlContent as string) ?? (full.xml as string) ?? null;
    } catch (err) {
      this.logger.warn(`No se pudo obtener el detalle del e-CF ${pronesoftDocId}: ${err instanceof Error ? err.message : err}`);
    }

    await this.prisma.receivedEcf.upsert({
      where: { webhookIdempotencyKey: `document.received:${pronesoftDocId}` },
      create: {
        tenantId: tenantLink.tenantId,
        pronesoftDocId,
        webhookIdempotencyKey: `document.received:${pronesoftDocId}`,
        tipoEcf,
        encf,
        senderRnc,
        senderName: (data.senderName as string) ?? (data.razonSocialEmisor as string) ?? null,
        receiverRnc,
        issueDate: data.issueDate ? new Date(data.issueDate as string) : new Date(),
        totalAmount,
        totalItbis,
        codigoSeguridad: (data.codigoSeguridad as string) ?? null,
        currency: (data.currency as string) ?? 'DOP',
        xmlContent,
        dgiiStatus: (data.dgiiStatus as string) ?? null,
        source: 'WEBHOOK',
        detail: detail as Prisma.InputJsonValue,
      },
      update: {
        dgiiStatus: (data.dgiiStatus as string) ?? undefined,
        detail: detail as Prisma.InputJsonValue,
        ...(xmlContent ? { xmlContent } : {}),
      },
    });
    this.logger.log(`e-CF recibido: ${encf} (tenant ${tenantLink.tenantId})`);
  }

  private async processCommercialApproval(payload: Record<string, unknown>, pronesoftDocId: string) {
    const data = (payload.data as Record<string, unknown>) ?? payload;
    const approved = Boolean(data.approved ?? data.status === 'approved');
    const approvalDate = data.approvalDate ? new Date(data.approvalDate as string) : new Date();

    await this.prisma.receivedEcf.updateMany({
      where: { pronesoftDocId },
      data: {
        commercialStatus: approved ? 'APPROVED' : 'REJECTED',
        commercialApprovedAt: approved ? approvalDate : null,
        commercialRejectedAt: approved ? null : approvalDate,
        commercialReason: (data.reason as string) ?? null,
      },
    });
  }

  // ─── manual sync ───────────────────────────────────────────────────────────

  async syncFromPronesoft(tenantId: string): Promise<{ synced: number; skipped: number }> {
    const creds = await this.resolveMatrizCreds();
    const businessId = await this.resolveBusinessId(tenantId);
    const link = await this.prisma.tenantEcfConfig.findUnique({ where: { tenantId } });
    const receiverRnc = link?.pronesoftRnc ?? '';

    const res = await this.pronesoft.listReceivedDocuments(creds, businessId, { limit: 100 });
    const docs = Array.isArray(res) ? res : ((res.data as Record<string, unknown>[]) ?? []);

    let synced = 0, skipped = 0;
    for (const doc of docs) {
      const pronesoftDocId = (doc.id as string) ?? (doc.documentId as string);
      if (!pronesoftDocId) continue;

      const existing = await this.prisma.receivedEcf.findFirst({ where: { pronesoftDocId } });
      if (existing) { skipped++; continue; }

      const encf = (doc.encf as string) ?? '';
      const tipoEcf = (doc.tipoEcf as string) ?? encf.slice(1, 3) ?? 'E31';

      await this.prisma.receivedEcf.create({
        data: {
          tenantId,
          pronesoftDocId,
          tipoEcf,
          encf,
          senderRnc: (doc.senderRnc as string) ?? '',
          senderName: (doc.senderName as string) ?? null,
          receiverRnc,
          issueDate: doc.issueDate ? new Date(doc.issueDate as string) : new Date(),
          totalAmount: parseFloat(String(doc.totalAmount ?? 0)),
          totalItbis: parseFloat(String(doc.totalItbis ?? 0)),
          codigoSeguridad: (doc.codigoSeguridad as string) ?? null,
          source: 'MANUAL_SYNC',
          dgiiStatus: (doc.dgiiStatus as string) ?? null,
          detail: doc as Prisma.InputJsonValue,
        },
      });
      synced++;
    }

    this.logger.log(`Sync manual tenant ${tenantId}: +${synced} nuevos, ${skipped} ya existían`);
    return { synced, skipped };
  }

  // ─── XML upload ─────────────────────────────────────────────────────────────

  async processXmlUpload(tenantId: string, xmlContent: string): Promise<{ id: string }> {
    const get = (xml: string, tag: string): string => {
      const m = xml.match(new RegExp(`<(?:[^:>]+:)?${tag}[^>]*>([^<]+)<`, 'i'));
      return m ? m[1].trim() : '';
    };

    const tipoEcf = get(xmlContent, 'TipoeCF') || get(xmlContent, 'TipoeNCF') || 'E31';
    const encf = get(xmlContent, 'eNCF') || get(xmlContent, 'NCF');
    const senderRnc = get(xmlContent, 'RNCEmisor') || get(xmlContent, 'RNC');
    const senderName = get(xmlContent, 'RazonSocialEmisor') || get(xmlContent, 'NombreEmisor');
    const issueDateStr = get(xmlContent, 'FechaEmision') || get(xmlContent, 'FechaHoraEmision');
    const totalAmount = parseFloat(get(xmlContent, 'MontoTotal') || '0');
    const totalItbis = parseFloat(get(xmlContent, 'TotalITBIS') || get(xmlContent, 'MontoITBIS') || '0');
    const codigoSeguridad = get(xmlContent, 'CodigoSeguridad');

    if (!encf) throw new BadRequestException('El XML no contiene un e-NCF válido');
    if (!senderRnc) throw new BadRequestException('El XML no contiene el RNC emisor');

    const link = await this.prisma.tenantEcfConfig.findUnique({ where: { tenantId } });

    const rec = await this.prisma.receivedEcf.create({
      data: {
        tenantId,
        tipoEcf,
        encf,
        senderRnc,
        senderName: senderName || null,
        receiverRnc: link?.pronesoftRnc ?? null,
        issueDate: issueDateStr ? new Date(issueDateStr) : new Date(),
        totalAmount,
        totalItbis,
        codigoSeguridad: codigoSeguridad || null,
        xmlContent,
        source: 'XML_UPLOAD',
      },
    });

    return { id: rec.id };
  }

  // ─── queries ───────────────────────────────────────────────────────────────

  async list(
    tenantId: string,
    filters: { status?: string; from?: string; to?: string; search?: string; page?: number } = {},
  ) {
    const where: Prisma.ReceivedEcfWhereInput = { tenantId };
    if (filters.status && filters.status !== 'ALL') where.commercialStatus = filters.status;
    if (filters.from || filters.to) {
      where.issueDate = {};
      if (filters.from) (where.issueDate as Prisma.DateTimeFilter).gte = new Date(filters.from);
      if (filters.to) (where.issueDate as Prisma.DateTimeFilter).lte = new Date(filters.to);
    }
    if (filters.search) {
      where.OR = [
        { encf: { contains: filters.search, mode: 'insensitive' } },
        { senderRnc: { contains: filters.search } },
        { senderName: { contains: filters.search, mode: 'insensitive' } },
      ];
    }

    const page = filters.page ?? 1;
    const skip = (page - 1) * 50;

    const [data, total] = await Promise.all([
      this.prisma.receivedEcf.findMany({
        where,
        orderBy: { issueDate: 'desc' },
        take: 50,
        skip,
        select: {
          id: true, tipoEcf: true, encf: true, senderRnc: true, senderName: true,
          issueDate: true, receivedAt: true, totalAmount: true, totalItbis: true,
          dgiiStatus: true, commercialStatus: true, source: true, convertedAt: true,
          purchaseInvoiceId: true,
        },
      }),
      this.prisma.receivedEcf.count({ where }),
    ]);

    return { data, total, page };
  }

  async get(tenantId: string, id: string) {
    const rec = await this.prisma.receivedEcf.findFirst({ where: { id, tenantId } });
    if (!rec) throw new NotFoundException('Comprobante no encontrado');
    return rec;
  }

  async kpis(tenantId: string) {
    const now = new Date();
    const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);

    const [pending, approvedThisMonth, rejectedThisMonth, itbisSum] = await Promise.all([
      this.prisma.receivedEcf.count({ where: { tenantId, commercialStatus: 'PENDING' } }),
      this.prisma.receivedEcf.count({
        where: { tenantId, commercialStatus: 'APPROVED', commercialApprovedAt: { gte: monthStart } },
      }),
      this.prisma.receivedEcf.count({
        where: { tenantId, commercialStatus: 'REJECTED', commercialRejectedAt: { gte: monthStart } },
      }),
      this.prisma.receivedEcf.aggregate({
        where: { tenantId, commercialStatus: 'APPROVED', issueDate: { gte: monthStart } },
        _sum: { totalItbis: true },
      }),
    ]);

    return {
      pending,
      approvedThisMonth,
      rejectedThisMonth,
      itbisAcreditable: Number(itbisSum._sum.totalItbis ?? 0),
    };
  }

  // ─── commercial approval ───────────────────────────────────────────────────

  async commercialApproval(tenantId: string, id: string, approved: boolean, reason?: string) {
    const rec = await this.prisma.receivedEcf.findFirst({ where: { id, tenantId } });
    if (!rec) throw new NotFoundException('Comprobante no encontrado');
    if (rec.commercialStatus !== 'PENDING') {
      throw new BadRequestException(`Ya tiene estado comercial: ${rec.commercialStatus}`);
    }
    if (!approved && !reason) throw new BadRequestException('El motivo es obligatorio al rechazar');

    if (rec.pronesoftDocId) {
      try {
        const creds = await this.resolveMatrizCreds();
        const businessId = await this.resolveBusinessId(tenantId);
        await this.pronesoft.sendCommercialApproval(creds, businessId, rec.pronesoftDocId, { approved, reason });
      } catch (err) {
        if (err instanceof PronesoftApiError && err.status !== 404) throw err;
        this.logger.warn(`Pronesoft commercial approval falló (non-fatal): ${err instanceof Error ? err.message : err}`);
      }
    }

    const now = new Date();
    return this.prisma.receivedEcf.update({
      where: { id },
      data: {
        commercialStatus: approved ? 'APPROVED' : 'REJECTED',
        commercialApprovedAt: approved ? now : null,
        commercialRejectedAt: approved ? null : now,
        commercialReason: reason ?? null,
      },
    });
  }

  // ─── convert to purchase invoice (Formato 606) ─────────────────────────────

  async convertToPurchase(tenantId: string, id: string) {
    const rec = await this.prisma.receivedEcf.findFirst({ where: { id, tenantId } });
    if (!rec) throw new NotFoundException('Comprobante no encontrado');
    if (rec.convertedAt) throw new ConflictException('Este comprobante ya fue registrado como compra');

    const ncfTypeMap: Record<string, string> = {
      E31: 'B01', E32: 'B02', E33: 'B14', E34: 'B15', E41: 'B11', E43: 'B17',
    };
    const ncfType = ncfTypeMap[rec.tipoEcf] ?? 'B01';

    let supplier = await this.prisma.supplier.findFirst({
      where: { tenantId, rnc: rec.senderRnc },
    });
    if (!supplier) {
      supplier = await this.prisma.supplier.create({
        data: { tenantId, name: rec.senderName ?? rec.senderRnc, rnc: rec.senderRnc },
      });
    }

    // Generate a sequential invoice number string
    const last = await this.prisma.supplierInvoice.findFirst({
      where: { tenantId },
      orderBy: { createdAt: 'desc' },
      select: { invoiceNumber: true },
    });
    const lastNum = last?.invoiceNumber ? parseInt(last.invoiceNumber.replace(/\D/g, ''), 10) || 0 : 0;
    const invoiceNumber = String(lastNum + 1).padStart(6, '0');

    const totalAmount = Number(rec.totalAmount);
    const totalItbis = Number(rec.totalItbis);
    const subtotal = totalAmount - totalItbis;

    // ncfType is advisory — stored in notes since SupplierInvoice uses ncf field for the number
    const invoice = await this.prisma.$transaction(async (tx) => {
      const inv = await tx.supplierInvoice.create({
        data: {
          tenantId,
          supplierId: supplier!.id,
          invoiceNumber,
          ncf: rec.encf,
          date: rec.issueDate,
          subtotal,
          itbis: totalItbis,
          total: totalAmount,
          balance: totalAmount,
          notes: `Importado desde e-CF ${rec.encf} (${ncfType})`,
          createdById: 'system',
          items: {
            create: [{
              rawName: `e-CF ${rec.tipoEcf} - ${rec.encf}`,
              quantity: 1,
              unitCost: subtotal,
              total: subtotal,
            }],
          },
        },
      });

      await tx.supplier.update({
        where: { id: supplier!.id },
        data: { balance: { increment: totalAmount } },
      });

      await tx.receivedEcf.update({
        where: { id },
        data: { purchaseInvoiceId: inv.id, convertedAt: new Date() },
      });

      return inv;
    });

    return { invoiceId: invoice.id, invoiceNumber: invoice.invoiceNumber };
  }
}
