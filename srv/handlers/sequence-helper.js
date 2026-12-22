const cds = require('@sap/cds');

/**
 * Returns the next sequence value for a given entity/field/prefix.
 * Scans both active and draft tables to guarantee uniqueness across states.
 */
async function getNextSequenceValue(entity, field, prefix) {
    const activeRecords = await SELECT.from(entity).columns(field);
    let draftRecords = [];
    if (entity.drafts) {
        draftRecords = await SELECT.from(entity.drafts).columns(field);
    }
    const allVals = [...activeRecords, ...draftRecords]
        .map(r => r[field])
        .filter(v => typeof v === 'string' && v.startsWith(prefix));

    let maxNum = 100;
    for (const val of allVals) {
        const numPart = val.substring(prefix.length);
        const num = parseInt(numPart, 10);
        if (!isNaN(num) && num > maxNum) {
            maxNum = num;
        }
    }
    return `${prefix}${maxNum + 1}`;
}

function registerSequenceHandlers(srv) {
    const {
        Consultants,
        Projects,
        TimesheetHeaders,
        CustomerContracts,
        VendorContracts,
        VendorPOs,
        CustomerInvoices,
        VendorInvoices
    } = srv.entities;

    const sequenceEntities = [
        // Master data sequences
        { entity: Consultants,       field: 'employeeId',     prefix: 'CONS' },
        { entity: Projects,          field: 'projectCode',    prefix: 'PROJ' },
        { entity: TimesheetHeaders,  field: 'timesheetNumber', prefix: 'TS'  },

        // Contract sequences (dual-sided)
        { entity: CustomerContracts, field: 'contractNumber', prefix: 'CON-CUST-' },
        { entity: VendorContracts,   field: 'contractNumber', prefix: 'CON-VEND-' },

        // PO sequences
        // CustomerPOs.poNumber is customer-provided; NOT auto-generated here
        { entity: VendorPOs,         field: 'poNumber',       prefix: 'VPO-' },

        // Invoice sequences
        { entity: CustomerInvoices,  field: 'invoiceNumber',  prefix: 'IVC-' },
        { entity: VendorInvoices,    field: 'invoiceNumber',  prefix: 'VIN-' },
    ];

    for (const seq of sequenceEntities) {
        if (!seq.entity) continue;
        const targets = [seq.entity];
        if (seq.entity.drafts) targets.push(seq.entity.drafts);

        srv.before(['CREATE', 'NEW'], targets, async (req) => {
            if (!req.data[seq.field]) {
                req.data[seq.field] = await getNextSequenceValue(seq.entity, seq.field, seq.prefix);
            }
        });
    }
}

module.exports = {
    getNextSequenceValue,
    registerSequenceHandlers
};
