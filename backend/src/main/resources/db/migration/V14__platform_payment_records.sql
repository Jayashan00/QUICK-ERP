CREATE TABLE platform_payment_records (
    id                    VARCHAR(150) PRIMARY KEY,
    tenant_id             VARCHAR(100) NOT NULL REFERENCES tenants (id) ON DELETE CASCADE,
    invoice_number        VARCHAR(150),
    currency              VARCHAR(10) NOT NULL,
    amount                NUMERIC(18, 2) NOT NULL CHECK (amount > 0),
    status                VARCHAR(30) NOT NULL,
    payment_method        VARCHAR(100) NOT NULL,
    payment_date          VARCHAR(40) NOT NULL,
    transaction_reference VARCHAR(255) NOT NULL,
    notes                 TEXT NOT NULL DEFAULT '',
    confirmed_by          VARCHAR(320),
    recorded_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX ix_platform_payments_recorded ON platform_payment_records (recorded_at DESC);
CREATE INDEX ix_platform_payments_tenant ON platform_payment_records (tenant_id, recorded_at DESC);

-- Preserve the latest payment already held in each tenant profile.
INSERT INTO platform_payment_records
    (id, tenant_id, invoice_number, currency, amount, status, payment_method,
     payment_date, transaction_reference, notes, confirmed_by, recorded_at)
SELECT 'legacy-' || t.id, t.id,
       t.profile #>> '{onboarding,invoice,invoiceNumber}',
       COALESCE(NULLIF(t.profile #>> '{revenue,currency}', ''), 'LKR'),
       (t.profile #>> '{onboarding,payment,paidAmount}')::numeric,
       t.profile #>> '{onboarding,payment,status}',
       COALESCE(NULLIF(t.profile #>> '{onboarding,payment,paymentMethod}', ''), 'Bank Transfer'),
       COALESCE(NULLIF(t.profile #>> '{onboarding,payment,paidAt}', ''), t.updated_at::text),
       COALESCE(NULLIF(t.profile #>> '{onboarding,payment,transactionReference}', ''), 'N/A'),
       COALESCE(t.profile #>> '{onboarding,payment,notes}', ''),
       t.profile #>> '{onboarding,payment,confirmedBy}',
       t.updated_at
FROM tenants t
WHERE t.profile #>> '{onboarding,payment,status}' IN ('paid', 'partially_paid')
  AND (t.profile #>> '{onboarding,payment,paidAmount}') ~ '^[0-9]+(\.[0-9]+)?$'
  AND (t.profile #>> '{onboarding,payment,paidAmount}')::numeric > 0;
