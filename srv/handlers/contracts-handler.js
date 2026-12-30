'use strict';

const cds = require('@sap/cds');
const { transitionStatus, assertPartnerActive, registerChildItemLock } = require('./workflow-helper');
const { getNextSequenceValue } = require('./sequence-helper');
const { sendEmail } = require('./email-helper');
const { toMinor, fromMinor, assertSameCurrency } = require('../lib/financial-engine');
const { lockRowForUpdate } = require('../lib/db-lock');

const LOCKED_CC_FIELDS = ['customer_ID', 'project_ID', 'startDate', 'endDate', 'totalValue', 'currency_code'];
const LOCKED_VC_FIELDS = ['vendor_ID', 'project_ID', 'startDate', 'endDate', 'valueLimit', 'currency_code'];

function nextDayIso(dateStr) {
    if (!dateStr) return dateStr;
    const d = new Date(`${String(dateStr).slice(0, 10)}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) return dateStr;
    d.setUTCDate(d.getUTCDate() + 1);
    return d.toISOString().slice(0, 10);
}

function assertValidDates(req, startDate, endDate, label = 'Contract') {
    if (!startDate || !endDate) return;
    if (String(endDate).slice(0, 10) < String(startDate).slice(0, 10)) {
        req.error(400, `${label} endDate (${endDate}) cannot be earlier than startDate (${startDate}).`);
    }
}

function registerContractsHandlers(srv) {
    const db = cds.entities('contractmanagement');
    const { CustomerContracts, VendorContracts } = srv.entities;
    const dbCC = db.CustomerContracts;
    const dbVC = db.VendorContracts;
    const dbVersions = db.ContractVersions;

    // ─── Helper to register lifecycle + field lock for either contract side ──
    function setupContract(srvEntity, dbEntity, contractType, prefix, valueField, lockedFields) {
        if (!srvEntity || !dbEntity) return;

        // Validate dates on CREATE / UPDATE
        srv.before(['CREATE', 'UPDATE', 'PATCH'], srvEntity, async (req) => {
            if (!req.data) return;
            const id = req.data.ID || req.params?.[0]?.ID || req.params?.[0];
            let startDate = req.data.startDate;
            let endDate = req.data.endDate;
            if ((startDate === undefined || endDate === undefined) && id) {
                const current = await SELECT.one.from(dbEntity).columns('startDate', 'endDate').where({ ID: id });
                if (current) {
                    if (startDate === undefined) startDate = current.startDate;
                    if (endDate === undefined) endDate = current.endDate;
                }
            }
            assertValidDates(req, startDate, endDate, contractType === 'CUSTOMER' ? 'Customer Contract' : 'Vendor Contract');
        });

        srv.before(['UPDATE', 'PATCH'], srvEntity, async (req) => {
            const id = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            if (!id || !req.data) return;

            const current = await SELECT.one.from(dbEntity).where({ ID: id });
            if (!current || !['SUBMITTED', 'APPROVED', 'ACTIVE', 'EXPIRED', 'TERMINATED'].includes(current.status_code)) return;

            for (const field of lockedFields) {
                if (Object.prototype.hasOwnProperty.call(req.data, field)) {
                    const incoming = req.data[field];
                    const existing = current[field];
                    const changed = (field === valueField)
                        ? Number(incoming) !== Number(existing)
                        : String(incoming ?? '') !== String(existing ?? '');
                    if (changed) {
                        return req.reject(
                            403,
                            `Cannot modify locked field '${field}' on ${current.status_code} contract. Use the amend action instead.`
                        );
                    }
                }
            }
        });

        srv.before('DELETE', srvEntity, async (req) => {
            const id = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            if (!id) return;
            const current = await SELECT.one.from(dbEntity).columns('ID', 'contractNumber', 'status_code').where({ ID: id });
            if (!current) return;
            if (current.status_code !== 'DRAFT') {
                return req.reject(
                    409,
                    `Cannot delete contract '${current.contractNumber || id}' in status '${current.status_code}'. Only DRAFT contracts can be deleted.`
                );
            }
            const poTable = contractType === 'CUSTOMER' ? db.CustomerPOs : db.VendorPOs;
            const poFK = contractType === 'CUSTOMER' ? 'customerContract_ID' : 'vendorContract_ID';
            if (poTable) {
                const linkedPO = await SELECT.one.from(poTable).columns('ID').where({ [poFK]: id });
                if (linkedPO) {
                    return req.reject(409, `Cannot delete contract '${current.contractNumber || id}' because Purchase Orders exist for it.`);
                }
            }
            const invTable = contractType === 'CUSTOMER' ? db.CustomerInvoices : db.VendorInvoices;
            const invFK = contractType === 'CUSTOMER' ? 'customerContract_ID' : 'vendorContract_ID';
            if (invTable) {
                const linkedInv = await SELECT.one.from(invTable).columns('ID').where({ [invFK]: id });
                if (linkedInv) {
                    return req.reject(409, `Cannot delete contract '${current.contractNumber || id}' because invoices or payments exist for it.`);
                }
            }
        });

        srv.on('submit', srvEntity, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity, entityName: srvEntity.name, id,
                allowedFrom: ['DRAFT'], toStatus: 'SUBMITTED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });

        srv.on('approve', srvEntity, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity, entityName: srvEntity.name, id,
                allowedFrom: ['SUBMITTED'], toStatus: 'APPROVED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });

        srv.on('activate', srvEntity, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity, entityName: srvEntity.name, id,
                allowedFrom: ['APPROVED'], toStatus: 'ACTIVE',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });

        srv.on('terminate', srvEntity, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity, entityName: srvEntity.name, id,
                allowedFrom: ['ACTIVE', 'APPROVED', 'SUBMITTED'], toStatus: 'TERMINATED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });

        async function handleRecallOrReject(req, actionLabel) {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, `Only Administrators can ${actionLabel} contracts.`);
            }
            const reason = String(req.data?.reason || '').trim();
            if (!reason) {
                return req.error(400, `A reason is required to ${actionLabel} a contract.`);
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbEntity, id);

            if (actionLabel === 'recall') {
                const poTbl = contractType === 'CUSTOMER' ? db.CustomerPOs : db.VendorPOs;
                const invTbl = contractType === 'CUSTOMER' ? db.CustomerInvoices : db.VendorInvoices;
                const fk = contractType === 'CUSTOMER' ? 'customerContract_ID' : 'vendorContract_ID';
                if (poTbl) {
                    const po = await SELECT.one.from(poTbl).columns('ID').where({ [fk]: id, status_code: { '!=': 'CANCELLED' } });
                    if (po) {
                        return req.reject(409, 'Cannot recall contract because Purchase Orders exist against it.');
                    }
                }
                if (invTbl) {
                    const inv = await SELECT.one.from(invTbl).columns('ID').where({ [fk]: id, status_code: { '!=': 'CANCELLED' } });
                    if (inv) {
                        return req.reject(409, 'Cannot recall contract because Invoices exist against it.');
                    }
                }
            }

            return transitionStatus({
                req,
                dbEntity,
                entityName: srvEntity.name,
                id,
                allowedFrom: ['SUBMITTED', 'APPROVED'],
                toStatus: 'DRAFT',
                allowedRoles: ['Admin'],
                reason: `[${actionLabel.toUpperCase()}] ${reason}`
            });
        }

        srv.on('recall', srvEntity, (req) => handleRecallOrReject(req, 'recall'));
        srv.on('reject', srvEntity, (req) => handleRecallOrReject(req, 'reject'));

        srv.on('amend', srvEntity, async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can amend contracts.');
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbEntity, id);
            const current = await SELECT.one.from(dbEntity).where({ ID: id });
            if (!current) return req.error(404, 'Contract not found.');
            if (current.status_code !== 'ACTIVE') {
                return req.reject(409, 'Only ACTIVE contracts can be amended.');
            }

            const patch = {};
            if (req.data?.newEndDate) {
                if (current.startDate && String(req.data.newEndDate).slice(0, 10) < String(current.startDate).slice(0, 10)) {
                    return req.error(400, `Amendment endDate (${req.data.newEndDate}) cannot be earlier than contract startDate (${current.startDate}).`);
                }
                patch.endDate = req.data.newEndDate;
            }
            if (req.data?.newTotalValue !== undefined && req.data?.newTotalValue !== null) {
                const newValMinor = toMinor(req.data.newTotalValue);
                if (newValMinor <= 0n) {
                    return req.error(400, 'Amendment total value must be greater than zero.');
                }

                // M7: Never allow amending contract value below already-allocated POs or already-billed invoices
                const poTbl = contractType === 'CUSTOMER' ? db.CustomerPOs : db.VendorPOs;
                const poItemTbl = contractType === 'CUSTOMER' ? db.CustomerPOItems : db.VendorPOItems;
                const poAmtField = contractType === 'CUSTOMER' ? 'allocatedAmount' : 'orderedAmount';
                const poFk = contractType === 'CUSTOMER' ? 'customerContract_ID' : 'vendorContract_ID';
                const invTbl = contractType === 'CUSTOMER' ? db.CustomerInvoices : db.VendorInvoices;

                let allocatedMinor = 0n;
                if (poTbl && poItemTbl) {
                    const poIds = (await SELECT.from(poTbl).columns('ID').where({ [poFk]: id, status_code: { '!=': 'CANCELLED' } })).map(p => p.ID);
                    if (poIds.length > 0) {
                        const poItems = await SELECT.from(poItemTbl).columns(poAmtField).where({ po_ID: { in: poIds } });
                        for (const it of poItems) allocatedMinor += toMinor(it[poAmtField] || 0);
                    }
                }
                if (newValMinor < allocatedMinor) {
                    return req.reject(409, `Cannot amend contract value to ${fromMinor(newValMinor)} below already allocated PO total of ${fromMinor(allocatedMinor)}.`);
                }

                let billedMinor = 0n;
                if (invTbl) {
                    const invs = await SELECT.from(invTbl).columns('totalAmount').where({ [poFk]: id, status_code: { '!=': 'CANCELLED' } });
                    for (const inv of invs) billedMinor += toMinor(inv.totalAmount || 0);
                }
                if (newValMinor < billedMinor) {
                    return req.reject(409, `Cannot amend contract value to ${fromMinor(newValMinor)} below already billed invoice total of ${fromMinor(billedMinor)}.`);
                }

                patch[valueField] = fromMinor(newValMinor);
            }

            const existingVersions = await SELECT.from(dbVersions)
                .columns('versionNumber')
                .where({ contractType, contractId: id });
            const nextVersion = existingVersions.reduce((m, v) => Math.max(m, v.versionNumber || 0), 0) + 1;

            await INSERT.into(dbVersions).entries({
                ID: cds.utils.uuid(),
                contractType,
                contractId: id,
                versionNumber: nextVersion,
                snapshotJson: JSON.stringify(current),
                reason: req.data?.reason || null,
                changedBy: req.user.id || 'system',
                changedAt: new Date().toISOString()
            });

            if (Object.keys(patch).length > 0) {
                await UPDATE(dbEntity).set(patch).where({ ID: id });
            }
            return await SELECT.one.from(dbEntity).where({ ID: id });
        });

        srv.on('renew', srvEntity, async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can renew contracts.');
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbEntity, id);
            const current = await SELECT.one.from(dbEntity).where({ ID: id });
            if (!current) return req.error(404, 'Contract not found.');
            if (!['ACTIVE', 'EXPIRED'].includes(current.status_code)) {
                return req.reject(409, 'Only ACTIVE or EXPIRED contracts can be renewed.');
            }

            const existingRenewalByRef = await SELECT.one.from(dbEntity).columns('ID', 'contractNumber').where({
                renewedFromContract_ID: id,
                status_code: { '!=': 'TERMINATED' }
            });
            if (existingRenewalByRef) {
                return req.reject(409, `Contract '${current.contractNumber}' has already been renewed (${existingRenewalByRef.contractNumber}).`);
            }
            if (current.contractNumber) {
                const existingRenewal = await SELECT.one.from(dbEntity).columns('ID', 'contractNumber').where({
                    description: { like: `%(Renewal of ${current.contractNumber})%` },
                    status_code: { '!=': 'TERMINATED' }
                });
                if (existingRenewal) {
                    return req.reject(409, `Contract '${current.contractNumber}' has already been renewed (${existingRenewal.contractNumber}).`);
                }
            }

            const newStartDate = req.data?.newStartDate || nextDayIso(current.endDate);
            const newEndDate = req.data?.newEndDate || newStartDate;
            if (String(newEndDate).slice(0, 10) < String(newStartDate).slice(0, 10)) {
                return req.error(400, `Renewal endDate (${newEndDate}) cannot be earlier than startDate (${newStartDate}).`);
            }
            const rawNewVal = contractType === 'VENDOR'
                ? (req.data?.newValueLimit ?? req.data?.newTotalValue)
                : req.data?.newTotalValue;
            if (rawNewVal !== undefined && rawNewVal !== null && toMinor(rawNewVal) <= 0n) {
                return req.error(400, 'Renewal total value must be greater than zero.');
            }

            const newNumber = await getNextSequenceValue(dbEntity, 'contractNumber', prefix);
            const newId = cds.utils.uuid();
            const headerValueMinor = rawNewVal !== undefined && rawNewVal !== null
                ? toMinor(rawNewVal)
                : toMinor(current[valueField] || 0);
            const entry = {
                ID: newId,
                contractNumber: newNumber,
                description: `${current.description || ''} (Renewal of ${current.contractNumber})`.trim(),
                project_ID: current.project_ID || null,
                startDate: newStartDate,
                endDate: newEndDate,
                [valueField]: fromMinor(headerValueMinor),
                currency_code: current.currency_code,
                renewedFromContract_ID: id,
                status_code: 'DRAFT'
            };
            if (contractType === 'CUSTOMER') entry.customer_ID = current.customer_ID;
            else entry.vendor_ID = current.vendor_ID;

            await INSERT.into(dbEntity).entries(entry);

            // Copy all contract line items with new IDs (consumed/billed figures start fresh at 0)
            const itemDbEntity = contractType === 'CUSTOMER' ? db.CustomerContractItems : db.VendorContractItems;
            const sourceItems = itemDbEntity
                ? await SELECT.from(itemDbEntity).where({ contract_ID: id }).orderBy('itemNumber')
                : [];
            let itemsSumMinor = 0n;
            if (sourceItems.length > 0) {
                const clonedItems = sourceItems.map((it) => {
                    itemsSumMinor += toMinor(it.targetValue || 0);
                    const cloned = {
                        ID: cds.utils.uuid(),
                        contract_ID: newId,
                        itemNumber: it.itemNumber,
                        description: it.description,
                        targetValue: it.targetValue,
                        currency_code: it.currency_code || current.currency_code
                    };
                    if (contractType === 'CUSTOMER') cloned.billingModel = it.billingModel;
                    return cloned;
                });
                await INSERT.into(itemDbEntity).entries(clonedItems);
            }

            if (sourceItems.length > 0 && headerValueMinor !== itemsSumMinor) {
                req.info(
                    `Renewal created (${newNumber}): contract header value (${fromMinor(headerValueMinor)} ${current.currency_code}) differs from the sum of copied items (${fromMinor(itemsSumMinor)} ${current.currency_code}).`
                );
            }
            return await SELECT.one.from(dbEntity).where({ ID: newId });
        });
    }

    setupContract(CustomerContracts, dbCC, 'CUSTOMER', 'CC', 'totalValue', LOCKED_CC_FIELDS);
    setupContract(VendorContracts, dbVC, 'VENDOR', 'VC', 'valueLimit', LOCKED_VC_FIELDS);

    // ─── PO workflow actions (approve / close) + contract limit enforcement ──
    const { CustomerPOs, VendorPOs, CustomerPOItems, VendorPOItems } = srv.entities;
    const dbCPO = db.CustomerPOs;
    const dbVPO = db.VendorPOs;
    const dbCPOI = db.CustomerPOItems;
    const dbVPOI = db.VendorPOItems;

    // Simple per-contract mutex to serialize concurrent PO limit checks
    const _limitLocks = new Map();
    async function withContractLock(key, fn) {
        const prev = _limitLocks.get(key) || Promise.resolve();
        let release;
        const next = new Promise(res => { release = res; });
        _limitLocks.set(key, prev.then(() => next));
        await prev;
        try {
            return await fn();
        } finally {
            release();
            if (_limitLocks.get(key) === next) _limitLocks.delete(key);
        }
    }

    function setupPO(srvPO, dbPO, entityLabel) {
        if (!srvPO || !dbPO) return;
        srv.on('approve', srvPO, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity: dbPO, entityName: entityLabel, id,
                allowedFrom: ['DRAFT'], toStatus: 'APPROVED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });
        srv.on('close', srvPO, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity: dbPO, entityName: entityLabel, id,
                allowedFrom: ['APPROVED', 'DRAFT'], toStatus: 'CLOSED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });
    }
    setupPO(CustomerPOs, dbCPO, 'CustomerPOs');
    setupPO(VendorPOs, dbVPO, 'VendorPOs');

    registerChildItemLock(srv, {
        entity: srv.entities.CustomerContractItems, dbEntity: db.CustomerContractItems,
        parentDbEntity: dbCC, fkField: 'contract_ID', editableStatuses: ['DRAFT'],
        label: 'Customer Contract Item', parentLabel: 'Customer Contract'
    });
    registerChildItemLock(srv, {
        entity: srv.entities.VendorContractItems, dbEntity: db.VendorContractItems,
        parentDbEntity: dbVC, fkField: 'contract_ID', editableStatuses: ['DRAFT'],
        label: 'Vendor Contract Item', parentLabel: 'Vendor Contract'
    });
    registerChildItemLock(srv, {
        entity: CustomerPOItems, dbEntity: dbCPOI,
        parentDbEntity: dbCPO, fkField: 'po_ID', editableStatuses: ['DRAFT'],
        label: 'Customer PO Item', parentLabel: 'Customer PO'
    });
    registerChildItemLock(srv, {
        entity: VendorPOItems, dbEntity: dbVPOI,
        parentDbEntity: dbVPO, fkField: 'po_ID', editableStatuses: ['DRAFT'],
        label: 'Vendor PO Item', parentLabel: 'Vendor PO'
    });

    if (CustomerPOItems && dbCPOI) {
        srv.before(['CREATE', 'UPDATE', 'PATCH'], CustomerPOItems, async (req) => {
            const itemId = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            let poId = req.data?.po_ID;
            let rawAmt = req.data?.allocatedAmount;
            let itemCurrency = req.data?.currency_code;

            if (itemId && (poId === undefined || rawAmt === undefined || itemCurrency === undefined)) {
                const existingItem = await SELECT.one.from(dbCPOI).where({ ID: itemId });
                if (existingItem) {
                    if (poId === undefined) poId = existingItem.po_ID;
                    if (rawAmt === undefined) rawAmt = existingItem.allocatedAmount;
                    if (itemCurrency === undefined) itemCurrency = existingItem.currency_code;
                }
            }
            if (rawAmt === undefined || rawAmt === null) return;
            const amtMinor = toMinor(rawAmt);
            if (amtMinor <= 0n) {
                return req.error(400, 'Customer PO item allocatedAmount must be greater than zero.');
            }
            if (!poId) return;
            const po = await SELECT.one.from(dbCPO).where({ ID: poId });
            if (!po || !po.customerContract_ID) return;
            await withContractLock(`cc:${po.customerContract_ID}`, async () => {
                await lockRowForUpdate(dbCC, po.customerContract_ID);
                const cc = await SELECT.one.from(dbCC).where({ ID: po.customerContract_ID });
                if (!cc || cc.totalValue == null) return;
                assertSameCurrency(cc.currency_code, itemCurrency, 'Customer PO Item currency');
                const siblingPOs = await SELECT.from(dbCPO).columns('ID').where({ customerContract_ID: cc.ID });
                const poIds = siblingPOs.map(p => p.ID);
                const activeRows = poIds.length > 0
                    ? await SELECT.from(dbCPOI).columns('ID', 'allocatedAmount').where({ po_ID: { in: poIds } })
                    : [];
                const merged = new Map();
                for (const r of activeRows) merged.set(r.ID, toMinor(r.allocatedAmount || 0));
                if (itemId) merged.delete(itemId);
                let totalMinor = amtMinor;
                for (const v of merged.values()) totalMinor += v;
                const limitMinor = toMinor(cc.totalValue);
                if (totalMinor > limitMinor) {
                    req.error(400, `PO allocations (${fromMinor(totalMinor)}) exceed Customer Contract limit (${fromMinor(limitMinor)}).`);
                }
            });
        });
    }

    if (VendorPOItems && dbVPOI) {
        srv.before(['CREATE', 'UPDATE', 'PATCH'], VendorPOItems, async (req) => {
            const itemId = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            let poId = req.data?.po_ID;
            let rawAmt = req.data?.orderedAmount;
            let itemCurrency = req.data?.currency_code;

            if (itemId && (poId === undefined || rawAmt === undefined || itemCurrency === undefined)) {
                const existingItem = await SELECT.one.from(dbVPOI).where({ ID: itemId });
                if (existingItem) {
                    if (poId === undefined) poId = existingItem.po_ID;
                    if (rawAmt === undefined) rawAmt = existingItem.orderedAmount;
                    if (itemCurrency === undefined) itemCurrency = existingItem.currency_code;
                }
            }
            if (rawAmt === undefined || rawAmt === null) return;
            const amtMinor = toMinor(rawAmt);
            if (amtMinor <= 0n) {
                return req.error(400, 'Vendor PO item orderedAmount must be greater than zero.');
            }
            if (!poId) return;
            const po = await SELECT.one.from(dbVPO).where({ ID: poId });
            if (!po || !po.vendorContract_ID) return;
            await withContractLock(`vc:${po.vendorContract_ID}`, async () => {
                await lockRowForUpdate(dbVC, po.vendorContract_ID);
                const vc = await SELECT.one.from(dbVC).where({ ID: po.vendorContract_ID });
                if (!vc || vc.valueLimit == null) return;
                assertSameCurrency(vc.currency_code, itemCurrency, 'Vendor PO Item currency');
                const siblingPOs = await SELECT.from(dbVPO).columns('ID').where({ vendorContract_ID: vc.ID });
                const poIds = siblingPOs.map(p => p.ID);
                const existing = poIds.length > 0
                    ? await SELECT.from(dbVPOI).columns('ID', 'orderedAmount').where({ po_ID: { in: poIds } })
                    : [];
                let totalMinor = amtMinor;
                for (const i of existing) {
                    if (i.ID !== itemId) totalMinor += toMinor(i.orderedAmount || 0);
                }
                const limitMinor = toMinor(vc.valueLimit);
                if (totalMinor > limitMinor) {
                    req.error(400, `PO allocations (${fromMinor(totalMinor)}) exceed Vendor Contract limit (${fromMinor(limitMinor)}).`);
                }
            });
        });
    }

    // ─── Block new contracts & POs for BLOCKED/INACTIVE partners ─────────────
    if (CustomerContracts) {
        srv.before('CREATE', CustomerContracts, (req) => assertPartnerActive(req, req.data?.customer_ID, 'Customer Contract'));
    }
    if (VendorContracts) {
        srv.before('CREATE', VendorContracts, (req) => assertPartnerActive(req, req.data?.vendor_ID, 'Vendor Contract'));
    }
    if (CustomerPOs) {
        srv.before('CREATE', CustomerPOs, async (req) => {
            if (!req.data?.customerContract_ID) return;
            const cc = await SELECT.one.from(dbCC).columns('customer_ID').where({ ID: req.data.customerContract_ID });
            if (cc) return assertPartnerActive(req, cc.customer_ID, 'Customer PO');
        });
    }
    if (VendorPOs) {
        srv.before('CREATE', VendorPOs, async (req) => {
            if (!req.data?.vendorContract_ID) return;
            const vc = await SELECT.one.from(dbVC).columns('vendor_ID').where({ ID: req.data.vendorContract_ID });
            if (vc) return assertPartnerActive(req, vc.vendor_ID, 'Vendor PO');
        });
    }

    // ─── Auto-expire overdue ACTIVE contracts ────────────────────────────────
    srv.on('expireOverdueContracts', async (req) => {
        const { expireOverdueContractsJob } = require('./daily-jobs');
        const { expiredCount } = await expireOverdueContractsJob({
            changedBy: req.user?.id || 'admin',
            reasonPrefix: 'Auto-expired past endDate'
        });
        return { expiredCount };
    });

    // ─── Contract expiry email reminders (60, 30, 7 days, sent once each) ────
    srv.on('sendExpiryReminders', async () => {
        const { sendExpiryRemindersJob } = require('./daily-jobs');
        const { sentCount } = await sendExpiryRemindersJob();
        return { sentCount };
    });
}

module.exports = { registerContractsHandlers };
