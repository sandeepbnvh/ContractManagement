-- Migration 004: Performance indexes for high-traffic foreign keys, statuses, and dates (PostgreSQL / SQLite)

CREATE INDEX IF NOT EXISTS idx_projects_customer_status ON contractmanagement_projects (customer_id, status_code);
CREATE INDEX IF NOT EXISTS idx_consultants_vendor_status ON contractmanagement_consultants (vendor_id, status_code);
CREATE INDEX IF NOT EXISTS idx_projassign_cons_proj ON contractmanagement_projectassignments (consultant_id, project_id);

CREATE INDEX IF NOT EXISTS idx_cc_customer_status_end ON contractmanagement_customercontracts (customer_id, status_code, enddate);
CREATE INDEX IF NOT EXISTS idx_cc_project_status ON contractmanagement_customercontracts (project_id, status_code);
CREATE INDEX IF NOT EXISTS idx_vc_vendor_status_end ON contractmanagement_vendorcontracts (vendor_id, status_code, enddate);

CREATE INDEX IF NOT EXISTS idx_cpo_contract_status ON contractmanagement_customerpos (customercontract_id, status_code);
CREATE INDEX IF NOT EXISTS idx_vpo_contract_status ON contractmanagement_vendorpos (vendorcontract_id, status_code);

CREATE INDEX IF NOT EXISTS idx_ts_cons_date_status ON contractmanagement_timesheets (consultant_id, date, status_code);
CREATE INDEX IF NOT EXISTS idx_ts_proj_status ON contractmanagement_timesheets (project_id, status_code);
CREATE INDEX IF NOT EXISTS idx_tshdr_cons_status ON contractmanagement_timesheetheaders (consultant_id, status_code);

CREATE INDEX IF NOT EXISTS idx_ci_customer_status_due ON contractmanagement_customerinvoices (customer_id, status_code, duedate);
CREATE INDEX IF NOT EXISTS idx_ci_contract_status ON contractmanagement_customerinvoices (customercontract_id, status_code);
CREATE INDEX IF NOT EXISTS idx_vi_vendor_status_due ON contractmanagement_vendorinvoices (vendor_id, status_code, duedate);
CREATE INDEX IF NOT EXISTS idx_vi_contract_status ON contractmanagement_vendorinvoices (vendorcontract_id, status_code);

CREATE INDEX IF NOT EXISTS idx_notes_ref ON contractmanagement_notes (refentity, refid);
CREATE INDEX IF NOT EXISTS idx_attachments_ref ON contractmanagement_attachments (refentity, refid);
CREATE INDEX IF NOT EXISTS idx_statushist_entity ON contractmanagement_statushistory (entityname, entityid, changedat);
