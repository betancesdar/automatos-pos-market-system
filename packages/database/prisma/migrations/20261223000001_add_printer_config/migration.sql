-- AlterTable
ALTER TABLE "Tenant" ADD COLUMN "printerType" TEXT NOT NULL DEFAULT 'thermal',
                     ADD COLUMN "printerNetworkIp" TEXT,
                     ADD COLUMN "printerNetworkPort" INTEGER;
