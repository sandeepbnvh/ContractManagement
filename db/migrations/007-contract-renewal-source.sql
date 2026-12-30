-- Migration 007: Store source contract ID on renewed contracts (PostgreSQL / SQLite)
ALTER TABLE contractmanagement_customercontracts ADD COLUMN IF NOT EXISTS renewedfromcontract_id VARCHAR(36);
ALTER TABLE contractmanagement_vendorcontracts ADD COLUMN IF NOT EXISTS renewedfromcontract_id VARCHAR(36);

CREATE INDEX IF NOT EXISTS idx_cc_renewed_from ON contractmanagement_customercontracts (renewedfromcontract_id);
CREATE INDEX IF NOT EXISTS idx_vc_renewed_from ON contractmanagement_vendorcontracts (renewedfromcontract_id);
