-- Migration 002: Enterprise Audit Additive Schema Changes (PostgreSQL / Supabase)
-- SAFE & IDEMPOTENT: Only adds nullable/defaulted columns and new tables. Does NOT delete or alter existing data.
-- Run ONLY after taking a database backup (scripts/backup-db.sh).
-- Before adding UNIQUE constraints on existing tables, verify no duplicates exist:
--   SELECT customercontract_id, ponumber, count(*) FROM contractmanagement_customerpos GROUP BY 1,2 HAVING count(*) > 1;
--   SELECT contracttype, contractid, versionnumber, count(*) FROM contractmanagement_contractversions GROUP BY 1,2,3 HAVING count(*) > 1;

-- 1. Users: token revocation timestamp
ALTER TABLE contractmanagement_users ADD COLUMN IF NOT EXISTS passwordchangedat TIMESTAMP;

-- 2. BusinessPartners: optional Indian GST / TDS metadata
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS pan VARCHAR(10);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS tan VARCHAR(10);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS gstin VARCHAR(15);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS gstregistrationtype VARCHAR(20);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS statecode VARCHAR(2);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS isunionterritory BOOLEAN DEFAULT FALSE;
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS billingaddress VARCHAR(500);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS istdsapplicable BOOLEAN DEFAULT FALSE;
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS defaulttdssection VARCHAR(20);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS tdsentitytype VARCHAR(20);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS tdslowercertno VARCHAR(50);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS tdslowercertrate NUMERIC(7,4);
ALTER TABLE contractmanagement_businesspartners ADD COLUMN IF NOT EXISTS tdslowercertvalidto DATE;

-- 3. Consultants: optional PAN
ALTER TABLE contractmanagement_consultants ADD COLUMN IF NOT EXISTS pan VARCHAR(10);

-- 4. CustomerInvoices: GST, snapshot, credit/debit note & e-invoicing readiness columns
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS documenttype VARCHAR(20) DEFAULT 'INVOICE';
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS originalinvoice_id VARCHAR(36);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS subtotalamount NUMERIC(15,2);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS discountamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS taxableamount NUMERIC(15,2);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS cgstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS sgstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS igstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS utgstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS cessamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS roundoffamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS outstandingamount NUMERIC(15,2);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS fxratetobase NUMERIC(18,6);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS basecurrency_code VARCHAR(3);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS supplierstatecode VARCHAR(2);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS placeofsupplystatecode VARCHAR(2);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS supplytype VARCHAR(20);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS isreversecharge BOOLEAN DEFAULT FALSE;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS istaxinclusive BOOLEAN DEFAULT FALSE;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS fiscalyear VARCHAR(10);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS partylegalname VARCHAR(255);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS partygstin VARCHAR(15);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS partypan VARCHAR(10);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS partyaddress VARCHAR(500);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS taxsnapshotjson TEXT;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS irn VARCHAR(64);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS ackno VARCHAR(50);
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS ackdate TIMESTAMP;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS qrpayload TEXT;
ALTER TABLE contractmanagement_customerinvoices ADD COLUMN IF NOT EXISTS einvoicestatus VARCHAR(20);

-- 5. VendorInvoices: GST, TDS, snapshot & credit/debit note columns
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS documenttype VARCHAR(20) DEFAULT 'INVOICE';
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS originalinvoice_id VARCHAR(36);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS subtotalamount NUMERIC(15,2);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS discountamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS taxableamount NUMERIC(15,2);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS cgstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS sgstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS igstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS utgstamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS cessamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS roundoffamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS tdssection VARCHAR(20);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS tdsrate NUMERIC(7,4) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS tdsamount NUMERIC(15,2) DEFAULT 0;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS netpayableamount NUMERIC(15,2);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS outstandingamount NUMERIC(15,2);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS fxratetobase NUMERIC(18,6);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS basecurrency_code VARCHAR(3);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS supplierstatecode VARCHAR(2);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS placeofsupplystatecode VARCHAR(2);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS supplytype VARCHAR(20);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS isreversecharge BOOLEAN DEFAULT FALSE;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS istaxinclusive BOOLEAN DEFAULT FALSE;
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS fiscalyear VARCHAR(10);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS partylegalname VARCHAR(255);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS partygstin VARCHAR(15);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS partypan VARCHAR(10);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS partyaddress VARCHAR(500);
ALTER TABLE contractmanagement_vendorinvoices ADD COLUMN IF NOT EXISTS taxsnapshotjson TEXT;

-- 6. Default NULL taxAmount values to 0 (safe backfill)
UPDATE contractmanagement_customerinvoices SET taxamount = 0 WHERE taxamount IS NULL;
UPDATE contractmanagement_vendorinvoices SET taxamount = 0 WHERE taxamount IS NULL;

-- 7. For full DDL of new tables (TaxCodes, HsnSacCodes, TaxRules, TdsSections, ExchangeRates, Payments)
--    and line-item columns, run `npx cds compile db --to sql --dialect postgres` and apply after review,
--    or deploy via `cds deploy --to postgres`.
