import {
  Controller, Get, Post, Body, Param, Query,
  UseInterceptors, UploadedFile, BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { EcfReceptionService } from './ecf-reception.service';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

@Controller('ecf/received')
export class EcfReceptionController {
  constructor(private readonly reception: EcfReceptionService) {}

  @RequirePermissions('ecf.view')
  @Get('kpis')
  kpis(@TenantId() tenantId: string) {
    return this.reception.kpis(tenantId);
  }

  @RequirePermissions('ecf.view')
  @Get()
  list(
    @TenantId() tenantId: string,
    @Query('status') status?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('search') search?: string,
    @Query('page') page?: string,
  ) {
    return this.reception.list(tenantId, { status, from, to, search, page: page ? parseInt(page, 10) : 1 });
  }

  @RequirePermissions('ecf.view')
  @Get(':id')
  get(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.reception.get(tenantId, id);
  }

  @RequirePermissions('ecf.manage')
  @Post('sync')
  sync(@TenantId() tenantId: string) {
    return this.reception.syncFromPronesoft(tenantId);
  }

  @RequirePermissions('ecf.manage')
  @Post('upload-xml')
  @UseInterceptors(FileInterceptor('file'))
  async uploadXml(@TenantId() tenantId: string, @UploadedFile() file: Express.Multer.File) {
    if (!file) throw new BadRequestException('Se requiere un archivo .xml');
    return this.reception.processXmlUpload(tenantId, file.buffer.toString('utf8'));
  }

  @RequirePermissions('ecf.manage')
  @Post(':id/commercial-approval')
  commercialApproval(
    @TenantId() tenantId: string,
    @Param('id') id: string,
    @Body() body: { approved: boolean; reason?: string },
  ) {
    return this.reception.commercialApproval(tenantId, id, body.approved, body.reason);
  }

  @RequirePermissions('ecf.manage')
  @Post(':id/convert-to-purchase')
  convertToPurchase(@TenantId() tenantId: string, @Param('id') id: string) {
    return this.reception.convertToPurchase(tenantId, id);
  }
}
