CREATE TABLE "ReceivedPayment" (
    "id"              TEXT NOT NULL,
    "tenantId"        TEXT NOT NULL,
    "number"          INTEGER NOT NULL,
    "type"            TEXT NOT NULL DEFAULT 'INVOICE',
    "customerId"      TEXT,
    "customerName"    TEXT,
    "bankAccountId"   TEXT,
    "paymentMethod"   TEXT NOT NULL DEFAULT 'CASH',
    "date"            TIMESTAMP(3) NOT NULL,
    "amount"          DECIMAL(14,2) NOT NULL,
    "notes"           TEXT,
    "description"     TEXT,
    "reconciled"      BOOLEAN NOT NULL DEFAULT false,
    "creditSaleId"    TEXT,
    "creditPaymentId" TEXT,
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"       TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceivedPayment_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReceivedPayment_tenantId_number_key" ON "ReceivedPayment"("tenantId", "number");
CREATE INDEX "ReceivedPayment_tenantId_date_idx" ON "ReceivedPayment"("tenantId", "date");
CREATE INDEX "ReceivedPayment_tenantId_reconciled_idx" ON "ReceivedPayment"("tenantId", "reconciled");

ALTER TABLE "ReceivedPayment" ADD CONSTRAINT "ReceivedPayment_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ReceivedPayment" ADD CONSTRAINT "ReceivedPayment_customerId_fkey"
    FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "ReceivedPayment" ADD CONSTRAINT "ReceivedPayment_bankAccountId_fkey"
    FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;
