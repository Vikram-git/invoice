-- Accepted payment methods (company default + per-invoice selection)
ALTER TABLE "Company" ADD COLUMN IF NOT EXISTS "paymentMethods" JSONB;
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "paymentMethods" JSONB;
