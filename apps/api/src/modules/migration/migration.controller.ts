import {
  Controller, Post, Body, UseInterceptors, UploadedFile, BadRequestException, Param,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { MigrationService, FieldMapping, MigrationType } from './migration.service';
import { RequirePermissions } from '../../common/auth.guard';
import { TenantId } from '../../common/tenant.decorator';

interface UploadedFileType { buffer: Buffer; originalname: string; size: number }

@Controller('migration')
export class MigrationController {
  constructor(private readonly svc: MigrationService) {}

  @RequirePermissions('tenant.manage')
  @Post('preview/:type')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  preview(
    @Param('type') type: string,
    @UploadedFile() file?: UploadedFileType,
  ) {
    if (!file?.buffer) throw new BadRequestException('Se requiere un archivo DBF.');
    if (type !== 'products' && type !== 'customers') throw new BadRequestException('Tipo inválido. Usa "products" o "customers".');
    return this.svc.preview(file.buffer, type as MigrationType);
  }

  @RequirePermissions('tenant.manage')
  @Post('import/:type')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async importData(
    @TenantId() tenantId: string,
    @Param('type') type: string,
    @UploadedFile() file?: UploadedFileType,
    @Body('mapping') rawMapping?: string,
  ) {
    if (!file?.buffer) throw new BadRequestException('Se requiere un archivo DBF.');
    if (type !== 'products' && type !== 'customers') throw new BadRequestException('Tipo inválido.');

    let mapping: FieldMapping[];
    try {
      mapping = JSON.parse(rawMapping ?? '[]') as FieldMapping[];
    } catch {
      throw new BadRequestException('El campo "mapping" debe ser JSON válido.');
    }
    if (!mapping.length) throw new BadRequestException('El mapping no puede estar vacío.');

    if (type === 'products') return this.svc.importProducts(tenantId, file.buffer, mapping);
    return this.svc.importCustomers(tenantId, file.buffer, mapping);
  }

  @RequirePermissions('tenant.manage')
  @Post('delta/:type')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 50 * 1024 * 1024 } }))
  async deltaPreview(
    @TenantId() tenantId: string,
    @Param('type') type: string,
    @UploadedFile() file?: UploadedFileType,
    @Body('mapping') rawMapping?: string,
  ) {
    if (!file?.buffer) throw new BadRequestException('Se requiere un archivo DBF.');
    if (type !== 'products' && type !== 'customers') throw new BadRequestException('Tipo inválido.');

    let mapping: FieldMapping[];
    try {
      mapping = JSON.parse(rawMapping ?? '[]') as FieldMapping[];
    } catch {
      throw new BadRequestException('El campo "mapping" debe ser JSON válido.');
    }
    if (!mapping.length) throw new BadRequestException('El mapping no puede estar vacío.');

    if (type === 'products') return this.svc.deltaPreviewProducts(tenantId, file.buffer, mapping);
    return this.svc.deltaPreviewCustomers(tenantId, file.buffer, mapping);
  }
}
