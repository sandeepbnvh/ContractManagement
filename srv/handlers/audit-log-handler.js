'use strict';

const cds = require('@sap/cds');

// Tracked fields per entity (strictly excluding GDPR/sensitive fields)
const TRACKED_FIELDS = {
    BusinessPartners:  ['name', 'legalName', 'roleType_code', 'status_code', 'email', 'phone', 'website'],
    Consultants:       ['fullName', 'designation', 'source_code', 'billingType', 'status_code', 'buyRate', 'sellRate', 'currency_code'],
    Projects:          ['projectCode', 'name', 'status_code', 'startDate', 'endDate'],
    CustomerContracts: ['contractNumber', 'status_code', 'totalValue', 'currency_code', 'startDate', 'endDate'],
    VendorContracts:   ['contractNumber', 'status_code', 'valueLimit', 'currency_code', 'startDate', 'endDate'],
    CustomerPOs:       ['poNumber', 'status_code', 'date'],
    VendorPOs:         ['poNumber', 'status_code', 'date'],
    TimesheetHeaders:  ['timesheetNumber', 'status_code', 'billingType', 'week', 'month'],
    CustomerInvoices:  ['invoiceNumber', 'status_code', 'totalAmount', 'taxAmount', 'dueDate'],
    VendorInvoices:    ['invoiceNumber', 'vendorInvoiceRef', 'status_code', 'totalAmount', 'taxAmount', 'dueDate']
};

const LABEL_FIELD = {
    BusinessPartners: 'name',
    Consultants: 'fullName',
    Projects: 'projectCode',
    CustomerContracts: 'contractNumber',
    VendorContracts: 'contractNumber',
    CustomerPOs: 'poNumber',
    VendorPOs: 'poNumber',
    TimesheetHeaders: 'timesheetNumber',
    CustomerInvoices: 'invoiceNumber',
    VendorInvoices: 'invoiceNumber'
};

const CHANGES_ENTITY = 'sap.changelog.Changes';
const LOG = cds.log('audit');

async function writeChanges(entries) {
    if (!entries.length) return;
    try {
        const db = cds.db || await cds.connect.to('db');
        await db.run(INSERT.into(CHANGES_ENTITY).entries(entries));
        LOG.info(`Recorded ${entries.length} audit entry/entries`);
    } catch (err) {
        LOG.error('Failed to write audit log entries:', err);
    }
}

function extractId(req, result) {
    if (result && result.ID) return result.ID;
    if (req.data && req.data.ID) return req.data.ID;
    const p0 = req.params && req.params[0];
    if (typeof p0 === 'object' && p0 && p0.ID) return p0.ID;
    if (typeof p0 === 'string') return p0;
    return null;
}

function registerAuditLogHandlers(srv) {
    const entityNames = Object.keys(TRACKED_FIELDS).filter(n => srv.entities[n]);
    if (!entityNames.length) return;

    for (const entName of entityNames) {
        const entity = srv.entities[entName];
        const dbEntity = `contractmanagement.${entName}`;
        const fields = TRACKED_FIELDS[entName];
        const labelKey = LABEL_FIELD[entName];

        // Snapshot before UPDATE (OData PATCH/PUT map to 'UPDATE' in CAP)
        srv.before('UPDATE', entity, async (req) => {
            const id = extractId(req);
            if (!id) return;
            try {
                const db = cds.db || await cds.connect.to('db');
                req._auditBefore = await db.run(SELECT.one.from(dbEntity).where({ ID: id }));
                req._auditEntityId = id;
            } catch (err) {
                LOG.warn(`Failed to snapshot ${dbEntity}(${id}):`, err.message);
            }
        });

        // Write diff rows after UPDATE
        srv.after('UPDATE', entity, async (result, req) => {
            const before = req._auditBefore;
            const id = req._auditEntityId || extractId(req, result);
            if (!before || !id) return;

            const txID = Date.now();
            const now = new Date().toISOString();
            const user = req.user?.id || 'system';
            const entries = [];

            for (const f of fields) {
                if (!(f in req.data)) continue;
                const oldVal = before[f] ?? '';
                const newVal = req.data[f] ?? '';
                if (String(oldVal) === String(newVal)) continue;
                entries.push({
                    ID: cds.utils.uuid(),
                    entity: entName,
                    entityKey: String(id),
                    objectID: String(id),
                    attribute: f,
                    valueChangedFrom: String(oldVal),
                    valueChangedTo: String(newVal),
                    valueDataType: typeof req.data[f],
                    modification: 'update',
                    transactionID: txID,
                    createdAt: now,
                    createdBy: user
                });
            }

            await writeChanges(entries);
        });

        // Record CREATE on active records
        srv.after('CREATE', entity, async (result, req) => {
            if (result?.IsActiveEntity === false) return;
            const id = extractId(req, result);
            if (!id) return;
            await writeChanges([{
                ID: cds.utils.uuid(),
                entity: entName,
                entityKey: String(id),
                objectID: String(id),
                attribute: labelKey,
                valueChangedFrom: '',
                valueChangedTo: String(result?.[labelKey] || req.data?.[labelKey] || id),
                valueDataType: 'string',
                modification: 'create',
                transactionID: Date.now(),
                createdAt: new Date().toISOString(),
                createdBy: req.user?.id || 'system'
            }]);
        });

        // Record DELETE
        srv.after('DELETE', entity, async (_result, req) => {
            const id = extractId(req);
            if (!id) return;
            await writeChanges([{
                ID: cds.utils.uuid(),
                entity: entName,
                entityKey: String(id),
                objectID: String(id),
                attribute: 'record',
                valueChangedFrom: String(id),
                valueChangedTo: '',
                valueDataType: 'string',
                modification: 'delete',
                transactionID: Date.now(),
                createdAt: new Date().toISOString(),
                createdBy: req.user?.id || 'system'
            }]);
        });
    }
}

module.exports = { registerAuditLogHandlers };
