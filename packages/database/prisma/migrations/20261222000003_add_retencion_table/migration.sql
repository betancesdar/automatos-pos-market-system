CREATE TABLE "Retencion" (
  "id"                     TEXT NOT NULL,
  "tenantId"               TEXT NOT NULL,
  "nombre"                 TEXT NOT NULL,
  "tipo"                   TEXT NOT NULL,
  "tipoDgii"               TEXT,
  "porcentaje"             DECIMAL(5,2) NOT NULL,
  "cuentaContableVentas"   TEXT,
  "cuentaContableCompras"  TEXT,
  "cuentaContableAsumidas" TEXT,
  "descripcion"            TEXT,
  "activo"                 BOOLEAN NOT NULL DEFAULT true,
  "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Retencion_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Retencion_tenantId_idx" ON "Retencion"("tenantId");

ALTER TABLE "Retencion" ADD CONSTRAINT "Retencion_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
