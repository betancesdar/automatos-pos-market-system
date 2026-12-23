CREATE TABLE "DgiiAccountMapping" (
  "id"            TEXT NOT NULL,
  "tenantId"      TEXT NOT NULL,
  "accountId"     TEXT NOT NULL,
  "report606Cat"  TEXT,
  "report606Type" TEXT,
  "report607Cat"  TEXT,
  CONSTRAINT "DgiiAccountMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "DgiiAccountMapping_tenantId_accountId_key" ON "DgiiAccountMapping"("tenantId", "accountId");
CREATE INDEX "DgiiAccountMapping_tenantId_idx" ON "DgiiAccountMapping"("tenantId");

ALTER TABLE "DgiiAccountMapping" ADD CONSTRAINT "DgiiAccountMapping_tenantId_fkey"
  FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "DgiiAccountMapping" ADD CONSTRAINT "DgiiAccountMapping_accountId_fkey"
  FOREIGN KEY ("accountId") REFERENCES "Account"("id") ON DELETE CASCADE ON UPDATE CASCADE;
