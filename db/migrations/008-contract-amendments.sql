-- Migration 008: Versioned Contract Amendments & Amendment Items (PostgreSQL / SQLite)

CREATE TABLE IF NOT EXISTS contractmanagement_contractamendments (
    id VARCHAR(36) PRIMARY KEY,
    createdat TIMESTAMP,
    createdby VARCHAR(255),
    modifiedat TIMESTAMP,
    modifiedby VARCHAR(255),
    contracttype VARCHAR(20) NOT NULL,
    contractid VARCHAR(36) NOT NULL,
    amendmentnumber VARCHAR(100) UNIQUE,
    versionnumber INTEGER NOT NULL,
    status_code VARCHAR(20) DEFAULT 'DRAFT',
    effectivedate DATE NOT NULL,
    proposedenddate DATE,
    proposedvalue NUMERIC(15, 2),
    proposeddescription VARCHAR(500),
    currency_code VARCHAR(3),
    reason VARCHAR(500) NOT NULL,
    submittedby VARCHAR(100),
    submittedat TIMESTAMP,
    approvedby VARCHAR(100),
    approvedat TIMESTAMP,
    appliedby VARCHAR(100),
    appliedat TIMESTAMP,
    rejectedby VARCHAR(100),
    rejectedat TIMESTAMP,
    rejectionreason VARCHAR(500),
    selfapprovaloverride BOOLEAN DEFAULT FALSE,
    beforesnapshotjson TEXT,
    aftersnapshotjson TEXT
);

CREATE TABLE IF NOT EXISTS contractmanagement_contractamendmentitems (
    id VARCHAR(36) PRIMARY KEY,
    createdat TIMESTAMP,
    createdby VARCHAR(255),
    modifiedat TIMESTAMP,
    modifiedby VARCHAR(255),
    amendment_id VARCHAR(36),
    sourceitemid VARCHAR(36),
    actiontype VARCHAR(20) DEFAULT 'UNCHANGED',
    itemnumber VARCHAR(10),
    description VARCHAR(255),
    billingmodel VARCHAR(20),
    targetvalue NUMERIC(15, 2),
    currency_code VARCHAR(3)
);

CREATE INDEX IF NOT EXISTS idx_amendments_contract ON contractmanagement_contractamendments (contracttype, contractid, status_code);
CREATE INDEX IF NOT EXISTS idx_amendment_items_hdr ON contractmanagement_contractamendmentitems (amendment_id);
