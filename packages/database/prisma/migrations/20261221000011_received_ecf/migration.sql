CREATE TABLE "ReceivedEcf" (
    "id"                     TEXT NOT NULL,
    "tenantId"               TEXT NOT NULL,
    "pronesoftDocId"         TEXT,
    "webhookIdempotencyKey"  TEXT,
    "tipoEcf"                TEXT NOT NULL,
    "encf"                   TEXT NOT NULL,
    "senderRnc"              TEXT NOT NULL,
    "senderName"             TEXT,
    "receiverRnc"            TEXT,
    "issueDate"              TIMESTAMP(3) NOT NULL,
    "receivedAt"             TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "totalAmount"            DECIMAL(14,2) NOT NULL,
    "totalItbis"             DECIMAL(14,2) NOT NULL DEFAULT 0,
    "codigoSeguridad"        TEXT,
    "currency"               TEXT NOT NULL DEFAULT 'DOP',
    "xmlContent"             TEXT,
    "dgiiStatus"             TEXT,
    "commercialStatus"       TEXT NOT NULL DEFAULT 'PENDING',
    "commercialApprovedAt"   TIMESTAMP(3),
    "commercialRejectedAt"   TIMESTAMP(3),
    "commercialReason"       TEXT,
    "source"                 TEXT NOT NULL DEFAULT 'WEBHOOK',
    "purchaseInvoiceId"      TEXT,
    "convertedAt"            TIMESTAMP(3),
    "detail"                 JSONB,
    "createdAt"              TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt"              TIMESTAMP(3) NOT NULL,
    CONSTRAINT "ReceivedEcf_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ReceivedEcf_webhookIdempotencyKey_key" ON "ReceivedEcf"("webhookIdempotencyKey");
CREATE INDEX "ReceivedEcf_tenantId_issueDate_idx" ON "ReceivedEcf"("tenantId", "issueDate");
CREATE INDEX "ReceivedEcf_tenantId_commercialStatus_idx" ON "ReceivedEcf"("tenantId", "commercialStatus");
CREATE INDEX "ReceivedEcf_tenantId_senderRnc_idx" ON "ReceivedEcf"("tenantId", "senderRnc");

ALTER TABLE "ReceivedEcf" ADD CONSTRAINT "ReceivedEcf_tenantId_fkey"
    FOREIGN KEY ("tenantId") REFERENCES "Tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
