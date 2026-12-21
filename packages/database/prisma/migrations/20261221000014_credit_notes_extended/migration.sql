-- Extend CreditNote columns
ALTER TABLE "CreditNote" ALTER COLUMN "total" TYPE DECIMAL(14,2) USING "total"::DECIMAL(14,2);
ALTER TABLE "CreditNote" ALTER COLUMN "reason" SET DEFAULT '';
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "ncfType"        TEXT DEFAULT 'B04';
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "creditNoteType" TEXT;
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "date"           TIMESTAMP(3);
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "discount"       DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "tax"            DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "subtotal"       DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "pendingAmount"  DECIMAL(14,2) NOT NULL DEFAULT 0;
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "notes"          TEXT;
ALTER TABLE "CreditNote" ADD COLUMN IF NOT EXISTS "currency"       TEXT NOT NULL DEFAULT 'DOP';

CREATE INDEX IF NOT EXISTS "CreditNote_tenantId_status_idx" ON "CreditNote"("tenantId", "status");

-- Extend CreditNoteItem columns
ALTER TABLE "CreditNoteItem" ALTER COLUMN "total"     TYPE DECIMAL(14,2) USING "total"::DECIMAL(14,2);
ALTER TABLE "CreditNoteItem" ALTER COLUMN "unitPrice" TYPE DECIMAL(14,2) USING "unitPrice"::DECIMAL(14,2);
ALTER TABLE "CreditNoteItem" ALTER COLUMN "quantity"  TYPE DECIMAL(14,4) USING "quantity"::DECIMAL(14,4);
ALTER TABLE "CreditNoteItem" ADD COLUMN IF NOT EXISTS "reference"   TEXT;
ALTER TABLE "CreditNoteItem" ADD COLUMN IF NOT EXISTS "discountPct" DECIMAL(5,2) NOT NULL DEFAULT 0;
ALTER TABLE "CreditNoteItem" ADD COLUMN IF NOT EXISTS "taxRate"     DECIMAL(5,2) NOT NULL DEFAULT 0;

-- CreditNoteRefund
CREATE TABLE IF NOT EXISTS "CreditNoteRefund" (
    "id"            TEXT NOT NULL,
    "creditNoteId"  TEXT NOT NULL,
    "bankAccountId" TEXT,
    "date"          TIMESTAMP(3) NOT NULL,
    "amount"        DECIMAL(14,2) NOT NULL,
    "observations"  TEXT,
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditNoteRefund_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CreditNoteRefund_creditNoteId_idx" ON "CreditNoteRefund"("creditNoteId");
ALTER TABLE "CreditNoteRefund" ADD CONSTRAINT "CreditNoteRefund_creditNoteId_fkey"
    FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "CreditNoteRefund" ADD CONSTRAINT "CreditNoteRefund_bankAccountId_fkey"
    FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- CreditNoteApplication
CREATE TABLE IF NOT EXISTS "CreditNoteApplication" (
    "id"           TEXT NOT NULL,
    "creditNoteId" TEXT NOT NULL,
    "creditSaleId" TEXT,
    "saleRef"      TEXT,
    "date"         TIMESTAMP(3) NOT NULL,
    "amount"       DECIMAL(14,2) NOT NULL,
    "observations" TEXT,
    "createdAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditNoteApplication_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "CreditNoteApplication_creditNoteId_idx" ON "CreditNoteApplication"("creditNoteId");
ALTER TABLE "CreditNoteApplication" ADD CONSTRAINT "CreditNoteApplication_creditNoteId_fkey"
    FOREIGN KEY ("creditNoteId") REFERENCES "CreditNote"("id") ON DELETE CASCADE ON UPDATE CASCADE;
