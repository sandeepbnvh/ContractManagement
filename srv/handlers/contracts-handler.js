'use strict';

const cds = require('@sap/cds');
const { transitionStatus, assertPartnerActive } = require('./workflow-helper');
const { getNextSequenceValue } = require('./sequence-helper');
const { sendEmail } = require('./email-helper');

const LOCKED_CC_FIELDS = ['customer_ID', 'project_ID', 'startDate', 'endDate', 'totalValue', 'currency_code'];
const LOCKED_VC_FIELDS = ['vendor_ID', 'project_ID', 'startDate', 'endDate', 'valueLimit', 'currency_code'];

function registerContractsHandlers(srv) {
    const db = cds.entities('contractmanagement');
    const { CustomerContracts, VendorContracts } = srv.entities;
    const dbCC = db.CustomerContracts;
    const dbVC = db.VendorContracts;
    const dbVersions = db.ContractVersions;

    // ─── Helper to register lifecycle + field lock for either contract side ──
    function setupContract(srvEntity, dbEntity, contractType, prefix, valueField, lockedFields) {
        if (!srvEntity || !dbEntity) return;

        // Lock key fields once ACTIVE / EXPIRED / TERMINATED (active & drafts)
        const targets = [srvEntity];
        if (srvEntity.drafts) targets.push(srvEntity.drafts);

        srv.before(['UPDATE', 'PATCH'], targets, async (req) => {
            const id = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            if (!id || !req.data) return;

            const current = await SELECT.one.from(dbEntity).where({ ID: id });
            if (!current || !['ACTIVE', 'EXPIRED', 'TERMINATED'].includes(current.status_code)) return;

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
            const current = await SELECT.one.from(dbEntity).where({ ID: id });
            if (!current) return req.error(404, 'Contract not found.');
            if (current.status_code !== 'ACTIVE') {
                return req.reject(409, 'Only ACTIVE contracts can be amended.');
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

            const patch = {};
            if (req.data?.newEndDate) patch.endDate = req.data.newEndDate;
            if (req.data?.newTotalValue !== undefined && req.data?.newTotalValue !== null) {
                patch[valueField] = req.data.newTotalValue;
            }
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
            const current = await SELECT.one.from(dbEntity).where({ ID: id });
            if (!current) return req.error(404, 'Contract not found.');
            if (!['ACTIVE', 'EXPIRED'].includes(current.status_code)) {
                return req.reject(409, 'Only ACTIVE or EXPIRED contracts can be renewed.');
            }

            const newNumber = await getNextSequenceValue(dbEntity, 'contractNumber', prefix);
            const newId = cds.utils.uuid();
            const entry = {
                ID: newId,
                contractNumber: newNumber,
                description: `${current.description || ''} (Renewal of ${current.contractNumber})`.trim(),
                project_ID: current.project_ID || null,
                startDate: req.data?.newStartDate || current.endDate,
                endDate: req.data?.newEndDate || current.endDate,
                [valueField]: req.data?.newTotalValue !== undefined && req.data?.newTotalValue !== null
                    ? req.data.newTotalValue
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

    if (CustomerPOItems && dbCPOI) {
        const cpoiTargets = [CustomerPOItems];
        if (CustomerPOItems.drafts) cpoiTargets.push(CustomerPOItems.drafts);
        srv.before(['CREATE', 'UPDATE'], cpoiTargets, async (req) => {
            const poId = req.data?.po_ID;
            const amt = Number(req.data?.allocatedAmount || 0);
            if (!poId || !amt) return;
            const po = await SELECT.one.from(dbCPO).where({ ID: poId });
            if (!po || !po.customerContract_ID) return;
            await withContractLock(`cc:${po.customerContract_ID}`, async () => {
                const cc = await SELECT.one.from(dbCC).where({ ID: po.customerContract_ID });
                if (!cc || cc.totalValue == null) return;
                const siblingPOs = await SELECT.from(dbCPO).columns('ID').where({ customerContract_ID: cc.ID });
                const poIds = siblingPOs.map(p => p.ID);
                const isDraftTarget = req.target && CustomerPOItems.drafts && req.target.name === CustomerPOItems.drafts.name;
                const activeRows = poIds.length > 0
                    ? await SELECT.from(dbCPOI).columns('ID', 'allocatedAmount').where({ po_ID: { in: poIds } })
                    : [];
                const merged = new Map();
                for (const r of activeRows) merged.set(r.ID, Number(r.allocatedAmount || 0));
                if (isDraftTarget && poIds.length > 0) {
                    const draftRows = await SELECT.from(CustomerPOItems.drafts).columns('ID', 'allocatedAmount').where({ po_ID: { in: poIds } });
                    for (const r of draftRows) merged.set(r.ID, Number(r.allocatedAmount || 0));
                }
                if (req.data.ID) merged.delete(req.data.ID);
                let total = amt;
                for (const v of merged.values()) total += v;
                if (total > Number(cc.totalValue)) {
                    req.error(400, `PO allocations (${total}) exceed Customer Contract limit (${cc.totalValue}).`);
                }
            });
        });
    }

    if (VendorPOItems && dbVPOI) {
        const vpoiTargets = [VendorPOItems];
        if (VendorPOItems.drafts) vpoiTargets.push(VendorPOItems.drafts);
        srv.before(['CREATE', 'UPDATE'], vpoiTargets, async (req) => {
            const poId = req.data?.po_ID;
            const amt = Number(req.data?.orderedAmount || 0);
            if (!poId || !amt) return;
            const po = await SELECT.one.from(dbVPO).where({ ID: poId });
            if (!po || !po.vendorContract_ID) return;
            await withContractLock(`vc:${po.vendorContract_ID}`, async () => {
                const vc = await SELECT.one.from(dbVC).where({ ID: po.vendorContract_ID });
                if (!vc || vc.valueLimit == null) return;
                const siblingPOs = await SELECT.from(dbVPO).columns('ID').where({ vendorContract_ID: vc.ID });
                const poIds = siblingPOs.map(p => p.ID);
                const existing = poIds.length > 0
                    ? await SELECT.from(dbVPOI).columns('ID', 'orderedAmount').where({ po_ID: { in: poIds } })
                    : [];
                const total = existing
                    .filter(i => i.ID !== req.data.ID)
                    .reduce((s, i) => s + Number(i.orderedAmount || 0), 0) + amt;
                if (total > Number(vc.valueLimit)) {
                    req.error(400, `PO allocations (${total}) exceed Vendor Contract limit (${vc.valueLimit}).`);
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
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can expire contracts.');
        }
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
        if (!req.user || !req.user.is('Admin')) {
            return req.reject(403, 'Only Administrators can send expiry reminders.');
        }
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
