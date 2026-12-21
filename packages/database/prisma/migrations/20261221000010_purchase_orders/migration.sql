CREATE TABLE "PurchaseOrder" (
    "id"           TEXT NOT NULL,
    "tenantId"     TEXT NOT NULL,
    "number"       INTEGER NOT NULL,
    "supplierId"   TEXT,
    "currency"     TEXT NOT NULL DEFAULT 'DOP',
    "date"         TIMESTAMP(3) NOT NULL,
    "deliveryDate" TIMESTAMP(3),
    "ncfType"      TEXT,
    "terms"        TEXT,
    "notes"        TEXT,
    "comments"     TEXT,
    "status"       TEXT NOT NULL DEFAULT 'DRAFT',
    "subtotal"     DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount"     DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax"          DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total"        DECIMAL(14,2) NOT NULL DEFAULT 0,
    "aiGenerated"  BOOLEAN NOT NULL DEFAULT false,
    "createdById"  TEXT,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PurchaseOrder_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseOrderLine" (
    "id"              TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "productId"       TEXT,
    "description"     TEXT NOT NULL,
    "price"           DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discountPct"     DECIMAL(5,2)  NOT NULL DEFAULT 0,
    "taxRate"         DECIMAL(5,2)  NOT NULL DEFAULT 0,
    "quantity"        DECIMAL(14,4) NOT NULL DEFAULT 1,
    "observations"    TEXT,
    "total"           DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "PurchaseOrderLine_pkey" PRIMARY KEY ("id")
);

ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_number_key" UNIQUE ("tenantId", "number");
CREATE INDEX "PurchaseOrder_tenantId_date_idx"   ON "PurchaseOrder"("tenantId", "date");
CREATE INDEX "PurchaseOrder_tenantId_status_idx" ON "PurchaseOrder"("tenantId", "status");
CREATE INDEX "PurchaseOrderLine_purchaseOrderId_idx" ON "PurchaseOrderLine"("purchaseOrderId");

ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrder" ADD CONSTRAINT "PurchaseOrder_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_purchaseOrderId_fkey"
    FOREIGN KEY ("purchaseOrderId") REFERENCES "PurchaseOrder"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseOrderLine" ADD CONSTRAINT "PurchaseOrderLine_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE SET NULL ON UPDATE CASCADE;
