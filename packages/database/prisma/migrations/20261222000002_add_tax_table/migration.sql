CREATE TABLE "Tax" (
  "id"                    TEXT NOT NULL,
  "tenantId"              TEXT NOT NULL,
  "nombre"                TEXT NOT NULL,
  "tipo"                  TEXT NOT NULL,
  "porcentaje"            DECIMAL(5,2) NOT NULL,
  "impuestoAcreditable"   BOOLEAN NOT NULL DEFAULT true,
  "cuentaContableVentas"  TEXT NOT NULL,
  "cuentaContableCompras" TEXT NOT NULL,
  "descripcion"           TEXT,
  "activo"                BOOLEAN NOT NULL DEFAULT true,
  "createdAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Tax_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "Tax_tenantId_idx" ON "Tax"("tenantId");

ALTER TABLE "Tax" ADD CONSTRAINT "Tax_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
