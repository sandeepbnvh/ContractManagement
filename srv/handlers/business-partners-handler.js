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

    const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
    const PAN_RE = /^[A-Z]{5}[0-9]{4}[A-Z]$/;

    srv.before(['CREATE', 'UPDATE', 'PATCH'], targets, async (req) => {
        const d = req.data || {};
        if (d.gstRegistrationType === 'REGULAR' && !d.gstin && req.event === 'CREATE') {
            return req.error(400, 'GSTIN is required when GST Registration Type is REGULAR.');
        }
        if (d.gstin !== undefined && d.gstin !== null && String(d.gstin).trim() !== '') {
            const g = String(d.gstin).trim().toUpperCase();
            if (!GSTIN_RE.test(g)) {
                return req.error(400, `Invalid Indian GSTIN format '${d.gstin}'.`);
            }
            req.data.gstin = g;
        }
        if (d.pan !== undefined && d.pan !== null && String(d.pan).trim() !== '') {
            const p = String(d.pan).trim().toUpperCase();
            if (!PAN_RE.test(p)) {
                return req.error(400, `Invalid Indian PAN format '${d.pan}'.`);
            }
            req.data.pan = p;
        }
    });

    // ─── Enforce editable field whitelist for non-Admins (active & draft) ────
    const SYSTEM_KEYS = new Set(['ID', 'IsActiveEntity', 'HasActiveEntity', 'HasDraftEntity', 'DraftAdministrativeData_DraftUUID']);
    const ALLOWED_BP_FIELDS = new Set([
        'phone', 'email', 'website', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode', 'country_code'
    ]);
    srv.before(['UPDATE', 'PATCH'], targets, async (req) => {
        if (req.user && req.user.is('Admin')) return;
        for (const key of Object.keys(req.data || {})) {
            if (!SYSTEM_KEYS.has(key) && !ALLOWED_BP_FIELDS.has(key)) {
                return req.reject(403, `Forbidden: You cannot modify business partner field '${key}'.`);
            }
        }
    });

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
