'use strict';

const cds = require('@sap/cds');

const GUARDED_ENTITIES = [
    'Projects',
    'CustomerContracts',
    'VendorContracts',
    'CustomerPOs',
    'VendorPOs',
    'CustomerInvoices',
    'VendorInvoices',
    'TimesheetHeaders'
];

/**
 * Blocks direct status_code changes via UPDATE/PATCH (including drafts).
 * Echoing the unchanged current status_code is allowed for full-object PUT/PATCH compatibility.
 */
function registerStatusPatchGuard(srv) {
    for (const entityName of GUARDED_ENTITIES) {
        const entity = srv.entities[entityName];
        if (!entity) continue;

        const targets = [entity];
        if (entity.drafts) targets.push(entity.drafts);

        srv.before(['UPDATE', 'PATCH'], targets, async (req) => {
            if (!req.data || !Object.prototype.hasOwnProperty.call(req.data, 'status_code')) {
                return;
            }
            const id = req.data.ID || req.params?.[0]?.ID || req.params?.[0];
            if (!id) return;

            const isDraftTarget = req.target && entity.drafts && req.target.name === entity.drafts.name;
            const current = await SELECT.one.from(isDraftTarget ? entity.drafts : entity)
                .columns('status_code')
                .where({ ID: id });

            if (!current) {
                return;
            }
            if (req.data.status_code !== current.status_code) {
                return req.reject(
                    403,
                    `Direct status change on ${entityName} is not allowed. Use the workflow action instead.`
                );
            }
        });
    }
}

/**
 * Performs a validated workflow status transition and writes an immutable StatusHistory entry.
 */
async function transitionStatus({
    req,
    dbEntity,
    entityName,
    id,
    allowedFrom,
    toStatus,
    allowedRoles = ['Admin'],
    reason = null,
    extraSet = {}
}) {
    const user = req.user;
    const hasRole = allowedRoles.some(r => user && user.is && user.is(r));
    if (!hasRole) {
        return req.reject(403, `Forbidden: requires role ${allowedRoles.join(' or ')}.`);
    }
    if (!id) {
        return req.error(400, `${entityName} ID is required.`);
    }

    const record = await SELECT.one.from(dbEntity).where({ ID: id });
    if (!record) {
        return req.error(404, `${entityName} not found.`);
    }

    const fromStatus = record.status_code;
    if (Array.isArray(allowedFrom) && allowedFrom.length > 0 && !allowedFrom.includes(fromStatus)) {
        return req.reject(
            409,
            `Invalid status transition for ${entityName}: cannot change from '${fromStatus}' to '${toStatus}'.`
        );
    }

    const nowIso = new Date().toISOString();
    const whereClause = fromStatus === null || fromStatus === undefined
        ? { ID: id }
        : { ID: id, status_code: fromStatus };
    const affected = await UPDATE(dbEntity).set({
        status_code: toStatus,
        ...extraSet
    }).where(whereClause);

    if (typeof affected === 'number' && affected === 0) {
        return req.reject(
            409,
            `Concurrent modification detected on ${entityName}: status changed before '${toStatus}' could be applied.`
        );
    }

    const { StatusHistory } = cds.entities('contractmanagement');
    if (StatusHistory) {
        await INSERT.into(StatusHistory).entries({
            ID: cds.utils.uuid(),
            entityName,
            entityId: id,
            fromStatus: fromStatus || null,
            toStatus,
            changedBy: (user && user.id) || 'system',
            changedAt: nowIso,
            reason: reason ? String(reason).slice(0, 500) : null
        });
    }

    return await SELECT.one.from(dbEntity).where({ ID: id });
}

async function assertPartnerActive(req, bpId, docLabel) {
    if (!bpId) return;
    const { BusinessPartners } = cds.entities('contractmanagement');
    if (!BusinessPartners) return;
    const bp = await SELECT.one.from(BusinessPartners).columns('ID', 'name', 'status_code').where({ ID: bpId });
    if (bp && ['BLOCKED', 'INACTIVE'].includes(bp.status_code)) {
        return req.error(
            400,
            `Cannot create ${docLabel}: Business Partner '${bp.name || bpId}' is ${bp.status_code}.`
        );
    }
}

module.exports = {
    registerStatusPatchGuard,
    transitionStatus,
    assertPartnerActive
};
