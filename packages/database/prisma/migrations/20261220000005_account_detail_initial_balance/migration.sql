-- Catálogo de cuentas: agregar campos de detalle y saldos iniciales

ALTER TABLE "Account"
  ADD COLUMN IF NOT EXISTS "nature"      TEXT NOT NULL DEFAULT 'DEBIT',
  ADD COLUMN IF NOT EXISTS "isMovement"  BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "description" TEXT,
  ADD COLUMN IF NOT EXISTS "accountUse"  TEXT;

CREATE TABLE IF NOT EXISTS "InitialBalance" (
  "id"        TEXT NOT NULL,
  "tenantId"  TEXT NOT NULL,
  "accountId" TEXT NOT NULL,
  "amount"    DECIMAL(14,2) NOT NULL DEFAULT 0,
  "asOf"      TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "InitialBalance_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "InitialBalance_accountId_key"
  ON "InitialBalance"("accountId");

CREATE INDEX IF NOT EXISTS "InitialBalance_tenantId_idx"
  ON "InitialBalance"("tenantId");

ALTER TABLE "InitialBalance"
  ADD CONSTRAINT "InitialBalance_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
