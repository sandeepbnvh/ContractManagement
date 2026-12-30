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
            if (req.data?.newTotalValue !== undefined && req.data?.newTotalValue !== null && toMinor(req.data.newTotalValue) <= 0n) {
                return req.error(400, 'Renewal total value must be greater than zero.');
            }

            const newNumber = await getNextSequenceValue(dbEntity, 'contractNumber', prefix);
            const newId = cds.utils.uuid();
            const entry = {
                ID: newId,
                contractNumber: newNumber,
                description: `${current.description || ''} (Renewal of ${current.contractNumber})`.trim(),
                project_ID: current.project_ID || null,
                startDate: newStartDate,
                endDate: newEndDate,
                [valueField]: req.data?.newTotalValue !== undefined && req.data?.newTotalValue !== null
                    ? fromMinor(toMinor(req.data.newTotalValue))
                    : current[valueField],
                currency_code: current.currency_code,
                status_code: 'DRAFT'
            };
            if (contractType === 'CUSTOMER') entry.customer_ID = current.customer_ID;
            else entry.vendor_ID = current.vendor_ID;

            await INSERT.into(dbEntity).entries(entry);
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
        const today = new Date().toISOString().slice(0, 10);
        let expiredCount = 0;

        for (const [entityName, dbEntity] of [['CustomerContracts', dbCC], ['VendorContracts', dbVC]]) {
            const overdue = await SELECT.from(dbEntity)
                .columns('ID')
                .where({ status_code: 'ACTIVE', endDate: { '<': today } });
            for (const row of overdue) {
                await transitionStatus({
                    req,
                    dbEntity,
                    entityName,
                    id: row.ID,
                    allowedFrom: ['ACTIVE'],
                    toStatus: 'EXPIRED',
                    allowedRoles: ['Admin'],
                    reason: 'Auto-expired past endDate'
                });
                expiredCount++;
            }
        }
        return { expiredCount };
    });

    // ─── Contract expiry email reminders (60, 30, 7 days, sent once each) ────
    srv.on('sendExpiryReminders', async (req) => {
        const dbReminders = db.ContractExpiryReminders;
        const dbBP = db.BusinessPartners;
        const dbUsers = db.Users;
        const adminUsers = await SELECT.from(dbUsers).columns('email').where({ userType_code: 'ADMIN', isDisabled: { '!=': true } });
        const fallbackEmail = (adminUsers[0] && adminUsers[0].email) || 'admin@localhost';
        const windows = [60, 30, 7];
        const todayMs = new Date(new Date().toISOString().slice(0, 10)).getTime();
        let sentCount = 0;

        for (const [contractType, dbEntity, bpField] of [
            ['CUSTOMER', dbCC, 'customer_ID'],
            ['VENDOR', dbVC, 'vendor_ID']
        ]) {
            const active = await SELECT.from(dbEntity).where({ status_code: 'ACTIVE' });
            for (const c of active) {
                if (!c.endDate) continue;
                const daysLeft = Math.ceil((new Date(c.endDate).getTime() - todayMs) / (24 * 60 * 60 * 1000));
                if (daysLeft < 0) continue;

                // Pick the tightest matching threshold (7, else 30, else 60)
                const matchedWindow = windows.slice().sort((a, b) => a - b).find(w => daysLeft <= w);
                if (!matchedWindow) continue;

                const already = await SELECT.one.from(dbReminders).columns('ID').where({
                    contractType, contractId: c.ID, daysBefore: matchedWindow
                });
                if (already) continue;

                const bp = c[bpField] ? await SELECT.one.from(dbBP).columns('name', 'email').where({ ID: c[bpField] }) : null;
                const sentTo = (bp && bp.email) || fallbackEmail;

                try {
                    await sendEmail({
                        to: sentTo,
                        subject: `Contract ${c.contractNumber} expires in ${daysLeft} days`,
                        template: 'contract-expiry-reminder',
                        text: `Reminder: ${contractType} contract ${c.contractNumber} expires on ${c.endDate} (${daysLeft} days remaining).`
                    });
                } catch {
                    continue;
                }

                try {
                    await INSERT.into(dbReminders).entries({
                        ID: cds.utils.uuid(),
                        contractType,
                        contractId: c.ID,
                        daysBefore: matchedWindow,
                        sentTo,
                        sentAt: new Date().toISOString()
                    });
                    sentCount++;
                } catch {
                    // Already recorded by another instance
                }
            }
        }
        return { sentCount };
    });
}

module.exports = { registerContractsHandlers };
