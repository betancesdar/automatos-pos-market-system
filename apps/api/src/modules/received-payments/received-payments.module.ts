import { Module } from '@nestjs/common';
import { ReceivedPaymentsService } from './received-payments.service';
import { ReceivedPaymentsController } from './received-payments.controller';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [ReceivedPaymentsController],
  providers: [ReceivedPaymentsService],
})
export class ReceivedPaymentsModule {}
