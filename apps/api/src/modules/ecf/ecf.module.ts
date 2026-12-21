import { Module } from '@nestjs/common';
import { MulterModule } from '@nestjs/platform-express';
import { EcfController } from './ecf.controller';
import { EcfService } from './ecf.service';
import { PronesoftClient } from './pronesoft.client';
import { EcfReceptionService } from './ecf-reception.service';
import { EcfReceptionController } from './ecf-reception.controller';
import { EcfWebhookController } from './ecf-webhook.controller';

@Module({
  imports: [MulterModule.register({ storage: undefined })],
  controllers: [EcfController, EcfReceptionController, EcfWebhookController],
  providers: [EcfService, PronesoftClient, EcfReceptionService],
  exports: [EcfService],
})
export class EcfModule {}
