-- =============================================================================
-- Multi-Tenant PostgreSQL Row-Level Security (RLS) & Issued-Invoice Immutability
-- =============================================================================

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'invoice_app') THEN
    CREATE ROLE invoice_app LOGIN PASSWORD 'invoice_app_dev_pw' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS;
  END IF;
END
$$;

GRANT USAGE ON SCHEMA public TO invoice_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO invoice_app;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO invoice_app;

DO $$
BEGIN
  EXECUTE format('GRANT invoice_app TO %I', current_user);
EXCEPTION WHEN OTHERS THEN
  NULL;
END
$$;

-- Helper function returning current tenant UUID or NULL safely
CREATE OR REPLACE FUNCTION app_current_company_id() RETURNS UUID AS $$
DECLARE
  raw_val TEXT;
BEGIN
  raw_val := NULLIF(BTRIM(current_setting('app.current_company_id', true)), '');
  IF raw_val IS NULL THEN
    RETURN NULL;
  END IF;
  RETURN raw_val::UUID;
EXCEPTION WHEN invalid_text_representation THEN
  RETURN NULL;
END;
$$ LANGUAGE plpgsql STABLE;

GRANT EXECUTE ON FUNCTION app_current_company_id() TO PUBLIC;

-- Apply ENABLE + FORCE ROW LEVEL SECURITY across every tenant-owned business table
DO $$
DECLARE
  tbl TEXT;
  tenant_tables TEXT[] := ARRAY[
    'CompanyInvitation',
    'NumberSeries',
    'Customer',
    'ServiceItem',
    'Invoice',
    'InvoiceLine',
    'Payment',
    'CreditNote',
    'CreditNoteLine',
    'DebitNote',
    'DebitNoteLine',
    'SalesDocument',
    'SalesDocumentLine',
    'RecurringInvoiceSchedule',
    'DocumentShareLink',
    'EmailDeliveryLog',
    'PaymentReminderRule',
    'Expense',
    'CompanySubscription',
    'AuditLog'
  ];
BEGIN
  FOREACH tbl IN ARRAY tenant_tables LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', tbl);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', tbl);
    EXECUTE format('DROP POLICY IF EXISTS tenant_isolation_policy ON %I', tbl);
    EXECUTE format(
      'CREATE POLICY tenant_isolation_policy ON %I FOR ALL TO invoice_app USING ("companyId" = app_current_company_id()) WITH CHECK ("companyId" = app_current_company_id())',
      tbl
    );
  END LOOP;
END
$$;

-- Company table RLS: invoice_app can only read/update the active company context
ALTER TABLE "Company" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Company" FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS company_self_policy ON "Company";
CREATE POLICY company_self_policy ON "Company"
  FOR ALL TO invoice_app
  USING ("id" = app_current_company_id())
  WITH CHECK ("id" = app_current_company_id());

-- =============================================================================
-- Immutability Triggers: Lock Issued Invoices & Their Lines
-- =============================================================================

CREATE OR REPLACE FUNCTION prevent_issued_invoice_mutation() RETURNS TRIGGER AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF OLD."status" <> 'DRAFT' THEN
      RAISE EXCEPTION 'Issued invoices cannot be deleted. Cancel the invoice or issue a credit note instead.';
    END IF;
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' AND OLD."status" <> 'DRAFT' THEN
    IF NEW."status" = 'DRAFT' THEN
      RAISE EXCEPTION 'Cannot revert an issued invoice back to DRAFT.';
    END IF;

    IF NEW."companyId" IS DISTINCT FROM OLD."companyId"
      OR NEW."customerId" IS DISTINCT FROM OLD."customerId"
      OR NEW."financialYear" IS DISTINCT FROM OLD."financialYear"
      OR NEW."invoiceNumber" IS DISTINCT FROM OLD."invoiceNumber"
      OR NEW."invoiceDate" IS DISTINCT FROM OLD."invoiceDate"
      OR NEW."dueDays" IS DISTINCT FROM OLD."dueDays"
      OR NEW."dueDate" IS DISTINCT FROM OLD."dueDate"
      OR NEW."placeOfSupplyCode" IS DISTINCT FROM OLD."placeOfSupplyCode"
      OR NEW."taxRegime" IS DISTINCT FROM OLD."taxRegime"
      OR NEW."gstRateBps" IS DISTINCT FROM OLD."gstRateBps"
      OR NEW."currencyCode" IS DISTINCT FROM OLD."currencyCode"
      OR NEW."taxableValuePaise" IS DISTINCT FROM OLD."taxableValuePaise"
      OR NEW."cgstPaise" IS DISTINCT FROM OLD."cgstPaise"
      OR NEW."sgstPaise" IS DISTINCT FROM OLD."sgstPaise"
      OR NEW."igstPaise" IS DISTINCT FROM OLD."igstPaise"
      OR NEW."roundOffPaise" IS DISTINCT FROM OLD."roundOffPaise"
      OR NEW."totalPaise" IS DISTINCT FROM OLD."totalPaise"
      OR NEW."amountInWords" IS DISTINCT FROM OLD."amountInWords"
      OR (OLD."issuerSnapshot" IS NOT NULL AND NEW."issuerSnapshot"::text IS DISTINCT FROM OLD."issuerSnapshot"::text)
      OR (OLD."bankSnapshot" IS NOT NULL AND NEW."bankSnapshot"::text IS DISTINCT FROM OLD."bankSnapshot"::text)
      OR (OLD."customerSnapshot" IS NOT NULL AND NEW."customerSnapshot"::text IS DISTINCT FROM OLD."customerSnapshot"::text)
    THEN
      RAISE EXCEPTION 'Financial, numbering, tax, and snapshot fields of an issued invoice are locked and immutable.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_issued_invoice_mutation ON "Invoice";
CREATE TRIGGER trg_prevent_issued_invoice_mutation
  BEFORE UPDATE OR DELETE ON "Invoice"
  FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_mutation();

CREATE OR REPLACE FUNCTION prevent_issued_invoice_line_mutation() RETURNS TRIGGER AS $$
DECLARE
  parent_status "InvoiceStatus";
  target_invoice_id UUID;
BEGIN
  IF TG_OP = 'DELETE' THEN
    target_invoice_id := OLD."invoiceId";
  ELSE
    target_invoice_id := NEW."invoiceId";
  END IF;

  SELECT "status" INTO parent_status FROM "Invoice" WHERE "id" = target_invoice_id;

  IF parent_status IS NOT NULL AND parent_status <> 'DRAFT' THEN
    RAISE EXCEPTION 'Lines of an issued invoice are locked and cannot be added, modified, or deleted.';
  END IF;

  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_prevent_issued_invoice_line_mutation ON "InvoiceLine";
CREATE TRIGGER trg_prevent_issued_invoice_line_mutation
  BEFORE INSERT OR UPDATE OR DELETE ON "InvoiceLine"
  FOR EACH ROW EXECUTE FUNCTION prevent_issued_invoice_line_mutation();
