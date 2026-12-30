-- Migration 005: BillingModels code list for CustomerContractItems (PostgreSQL / SQLite)
CREATE TABLE IF NOT EXISTS contractmanagement_billingmodels (
    code VARCHAR(20) PRIMARY KEY,
    name VARCHAR(255),
    descr VARCHAR(1000)
);

INSERT INTO contractmanagement_billingmodels (code, name, descr) VALUES
    ('TIME_MATERIAL', 'Time & Material', 'Billed based on actual hours or resources worked'),
    ('FIXED_PRICE', 'Fixed Price', 'Fixed contract fee for agreed deliverables'),
    ('MILESTONE', 'Milestone', 'Billed upon completion of defined milestones')
ON CONFLICT (code) DO NOTHING;
