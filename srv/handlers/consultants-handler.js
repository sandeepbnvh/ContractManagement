const cds = require('@sap/cds');
const { getNextSequenceValue } = require('./sequence-helper');

function registerProjectScoping(srv) {
    const db = cds.entities('contractmanagement');
    const { Projects: SrvProjects } = srv.entities;
    const dbProjectAssignments = db.ProjectAssignments;
    const dbProjects = db.Projects;
    if (!SrvProjects) return;

    const projectTargets = [SrvProjects];
    if (SrvProjects.drafts) projectTargets.push(SrvProjects.drafts);
    srv.before('READ', projectTargets, async (req) => {
        const isAdmin      = req.user && req.user.is('Admin');
        const isConsultant = req.user && req.user.is('Consultant');
        const isPartner    = req.user && req.user.is('Partner');
        if (isAdmin) return;

        const consultantId = req.user && req.user.attr && req.user.attr.consultantId;
        const bpId         = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (isConsultant) {
            if (!consultantId) {
                req.query.where({ ID: '__NO_ACCESS__' });
                return;
            }
            const assigns = await SELECT.from(dbProjectAssignments)
                .columns('project_ID')
                .where({ consultant_ID: consultantId });
            const ids = [...new Set(assigns.map(a => a.project_ID).filter(Boolean))];
            req.query.where(ids.length ? { ID: { in: ids } } : { ID: '__NO_ACCESS__' });
        } else if (isPartner) {
            if (!bpId) {
                req.query.where({ ID: '__NO_ACCESS__' });
                return;
            }
            const rows = await SELECT.from(dbProjects)
                .columns('ID')
                .where({ customer_ID: bpId });
            const ids = rows.map(r => r.ID).filter(Boolean);
            req.query.where(ids.length ? { ID: { in: ids } } : { ID: '__NO_ACCESS__' });
        } else {
            req.query.where({ ID: '__NO_ACCESS__' });
        }
    });
}

