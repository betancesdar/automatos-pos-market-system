import { Module } from '@nestjs/common';
import { RecurringSalesService } from './recurring-sales.service';
import { RecurringSalesController } from './recurring-sales.controller';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [RecurringSalesController],
  providers: [RecurringSalesService],
})
export class RecurringSalesModule {}
