-- AlterTable: add sellWithoutStock to Tenant
ALTER TABLE "Tenant" ADD COLUMN "sellWithoutStock" BOOLEAN NOT NULL DEFAULT false;
