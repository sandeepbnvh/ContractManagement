'use strict';

const cds = require('@sap/cds');
const { transitionStatus } = require('./workflow-helper');
const { getNextSequenceValue } = require('./sequence-helper');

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
}

module.exports = { registerContractsHandlers };
