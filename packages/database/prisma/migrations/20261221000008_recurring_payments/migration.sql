-- CreateTable: RecurringPayment
CREATE TABLE "RecurringPayment" (
    "id"              TEXT NOT NULL,
    "tenantId"        TEXT NOT NULL,
    "number"          INTEGER NOT NULL,
    "numberType"      TEXT NOT NULL DEFAULT 'GASTO',
    "bankAccountId"   TEXT,
    "paymentMethod"   TEXT,
    "notes"           TEXT,
    "contactType"     TEXT,
    "contactId"       TEXT,
    "contactName"     TEXT,
    "startDate"       TIMESTAMP(3) NOT NULL,
    "endDate"         TIMESTAMP(3),
    "frequency"       INTEGER NOT NULL,
    "status"          TEXT NOT NULL DEFAULT 'ACTIVE',
    "subtotal"        DECIMAL(14,2) NOT NULL DEFAULT 0,
    "tax"             DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total"           DECIMAL(14,2) NOT NULL DEFAULT 0,
    "createdById"     TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,

    CONSTRAINT "RecurringPayment_pkey" PRIMARY KEY ("id")
);

-- CreateTable: RecurringPaymentLine
CREATE TABLE "RecurringPaymentLine" (
    "id"                  TEXT NOT NULL,
    "recurringPaymentId"  TEXT NOT NULL,
    "accountId"           TEXT NOT NULL,
    "description"         TEXT,
    "price"               DECIMAL(14,2) NOT NULL DEFAULT 0,
    "taxRate"             DECIMAL(14,2) NOT NULL DEFAULT 0,
    "quantity"            DECIMAL(14,4) NOT NULL DEFAULT 1,
    "total"               DECIMAL(14,2) NOT NULL DEFAULT 0,

    CONSTRAINT "RecurringPaymentLine_pkey" PRIMARY KEY ("id")
);

-- Unique & indexes
ALTER TABLE "RecurringPayment" ADD CONSTRAINT "RecurringPayment_tenantId_number_key" UNIQUE ("tenantId", "number");
CREATE INDEX "RecurringPayment_tenantId_status_idx" ON "RecurringPayment"("tenantId", "status");
CREATE INDEX "RecurringPayment_tenantId_startDate_idx" ON "RecurringPayment"("tenantId", "startDate");
CREATE INDEX "RecurringPaymentLine_recurringPaymentId_idx" ON "RecurringPaymentLine"("recurringPaymentId");

-- Foreign keys
ALTER TABLE "RecurringPayment" ADD CONSTRAINT "RecurringPayment_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RecurringPayment" ADD CONSTRAINT "RecurringPayment_bankAccountId_fkey"
    FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "RecurringPaymentLine" ADD CONSTRAINT "RecurringPaymentLine_recurringPaymentId_fkey"
    FOREIGN KEY ("recurringPaymentId") REFERENCES "RecurringPayment"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "RecurringPaymentLine" ADD CONSTRAINT "RecurringPaymentLine_accountId_fkey"
    FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
