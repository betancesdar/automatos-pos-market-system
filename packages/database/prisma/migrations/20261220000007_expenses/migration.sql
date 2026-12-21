-- Add EXPENSE to JournalSourceType enum
ALTER TYPE "JournalSourceType" ADD VALUE IF NOT EXISTS 'EXPENSE';

-- Expense (pago/egreso con líneas de cuentas contables)
CREATE TABLE "Expense" (
  "id"            TEXT NOT NULL,
  "tenantId"      TEXT NOT NULL,
  "number"        INTEGER NOT NULL,
  "type"          TEXT NOT NULL DEFAULT 'GASTO',
  "supplierId"    TEXT,
  "bankAccountId" TEXT,
  "date"          TIMESTAMP(3) NOT NULL,
  "paymentMethod" TEXT,
  "currency"      TEXT NOT NULL DEFAULT 'DOP',
  "notes"         TEXT,
  "comments"      TEXT,
  "status"        TEXT NOT NULL DEFAULT 'POSTED',
  "subtotal"      DECIMAL(14,2) NOT NULL DEFAULT 0,
  "tax"           DECIMAL(14,2) NOT NULL DEFAULT 0,
  "total"         DECIMAL(14,2) NOT NULL DEFAULT 0,
  "createdById"   TEXT,
  "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "Expense_pkey" PRIMARY KEY ("id")
);

-- ExpenseLine (cada cuenta contable del egreso)
CREATE TABLE "ExpenseLine" (
  "id"          TEXT NOT NULL,
  "expenseId"   TEXT NOT NULL,
  "accountId"   TEXT NOT NULL,
  "description" TEXT,
  "amount"      DECIMAL(14,2) NOT NULL DEFAULT 0,
  "taxRate"     DECIMAL(5,2)  NOT NULL DEFAULT 0,
  "quantity"    DECIMAL(10,2) NOT NULL DEFAULT 1,
  "total"       DECIMAL(14,2) NOT NULL DEFAULT 0,
  "createdAt"   TIMESTAMP(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "ExpenseLine_pkey" PRIMARY KEY ("id")
);

-- FK constraints
ALTER TABLE "Expense" ADD CONSTRAINT "Expense_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_supplierId_fkey"
  FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "Expense" ADD CONSTRAINT "Expense_bankAccountId_fkey"
  FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "ExpenseLine" ADD CONSTRAINT "ExpenseLine_expenseId_fkey"
  FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "ExpenseLine" ADD CONSTRAINT "ExpenseLine_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Unique & indexes
CREATE UNIQUE INDEX "Expense_tenantId_number_key" ON "Expense"("tenantId", "number");
CREATE INDEX "Expense_tenantId_date_idx"   ON "Expense"("tenantId", "date");
CREATE INDEX "Expense_tenantId_status_idx" ON "Expense"("tenantId", "status");
CREATE INDEX "ExpenseLine_expenseId_idx"   ON "ExpenseLine"("expenseId");
CREATE INDEX "ExpenseLine_accountId_idx"   ON "ExpenseLine"("accountId");
