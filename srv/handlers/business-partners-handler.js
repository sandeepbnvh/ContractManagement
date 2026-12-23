const cds = require('@sap/cds');
const { getNextSequenceValue } = require('./sequence-helper');

function registerBusinessPartnersHandlers(srv) {
    const { BusinessPartners } = srv.entities;

    // ─── Auto-generate bpNumber with role-aware prefix ────────────────────────
    // CUSTOMER → CUST101, CUST102 …
    // VENDOR   → VEND101, VEND102 …
    // BOTH     → BP101,   BP102 …
    const generateBpNumber = async (req) => {
        if (!req.data.bpNumber) {
            const roleType = req.data.roleType_code;
            let prefix;
            if (roleType === 'CUSTOMER') {
                prefix = 'CUST';
            } else if (roleType === 'VENDOR') {
                prefix = 'VEND';
            } else {
                prefix = 'BP';
            }
            req.data.bpNumber = await getNextSequenceValue(BusinessPartners, 'bpNumber', prefix);
        }
    };

    const targets = [BusinessPartners];
    if (BusinessPartners.drafts) targets.push(BusinessPartners.drafts);
    srv.before(['CREATE', 'NEW'], targets, generateBpNumber);

    // ─── ABAC: Scope BusinessPartners reads for Partner users ─────────────────
    // A Partner user can only see their own BusinessPartner record.
    // Missing businessPartnerId denies access (returns 0 rows).
    srv.before('READ', targets, async (req) => {
        const isAdmin    = req.user && req.user.is('Admin');
        const isPartner  = req.user && req.user.is('Partner');
        const bpId       = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (isAdmin) return;
        if (isPartner) {
            req.query.where(bpId ? { ID: bpId } : { ID: '__NO_ACCESS__' });
            return;
        }
        req.query.where({ ID: '__NO_ACCESS__' });
    });

    // ─── GDPR: Redact sensitive bank/tax fields for non-Admin reads ───────────
    srv.after('READ', targets, async (results, req) => {
        const isAdmin = req.user && req.user.is('Admin');
        if (isAdmin) return;

        const items = Array.isArray(results) ? results : [results];
        for (const item of items) {
            if (item) {
                item.taxId            = null;
                item.bankName         = null;
                item.bankAccountNumber = null;
                item.bankRoutingNumber = null;
                item.swiftCode        = null;
            }
        }
    });
}

module.exports = { registerBusinessPartnersHandlers };
