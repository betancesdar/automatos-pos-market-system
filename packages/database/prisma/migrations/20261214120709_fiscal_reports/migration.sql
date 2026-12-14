-- CreateTable
CREATE TABLE "FiscalReport" (
    "id" TEXT NOT NULL,
    "tenantId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "data" JSONB NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "FiscalReport_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "FiscalReport_tenantId_type_idx" ON "FiscalReport"("tenantId", "type");

-- CreateIndex
CREATE UNIQUE INDEX "FiscalReport_tenantId_type_year_month_key" ON "FiscalReport"("tenantId", "type", "year", "month");

-- AddForeignKey
ALTER TABLE "FiscalReport" ADD CONSTRAINT "FiscalReport_tenantId_fkey" FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
