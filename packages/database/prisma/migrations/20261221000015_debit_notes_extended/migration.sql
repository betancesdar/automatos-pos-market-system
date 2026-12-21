-- Extend DebitNote: convert Float→Decimal, add new fields
ALTER TABLE "DebitNote"
  ADD COLUMN IF NOT EXISTS "ncfType"       TEXT DEFAULT 'B03',
  ADD COLUMN IF NOT EXISTS "debitNoteType" TEXT,
  ADD COLUMN IF NOT EXISTS "date"          TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "subtotal"      DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "discount"      DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "tax"           DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "pendingAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "notes"         TEXT,
  ADD COLUMN IF NOT EXISTS "currency"      TEXT NOT NULL DEFAULT 'DOP';

-- Convert total Float → Decimal
ALTER TABLE "DebitNote"
  ALTER COLUMN "total" TYPE DECIMAL(14,2) USING "total"::DECIMAL(14,2);

-- Convert DebitNoteItem Float/Int → Decimal, add new fields
ALTER TABLE "DebitNoteItem"
  ALTER COLUMN "quantity"  TYPE DECIMAL(14,4) USING "quantity"::DECIMAL(14,4),
  ALTER COLUMN "unitPrice" TYPE DECIMAL(14,2) USING "unitPrice"::DECIMAL(14,2),
  ALTER COLUMN "total"     TYPE DECIMAL(14,2) USING "total"::DECIMAL(14,2);

ALTER TABLE "DebitNoteItem"
  ADD COLUMN IF NOT EXISTS "reference"   TEXT,
  ADD COLUMN IF NOT EXISTS "discountPct" DECIMAL(5,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "taxRate"     DECIMAL(5,2) NOT NULL DEFAULT 0;

-- New index on status
CREATE INDEX IF NOT EXISTS "DebitNote_tenantId_status_idx" ON "DebitNote"("tenantId", "status");
