-- Conduces module: delivery notes and service orders

ALTER TABLE "Tenant" ADD COLUMN IF NOT EXISTS "conduceCounter" INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS "Conduce" (
  "id"          TEXT NOT NULL,
  "tenantId"    TEXT NOT NULL,
  "number"      INTEGER NOT NULL,
  "docType"     TEXT NOT NULL DEFAULT 'CONDUCE',
  "customerId"  TEXT,
  "saleId"      TEXT,
  "invoiceRef"  TEXT,
  "date"        TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "dueDate"     TIMESTAMP(3),
  "status"      TEXT NOT NULL DEFAULT 'DRAFT',
  "notes"       TEXT,
  "terms"       TEXT,
  "subtotal"    DECIMAL(14,2) NOT NULL DEFAULT 0,
  "discount"    DECIMAL(14,2) NOT NULL DEFAULT 0,
  "tax"         DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total"       DECIMAL(14,2) NOT NULL DEFAULT 0,
  "currency"    TEXT NOT NULL DEFAULT 'DOP',
  "createdById" TEXT NOT NULL,
  "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "Conduce_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "ConduceItem" (
  "id"          TEXT NOT NULL,
  "conduceId"   TEXT NOT NULL,
  "productId"   TEXT,
  "description" TEXT NOT NULL,
  "sku"         TEXT,
  "unit"        TEXT DEFAULT 'Und.',
  "quantity"    DECIMAL(14,4) NOT NULL DEFAULT 1,
  "unitPrice"   DECIMAL(14,2) NOT NULL DEFAULT 0,
  "discountPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
  "taxRate"     DECIMAL(5,2) NOT NULL DEFAULT 0,
  "total"       DECIMAL(14,2) NOT NULL DEFAULT 0,
  "delivered"   BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "ConduceItem_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "Conduce" ADD CONSTRAINT "Conduce_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Conduce" ADD CONSTRAINT "Conduce_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ConduceItem" ADD CONSTRAINT "ConduceItem_conduceId_fkey"
  FOREIGN KEY ("conduceId") REFERENCES "Conduce"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX IF NOT EXISTS "Conduce_tenantId_createdAt_idx" ON "Conduce"("tenantId", "createdAt");
CREATE INDEX IF NOT EXISTS "Conduce_tenantId_status_idx" ON "Conduce"("tenantId", "status");
