import { Module } from '@nestjs/common';
import { ConducesService } from './conduces.service';
import { ConducesController } from './conduces.controller';
import { PrismaModule } from '../../prisma/prisma.module';

@Module({
  imports: [PrismaModule],
  controllers: [ConducesController],
  providers: [ConducesService],
  exports: [ConducesService],
})
export class ConducesModule {}
