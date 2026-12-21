-- PurchaseCreditNote
CREATE TABLE "PurchaseCreditNote" (
    "id"          TEXT NOT NULL,
    "tenantId"    TEXT NOT NULL,
    "number"      INTEGER NOT NULL,
    "supplierId"  TEXT,
    "date"        TIMESTAMP(3) NOT NULL,
    "notes"       TEXT,
    "status"      TEXT NOT NULL DEFAULT 'ISSUED',
    "subtotal"    DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discount"    DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax"         DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total"       DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdById" TEXT,
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"   TIMESTAMP(3) NOT NULL,
    CONSTRAINT "PurchaseCreditNote_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseCreditNoteLine" (
    "id"                   TEXT NOT NULL,
    "purchaseCreditNoteId" TEXT NOT NULL,
    "description"          TEXT NOT NULL,
    "price"                DECIMAL(14,2) NOT NULL DEFAULT 0,
    "discountPct"          DECIMAL(5,2)  NOT NULL DEFAULT 0,
    "taxRate"              DECIMAL(5,2)  NOT NULL DEFAULT 0,
    "quantity"             DECIMAL(14,4) NOT NULL DEFAULT 1,
    "observations"         TEXT,
    "total"                DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "PurchaseCreditNoteLine_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseCreditNoteRefund" (
    "id"                   TEXT NOT NULL,
    "purchaseCreditNoteId" TEXT NOT NULL,
    "date"                 TIMESTAMP(3) NOT NULL,
    "bankAccountId"        TEXT,
    "amount"               DECIMAL(14,2) NOT NULL DEFAULT 0,
    "observations"         TEXT,
    CONSTRAINT "PurchaseCreditNoteRefund_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "PurchaseCreditNoteApplication" (
    "id"                   TEXT NOT NULL,
    "purchaseCreditNoteId" TEXT NOT NULL,
    "supplierInvoiceId"    TEXT NOT NULL,
    "amount"               DECIMAL(14,2) NOT NULL DEFAULT 0,
    CONSTRAINT "PurchaseCreditNoteApplication_pkey" PRIMARY KEY ("id")
);

-- Unique & indexes
ALTER TABLE "PurchaseCreditNote" ADD CONSTRAINT "PurchaseCreditNote_tenantId_number_key" UNIQUE ("tenantId", "number");
CREATE INDEX "PurchaseCreditNote_tenantId_date_idx"   ON "PurchaseCreditNote"("tenantId", "date");
CREATE INDEX "PurchaseCreditNote_tenantId_status_idx" ON "PurchaseCreditNote"("tenantId", "status");
CREATE INDEX "PurchaseCreditNoteLine_pcnId_idx"        ON "PurchaseCreditNoteLine"("purchaseCreditNoteId");
CREATE INDEX "PurchaseCreditNoteRefund_pcnId_idx"      ON "PurchaseCreditNoteRefund"("purchaseCreditNoteId");
CREATE INDEX "PurchaseCreditNoteApplication_pcnId_idx" ON "PurchaseCreditNoteApplication"("purchaseCreditNoteId");

-- FKs
ALTER TABLE "PurchaseCreditNote" ADD CONSTRAINT "PurchaseCreditNote_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseCreditNote" ADD CONSTRAINT "PurchaseCreditNote_supplierId_fkey"
    FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PurchaseCreditNoteLine" ADD CONSTRAINT "PurchaseCreditNoteLine_pcnId_fkey"
    FOREIGN KEY ("purchaseCreditNoteId") REFERENCES "PurchaseCreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "PurchaseCreditNoteRefund" ADD CONSTRAINT "PurchaseCreditNoteRefund_pcnId_fkey"
    FOREIGN KEY ("purchaseCreditNoteId") REFERENCES "PurchaseCreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseCreditNoteRefund" ADD CONSTRAINT "PurchaseCreditNoteRefund_bankAccountId_fkey"
    FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "PurchaseCreditNoteApplication" ADD CONSTRAINT "PurchaseCreditNoteApplication_pcnId_fkey"
    FOREIGN KEY ("purchaseCreditNoteId") REFERENCES "PurchaseCreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "PurchaseCreditNoteApplication" ADD CONSTRAINT "PurchaseCreditNoteApplication_invoiceId_fkey"
    FOREIGN KEY ("supplierInvoiceId") REFERENCES "SupplierInvoice"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