function registerConsultantsHandlers(srv) {
    const { Consultants } = srv.entities;
    const db = cds.entities('contractmanagement');
    const dbConsultants = db.Consultants;
    const dbBusinessPartners = db.BusinessPartners;

    if (!Consultants) return;

    // ─── Enforce editable field whitelist for non-Admins (active & draft) ────
    const SYSTEM_KEYS = new Set(['ID', 'IsActiveEntity', 'HasActiveEntity', 'HasDraftEntity', 'DraftAdministrativeData_DraftUUID']);
    const ALLOWED_CONSULTANT_FIELDS = new Set([
        'phone', 'email', 'addressLine1', 'addressLine2', 'city', 'state', 'postalCode',
        'country_code', 'bankName', 'bankAccountNumber', 'bankRoutingNumber', 'swiftCode'
    ]);
    const consMutTargets = [Consultants];
    if (Consultants.drafts) consMutTargets.push(Consultants.drafts);
    srv.before(['UPDATE', 'PATCH'], consMutTargets, async (req) => {
        if (req.user && req.user.is('Admin')) return;
        for (const key of Object.keys(req.data || {})) {
            if (!SYSTEM_KEYS.has(key) && !ALLOWED_CONSULTANT_FIELDS.has(key)) {
                return req.reject(403, `Forbidden: You cannot modify consultant field '${key}'.`);
            }
        }
    });

    // ─── ABAC: Scope Consultants reads (deny-by-default on missing attr) ──────
    srv.before('READ', Consultants, async (req) => {
        const isAdmin      = req.user && req.user.is('Admin');
        const isConsultant = req.user && req.user.is('Consultant');
        const isPartner    = req.user && req.user.is('Partner');

        if (isAdmin) return;

        const consultantId = req.user && req.user.attr && req.user.attr.consultantId;
        const bpId         = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (isConsultant) {
            req.query.where(consultantId ? { ID: consultantId } : { ID: '__NO_ACCESS__' });
        } else if (isPartner) {
            req.query.where(bpId ? { vendor_ID: bpId } : { ID: '__NO_ACCESS__' });
        } else {
            req.query.where({ ID: '__NO_ACCESS__' });
        }
    });

    // ─── ABAC: Scope Projects reads (only assigned / partner projects) ────────
    registerProjectScoping(srv);

    // ─── GDPR & Confidentiality: Block/redact rate & bank fields by role ─────
    const { ProjectAssignments: SrvProjectAssignments } = srv.entities;

    async function getForbiddenRateFields(req) {
        if (req.user && req.user.is('Admin')) return [];
        if (req.user && req.user.is('Consultant')) {
            return ['buyRate', 'sellRate', 'customBuyRate', 'customSellRate'];
        }
        if (req.user && req.user.is('Partner')) {
            const bpId = req.user.attr && req.user.attr.businessPartnerId;
            if (!bpId) return ['buyRate', 'sellRate', 'customBuyRate', 'customSellRate'];
            const bp = await SELECT.one.from(dbBusinessPartners).columns('roleType_code').where({ ID: bpId });
            if (bp && (bp.roleType_code === 'VENDOR' || bp.roleType_code === 'BOTH')) {
                return ['sellRate', 'customSellRate'];
            }
            return ['buyRate', 'sellRate', 'customBuyRate', 'customSellRate'];
        }
        return ['buyRate', 'sellRate', 'customBuyRate', 'customSellRate'];
    }

    const guardRateQuery = async (req) => {
        const forbidden = await getForbiddenRateFields(req);
        if (!forbidden.length) return;
        const opts = req._queryOptions || req.http?.req?.query || {};
        const checkStr = [opts.$filter, opts.$orderby, opts.$select].filter(Boolean).join(' ');
        if (!checkStr) return;
        for (const field of forbidden) {
            if (new RegExp(`\\b${field}\\b`).test(checkStr)) {
                return req.reject(403, `Forbidden: You are not permitted to query field '${field}'.`);
            }
        }
    };

    const redactFields = (obj, fields) => {
        if (!obj || !fields.length) return;
        for (const f of fields) {
            if (Object.prototype.hasOwnProperty.call(obj, f)) {
                obj[f] = null;
            }
        }
    };

    srv.before('READ', Consultants, guardRateQuery);
    if (SrvProjectAssignments) srv.before('READ', SrvProjectAssignments, guardRateQuery);
    if (srv.entities.Projects) srv.before('READ', srv.entities.Projects, guardRateQuery);

    srv.after('READ', Consultants, async (results, req) => {
        const isAdmin = req.user && req.user.is('Admin');
        const authorizedConsultantId = req.user && req.user.attr && req.user.attr.consultantId;
        const forbidden = await getForbiddenRateFields(req);

        const items = Array.isArray(results) ? results : [results];
        for (const item of items) {
            if (!item) continue;
            if (!isAdmin && item.ID !== authorizedConsultantId) {
                item.bankName          = null;
                item.bankAccountNumber = null;
                item.bankRoutingNumber = null;
                item.swiftCode         = null;
            }
            redactFields(item, forbidden);
            if (Array.isArray(item.assignments)) {
                for (const a of item.assignments) {
                    redactFields(a, forbidden);
                }
            }
        }
    });

    if (SrvProjectAssignments) {
        srv.after('READ', SrvProjectAssignments, async (results, req) => {
            const forbidden = await getForbiddenRateFields(req);
            if (!forbidden.length) return;
            const items = Array.isArray(results) ? results : [results];
            for (const item of items) {
                redactFields(item, forbidden);
            }
        });
    }

    if (srv.entities.Projects) {
        srv.after('READ', srv.entities.Projects, async (results, req) => {
            const forbidden = await getForbiddenRateFields(req);
            if (!forbidden.length) return;
            const items = Array.isArray(results) ? results : [results];
            for (const item of items) {
                if (item && Array.isArray(item.assignments)) {
                    for (const a of item.assignments) {
                        redactFields(a, forbidden);
                    }
                }
            }
        });
    }

    // ─── Auto-calculate fullName ──────────────────────────────────────────────
    const calculateFullName = async (req) => {
        const { firstName, lastName } = req.data;
        if (firstName !== undefined || lastName !== undefined || req.data.employeeId !== undefined) {
            let fName = firstName;
            let lName = lastName;
            const targetId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));
            let existing = null;
            if ((req.event === 'UPDATE' || req.event === 'PATCH') && targetId) {
                const table = req.target.isDraft ? Consultants.drafts : Consultants;
                existing = await SELECT.one.from(table).where({ ID: targetId });
                if (existing) {
                    if (fName === undefined) fName = existing.firstName;
                    if (lName === undefined) lName = existing.lastName;
                }
            }
            let empId = req.data.employeeId;
            if (!empId) {
                if (existing) {
                    empId = existing.employeeId;
                } else {
                    empId = await getNextSequenceValue(dbConsultants, 'employeeId', 'EMP');
                    req.data.employeeId = empId;
                }
            }
            req.data.fullName = `${fName || ''} ${lName || ''}`.trim();
        }
    };
    srv.before(['CREATE', 'UPDATE', 'PATCH'], Consultants, calculateFullName);
    if (Consultants.drafts) {
        srv.before(['CREATE', 'UPDATE', 'PATCH'], 'Consultants.drafts', calculateFullName);
    }

    // ─── Validate EXTERNAL_VENDOR consultant has a vendor link ───────────────
    srv.before(['CREATE', 'UPDATE'], Consultants, async (req) => {
        const source = req.data.source_code;
        if (source === 'EXTERNAL_VENDOR') {
            const vendorId = req.data.vendor_ID;
            if (!vendorId) {
                return req.error(400, 'A vendor (Business Partner) must be specified for EXTERNAL_VENDOR consultants.');
            }
            const bp = await SELECT.one.from(dbBusinessPartners).where({ ID: vendorId });
            if (!bp) {
                return req.error(404, `Business Partner with ID '${vendorId}' not found.`);
            }
            if (bp.roleType_code !== 'VENDOR' && bp.roleType_code !== 'BOTH') {
                return req.error(400, `The linked Business Partner must have roleType VENDOR or BOTH.`);
            }
        }
    });
}

module.exports = { registerConsultantsHandlers, registerProjectScoping };
