import { Controller, Post, Headers, Req, Res, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { EcfReceptionService } from './ecf-reception.service';

@Controller('webhooks')
export class EcfWebhookController {
  private readonly logger = new Logger(EcfWebhookController.name);

  constructor(private readonly reception: EcfReceptionService) {}

  @Post('pronesoft')
  async handleWebhook(
    @Req() req: Request,
    @Res() res: Response,
    @Headers('x-webhook-signature') signature: string,
  ) {
    const rawBody: Buffer = (req as unknown as { rawBody?: Buffer }).rawBody ?? Buffer.from('');
    try {
      await this.reception.handleWebhook(rawBody, signature ?? '');
    } catch (err) {
      this.logger.error(`Webhook processing error: ${err instanceof Error ? err.message : err}`);
    }
    res.status(200).json({ ok: true });
  }
}
