CREATE TABLE "RecurringSale" (
    "id"              TEXT NOT NULL,
    "tenantId"        TEXT NOT NULL,
    "number"          INTEGER NOT NULL,
    "customerId"      TEXT,
    "customerName"    TEXT,
    "ncfType"         TEXT NOT NULL DEFAULT 'CONSUMIDOR_FINAL',
    "generateAs"      TEXT NOT NULL DEFAULT 'DRAFT',
    "paymentTermDays" INTEGER,
    "startDate"       TIMESTAMP(3) NOT NULL,
    "endDate"         TIMESTAMP(3),
    "frequency"       INTEGER NOT NULL DEFAULT 1,
    "status"          TEXT NOT NULL DEFAULT 'ACTIVE',
    "notes"           TEXT,
    "terms"           TEXT,
    "observations"    TEXT,
    "subtotal"        DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount"        DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax"             DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total"           DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,
    CONSTRAINT "RecurringSale_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "RecurringSaleLine" (
    "id"               TEXT NOT NULL,
    "recurringSaleId"  TEXT NOT NULL,
    "productId"        TEXT,
    "description"      TEXT NOT NULL,
    "quantity"         DECIMAL(14,4) NOT NULL DEFAULT 1,
    "price"            DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discountPct"      DECIMAL(5,2)  NOT NULL DEFAULT 0,
    "taxRate"          DECIMAL(5,2)  NOT NULL DEFAULT 0,
    "subtotal"         DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "RecurringSaleLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "RecurringSale_tenantId_number_key" ON "RecurringSale"("tenantId", "number");
CREATE INDEX "RecurringSale_tenantId_status_idx" ON "RecurringSale"("tenantId", "status");
CREATE INDEX "RecurringSaleLine_recurringSaleId_idx" ON "RecurringSaleLine"("recurringSaleId");

ALTER TABLE "RecurringSale" ADD CONSTRAINT "RecurringSale_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecurringSale" ADD CONSTRAINT "RecurringSale_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "RecurringSaleLine" ADD CONSTRAINT "RecurringSaleLine_recurringSaleId_fkey"
    FOREIGN KEY ("recurringSaleId") REFERENCES "RecurringSale"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "RecurringSaleLine" ADD CONSTRAINT "RecurringSaleLine_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
