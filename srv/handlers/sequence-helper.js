const cds = require('@sap/cds');

/**
 * Returns the next zero-padded sequence value for a given entity/field/prefix.
 * Scans both active and draft tables to guarantee uniqueness across states.
 *
 * Examples:
 *   includeYear = false → EMP0001, BP0001
 *   includeYear = true  → PRJ20260001, CC20260001, CINV20260001
 */
async function getNextSequenceValue(entity, field, prefix, options = {}) {
    const { includeYear = false, padLength = 4 } = options;
    const effectivePrefix = includeYear ? `${prefix}${new Date().getFullYear()}` : prefix;

    const activeRecords = await SELECT.from(entity).columns(field);
    let draftRecords = [];
    if (entity.drafts) {
        draftRecords = await SELECT.from(entity.drafts).columns(field);
    }
    const allVals = [...activeRecords, ...draftRecords]
        .map(r => r[field])
        .filter(v => typeof v === 'string' && v.startsWith(effectivePrefix));

    let maxNum = 0;
    for (const val of allVals) {
        const numPart = val.substring(effectivePrefix.length);
        if (!/^\d+$/.test(numPart)) continue;
        const num = parseInt(numPart, 10);
        if (!isNaN(num) && num > maxNum) {
            maxNum = num;
        }
    }
    return `${effectivePrefix}${String(maxNum + 1).padStart(padLength, '0')}`;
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
        // Master data sequences (no year)
        { entity: Consultants,       field: 'employeeId',      prefix: 'EMP',  includeYear: false },

        // Operational & financial sequences (with year, no separator)
        { entity: Projects,          field: 'projectCode',     prefix: 'PRJ',  includeYear: true },
        { entity: TimesheetHeaders,  field: 'timesheetNumber', prefix: 'TS',   includeYear: true },

        // Contract sequences (dual-sided)
        { entity: CustomerContracts, field: 'contractNumber',  prefix: 'CC',   includeYear: true },
        { entity: VendorContracts,   field: 'contractNumber',  prefix: 'VC',   includeYear: true },

        // PO sequences
        // CustomerPOs.poNumber is customer-provided; NOT auto-generated here
        { entity: VendorPOs,         field: 'poNumber',        prefix: 'VPO',  includeYear: true },

        // Invoice sequences
        { entity: CustomerInvoices,  field: 'invoiceNumber',   prefix: 'CINV', includeYear: true },
        { entity: VendorInvoices,    field: 'invoiceNumber',   prefix: 'VINV', includeYear: true },
    ];

    for (const seq of sequenceEntities) {
        if (!seq.entity) continue;
        const targets = [seq.entity];
        if (seq.entity.drafts) targets.push(seq.entity.drafts);

        srv.before(['CREATE', 'NEW'], targets, async (req) => {
            if (!req.data[seq.field]) {
                req.data[seq.field] = await getNextSequenceValue(
                    seq.entity,
                    seq.field,
                    seq.prefix,
                    { includeYear: seq.includeYear }
                );
            }
        });
    }
}

module.exports = {
    getNextSequenceValue,
    registerSequenceHandlers
};
