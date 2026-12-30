const cds = require('@sap/cds');
const { isUniqueConstraintError, throwConflict } = require('../lib/errors');
const { getIndianFiscalYear } = require('../lib/financial-engine');

// Per-prefix in-process serialization queue so concurrent saves on a single
// Node instance (or SQLite :memory:) never race on the counter row.
const _locks = new Map();

function withPrefixLock(key, fn) {
    const prev = _locks.get(key) || Promise.resolve();
    const next = prev.catch(() => {}).then(fn);
    _locks.set(key, next.finally(() => {
        if (_locks.get(key) === next) _locks.delete(key);
    }));
    return next;
}

async function scanMaxExisting(entity, field, effectivePrefix) {
    const activeRecords = await SELECT.from(entity).columns(field);
    let maxNum = 0;
    for (const r of activeRecords) {
        const val = r[field];
        if (typeof val !== 'string' || !val.startsWith(effectivePrefix)) continue;
        const numPart = val.substring(effectivePrefix.length);
        if (!/^\d+$/.test(numPart)) continue;
        const num = parseInt(numPart, 10);
        if (!isNaN(num) && num > maxNum) maxNum = num;
    }
    return maxNum;
}

/**
 * Returns the next zero-padded unique sequence value for an entity/field/prefix.
 * Uses the DB-backed NumberRanges counter table with retry on conflict/unique errors.
 *
 * Examples:
 *   includeYear = false → EMP0001, BP0001
 *   includeYear = true  → PRJ20260001, CC20260001, CINV20260001
 */
async function getNextSequenceValue(entity, field, prefix, options = {}) {
    const { includeYear = false, fiscalYear = false, referenceDate = null, padLength = 4, maxRetries = 20 } = options;
    let yearSuffix = '';
    if (fiscalYear) {
        const fy = getIndianFiscalYear(referenceDate);
        yearSuffix = fy ? `${fy.slice(2, 4)}${fy.slice(5, 7)}` : String(new Date().getFullYear());
    } else if (includeYear) {
        yearSuffix = String(new Date().getFullYear());
    }
    const effectivePrefix = `${prefix}${yearSuffix}`;

    return withPrefixLock(effectivePrefix, async () => {
        const dbEntities = cds.entities('contractmanagement');
        const NumberRanges = dbEntities && dbEntities.NumberRanges;

        // Fallback if NumberRanges isn't deployed in a minimal unit test
        if (!NumberRanges) {
            const maxNum = await scanMaxExisting(entity, field, effectivePrefix);
            return `${effectivePrefix}${String(maxNum + 1).padStart(padLength, '0')}`;
        }

        for (let attempt = 0; attempt < maxRetries; attempt++) {
            try {
                const existing = await SELECT.one.from(NumberRanges).where({ name: effectivePrefix });
                if (!existing) {
                    const initialMax = await scanMaxExisting(entity, field, effectivePrefix);
                    const nextVal = initialMax + 1;
                    await INSERT.into(NumberRanges).entries({
                        name: effectivePrefix,
                        currentValue: nextVal
                    });
                    return `${effectivePrefix}${String(nextVal).padStart(padLength, '0')}`;
                }

                const nextVal = Number(existing.currentValue || 0) + 1;
                const updated = await UPDATE(NumberRanges)
                    .set({ currentValue: nextVal })
                    .where({ name: effectivePrefix, currentValue: existing.currentValue });

                if (updated === 0) {
                    // Concurrent writer incremented first — retry
                    continue;
                }
                return `${effectivePrefix}${String(nextVal).padStart(padLength, '0')}`;
            } catch (err) {
                const code = err?.code || err?.status;
                const isConflict =
                    isUniqueConstraintError(err) ||
                    code === 'SQLITE_CONSTRAINT' ||
                    code === 'SQLITE_CONSTRAINT_PRIMARYKEY' ||
                    code === 301 ||
                    code === 11000 ||
                    code === 409;
                if (isConflict && attempt < maxRetries - 1) {
                    continue;
                }
                throw err;
            }
        }
        throwConflict(`Failed to allocate unique sequence number for prefix '${effectivePrefix}' after ${maxRetries} retries.`);
    });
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

        // Invoice sequences: CustomerInvoices are numbered on sendInvoice (Indian FY, no draft gaps);
        // VendorInvoices are numbered on receipt/registration with Indian FY.
        { entity: VendorInvoices,    field: 'invoiceNumber',   prefix: 'VINV', fiscalYear: true },
    ];

    for (const seq of sequenceEntities) {
        if (!seq.entity) continue;
        srv.before('CREATE', seq.entity, async (req) => {
            if (!req.data[seq.field]) {
                req.data[seq.field] = await getNextSequenceValue(
                    seq.entity,
                    seq.field,
                    seq.prefix,
                    { includeYear: seq.includeYear, fiscalYear: seq.fiscalYear }
                );
            }
        });
    }

    // ─── Auto-number line items (10, 20, 30, ...) scoped per parent doc ───────
    const itemEntities = [
        { entity: srv.entities.CustomerContractItems, fk: 'contract_ID' },
        { entity: srv.entities.VendorContractItems,   fk: 'contract_ID' },
        { entity: srv.entities.CustomerPOItems,       fk: 'po_ID' },
        { entity: srv.entities.VendorPOItems,         fk: 'po_ID' },
        { entity: srv.entities.CustomerInvoiceItems,  fk: 'invoice_ID' },
        { entity: srv.entities.VendorInvoiceItems,    fk: 'invoice_ID' },
    ];
    for (const { entity, fk } of itemEntities) {
        if (!entity) continue;
        srv.before('CREATE', entity, async (req) => {
            if (req.data.itemNumber) return;
            const parentParam = req.params && req.params.length > 0 ? req.params[0] : null;
            const parentId = req.data[fk] || (parentParam && (parentParam.ID || parentParam));
            if (!parentId) return;
            const rows = await SELECT.from(entity).columns('itemNumber').where({ [fk]: parentId });
            let maxNum = 0;
            for (const row of rows || []) {
                const n = parseInt(row.itemNumber, 10);
                if (!Number.isNaN(n) && n > maxNum) maxNum = n;
            }
            req.data.itemNumber = String((Math.floor(maxNum / 10) + 1) * 10);
        });
    }
}

module.exports = {
    getNextSequenceValue,
    registerSequenceHandlers
};
