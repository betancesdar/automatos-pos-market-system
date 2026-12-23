-- CreateTable: TenantFiscalConfig
-- Configuración fiscal por tenant: retenciones, tipos ITBIS, reportes DGII y control NCF.
-- Separada del modelo Tenant para mantener la tabla principal limpia y escalable.

CREATE TABLE "TenantFiscalConfig" (
    "tenantId"             TEXT NOT NULL,
    "enabledTaxCodes"      TEXT[] NOT NULL DEFAULT ARRAY['ITBIS_18','EXENTO']::TEXT[],
    "defaultTaxPercentage" DECIMAL(5,2) NOT NULL DEFAULT 18,
    "applyIsrRetention"    BOOLEAN NOT NULL DEFAULT false,
    "isrRetentionPct"      DECIMAL(5,2) NOT NULL DEFAULT 10,
    "applyItbisRetention"  BOOLEAN NOT NULL DEFAULT false,
    "itbisRetentionPct"    DECIMAL(5,2) NOT NULL DEFAULT 30,
    "enabledDgiiFormats"   TEXT[] NOT NULL DEFAULT ARRAY['606','607','608','IT1','623']::TEXT[],
    "defaultExportFormat"  TEXT NOT NULL DEFAULT 'txt',
    "fiscalCloseAlertDays" INTEGER,
    "ncfWarningThreshold"  INTEGER NOT NULL DEFAULT 50,
    "strictNcfValidation"  BOOLEAN NOT NULL DEFAULT true,
    "fiscalYearStartMonth" INTEGER NOT NULL DEFAULT 1,
    "autoVoidOnReturn"     BOOLEAN NOT NULL DEFAULT false,
    "createdAt"            TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"            TIMESTAMP(3) NOT NULL,

    CONSTRAINT "TenantFiscalConfig_pkey" PRIMARY KEY ("tenantId")
);

-- AddForeignKey
ALTER TABLE "TenantFiscalConfig"
    ADD CONSTRAINT "TenantFiscalConfig_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
