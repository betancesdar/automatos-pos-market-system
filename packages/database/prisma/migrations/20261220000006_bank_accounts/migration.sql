-- Módulo de Bancos y Cajas: cuentas bancarias, efectivo, tarjetas y sus movimientos

CREATE TABLE IF NOT EXISTS "BankAccount" (
  "id"                 TEXT NOT NULL,
  "tenantId"           TEXT NOT NULL,
  "name"               TEXT NOT NULL,
  "type"               TEXT NOT NULL,
  "accountNumber"      TEXT,
  "description"        TEXT,
  "initialBalance"     DECIMAL(14,2) NOT NULL DEFAULT 0,
  "initialBalanceDate" TIMESTAMP(3),
  "isActive"           BOOLEAN NOT NULL DEFAULT true,
  "createdAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"          TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankAccount_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BankAccount_tenantId_idx" ON "BankAccount"("tenantId");

ALTER TABLE "BankAccount"
  ADD CONSTRAINT "BankAccount_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "BankTransaction" (
  "id"             TEXT NOT NULL,
  "tenantId"       TEXT NOT NULL,
  "bankAccountId"  TEXT NOT NULL,
  "type"           TEXT NOT NULL,
  "amount"         DECIMAL(14,2) NOT NULL,
  "date"           TIMESTAMP(3) NOT NULL,
  "description"    TEXT,
  "reference"      TEXT,
  "counterparty"   TEXT,
  "counterpartyId" TEXT,
  "isReconciled"   BOOLEAN NOT NULL DEFAULT false,
  "sourceType"     TEXT,
  "sourceId"       TEXT,
  "transferPairId" TEXT,
  "createdById"    TEXT,
  "createdAt"      TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "BankTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "BankTransaction_tenantId_bankAccountId_idx"
  ON "BankTransaction"("tenantId", "bankAccountId");
CREATE INDEX IF NOT EXISTS "BankTransaction_tenantId_date_idx"
  ON "BankTransaction"("tenantId", "date");

ALTER TABLE "BankTransaction"
  ADD CONSTRAINT "BankTransaction_bankAccountId_fkey"
  FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
