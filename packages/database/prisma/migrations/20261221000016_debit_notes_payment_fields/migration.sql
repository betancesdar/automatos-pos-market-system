-- Add paymentMethod and plazo to DebitNote
ALTER TABLE "DebitNote" ADD COLUMN IF NOT EXISTS "paymentMethod" TEXT;
ALTER TABLE "DebitNote" ADD COLUMN IF NOT EXISTS "plazo" TEXT;
