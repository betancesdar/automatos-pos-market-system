import { Module } from '@nestjs/common';
import { PurchaseCreditNotesService } from './purchase-credit-notes.service';
import { PurchaseCreditNotesController } from './purchase-credit-notes.controller';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [PurchaseCreditNotesController],
  providers: [PurchaseCreditNotesService],
})
export class PurchaseCreditNotesModule {}
