const cds = require('@sap/cds');

async function getNextSequenceValue(entity, field, prefix) {
    // Query active records
    const activeRecords = await SELECT.from(entity).columns(field);
    // Query draft records if the entity has draft enablement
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
    const { Consultants, Projects, TimesheetHeaders, Contracts, PurchaseOrders, Invoices } = srv.entities;

    const sequenceEntities = [
        { entity: Consultants, field: 'employeeId', prefix: 'CONS' },
        { entity: Projects, field: 'projectCode', prefix: 'PROJ' },
        { entity: TimesheetHeaders, field: 'timesheetNumber', prefix: 'TS' },
        { entity: Contracts, field: 'contractNumber', prefix: 'CON' },
        { entity: PurchaseOrders, field: 'poNumber', prefix: 'PO' },
        { entity: Invoices, field: 'invoiceNumber', prefix: 'INV' }
    ];

    for (const seq of sequenceEntities) {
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
