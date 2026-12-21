import { Module } from '@nestjs/common';
import { PurchaseOrdersController } from './purchase-orders.controller';
import { PurchaseOrdersService } from './purchase-orders.service';
import { PrismaModule } from '../../prisma/prisma.module';
import { AiAssistantClient } from '../ai-assistant/ai-assistant.client';

@Module({
  imports: [PrismaModule],
  controllers: [PurchaseOrdersController],
  providers: [PurchaseOrdersService, AiAssistantClient],
})
export class PurchaseOrdersModule {}
