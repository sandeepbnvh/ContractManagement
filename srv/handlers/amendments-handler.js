'use strict';

const cds = require('@sap/cds');
const { toMinor, fromMinor } = require('../lib/financial-engine');
const { lockRowForUpdate } = require('../lib/db-lock');

async function computeContractUsage(db, contractType, contractId) {
    const poTbl = contractType === 'CUSTOMER' ? db.CustomerPOs : db.VendorPOs;
    const poItemTbl = contractType === 'CUSTOMER' ? db.CustomerPOItems : db.VendorPOItems;
    const poAmtField = contractType === 'CUSTOMER' ? 'allocatedAmount' : 'orderedAmount';
    const fk = contractType === 'CUSTOMER' ? 'customerContract_ID' : 'vendorContract_ID';
    const invTbl = contractType === 'CUSTOMER' ? db.CustomerInvoices : db.VendorInvoices;

    let allocatedMinor = 0n;
    if (poTbl && poItemTbl) {
        const poIds = (await SELECT.from(poTbl).columns('ID').where({ [fk]: contractId, status_code: { '!=': 'CANCELLED' } })).map(p => p.ID);
        if (poIds.length > 0) {
            const poItems = await SELECT.from(poItemTbl).columns(poAmtField).where({ po_ID: { in: poIds } });
            for (const it of poItems) allocatedMinor += toMinor(it[poAmtField] || 0);
        }
    }

    let billedMinor = 0n;
    if (invTbl) {
        const invs = await SELECT.from(invTbl).columns('totalAmount').where({ [fk]: contractId, status_code: { '!=': 'CANCELLED' } });
        for (const inv of invs) billedMinor += toMinor(inv.totalAmount || 0);
    }

    return {
        allocatedMinor,
        billedMinor,
        minContractMinor: allocatedMinor > billedMinor ? allocatedMinor : billedMinor
    };
}

async function computeItemUsage(db, contractType, sourceItemId) {
    if (!sourceItemId) {
        return { poCount: 0, invCount: 0, poAllocatedMinor: 0n, invoicedMinor: 0n, minRequiredMinor: 0n };
    }

    const poTbl = contractType === 'CUSTOMER' ? db.CustomerPOs : db.VendorPOs;
    const poItemTbl = contractType === 'CUSTOMER' ? db.CustomerPOItems : db.VendorPOItems;
    const poItemFk = contractType === 'CUSTOMER' ? 'contractItem_ID' : 'vendorContractItem_ID';
    const poAmtField = contractType === 'CUSTOMER' ? 'allocatedAmount' : 'orderedAmount';

    let poCount = 0;
    let poAllocatedMinor = 0n;
    const poItemIds = [];
    if (poTbl && poItemTbl) {
        const pItems = await SELECT.from(poItemTbl).columns('ID', 'po_ID', poAmtField).where({ [poItemFk]: sourceItemId });
        if (pItems.length > 0) {
            const poIds = [...new Set(pItems.map(p => p.po_ID).filter(Boolean))];
            const activePos = poIds.length
                ? await SELECT.from(poTbl).columns('ID').where({ ID: { in: poIds }, status_code: { '!=': 'CANCELLED' } })
                : [];
            const activePoSet = new Set(activePos.map(p => p.ID));
            for (const pi of pItems) {
                if (activePoSet.has(pi.po_ID)) {
                    poCount++;
                    poAllocatedMinor += toMinor(pi[poAmtField] || 0);
                    poItemIds.push(pi.ID);
                }
            }
        }
    }

    let invCount = 0;
    let invoicedMinor = 0n;
    if (contractType === 'CUSTOMER' && db.CustomerInvoices && db.CustomerInvoiceItems) {
        const iItems = await SELECT.from(db.CustomerInvoiceItems)
            .columns('invoice_ID', 'lineTotal', 'amount')
            .where({ customerContractItem_ID: sourceItemId });
        if (iItems.length > 0) {
            const invIds = [...new Set(iItems.map(i => i.invoice_ID).filter(Boolean))];
            const activeInvs = invIds.length
                ? await SELECT.from(db.CustomerInvoices).columns('ID').where({ ID: { in: invIds }, status_code: { '!=': 'CANCELLED' } })
                : [];
            const activeInvSet = new Set(activeInvs.map(i => i.ID));
            for (const ii of iItems) {
                if (activeInvSet.has(ii.invoice_ID)) {
                    invCount++;
                    invoicedMinor += toMinor(ii.lineTotal ?? ii.amount ?? 0);
                }
            }
        }
    } else if (contractType === 'VENDOR' && poItemIds.length > 0 && db.VendorInvoices && db.VendorInvoiceItems) {
        const vItems = await SELECT.from(db.VendorInvoiceItems)
            .columns('invoice_ID', 'lineTotal', 'amount')
            .where({ vendorPOItem_ID: { in: poItemIds } });
        if (vItems.length > 0) {
            const invIds = [...new Set(vItems.map(i => i.invoice_ID).filter(Boolean))];
            const activeInvs = invIds.length
                ? await SELECT.from(db.VendorInvoices).columns('ID').where({ ID: { in: invIds }, status_code: { '!=': 'CANCELLED' } })
                : [];
            const activeInvSet = new Set(activeInvs.map(i => i.ID));
            for (const vi of vItems) {
                if (activeInvSet.has(vi.invoice_ID)) {
                    invCount++;
                    invoicedMinor += toMinor(vi.lineTotal ?? vi.amount ?? 0);
                }
            }
        }
    }

    const minRequiredMinor = poAllocatedMinor > invoicedMinor ? poAllocatedMinor : invoicedMinor;
    return { poCount, invCount, poAllocatedMinor, invoicedMinor, minRequiredMinor };
}

async function validateAmendmentConsistency(req, db, amd, items, contract) {
    const proposedMinor = toMinor(amd.proposedValue || 0);
    if (proposedMinor <= 0n) {
        req.error(400, 'Amendment proposed value must be greater than zero.');
        return false;
    }
    if (contract.startDate && amd.effectiveDate && String(amd.effectiveDate).slice(0, 10) < String(contract.startDate).slice(0, 10)) {
        req.error(400, `Amendment effectiveDate (${amd.effectiveDate}) cannot be earlier than contract startDate (${contract.startDate}).`);
        return false;
    }
    if (contract.startDate && amd.proposedEndDate && String(amd.proposedEndDate).slice(0, 10) < String(contract.startDate).slice(0, 10)) {
        req.error(400, `Amendment endDate (${amd.proposedEndDate}) cannot be earlier than contract startDate (${contract.startDate}).`);
        return false;
    }

    const usage = await computeContractUsage(db, amd.contractType, amd.contractId);
    if (proposedMinor < usage.allocatedMinor) {
        req.reject(409, `Cannot amend contract value to ${fromMinor(proposedMinor)} below already allocated PO total of ${fromMinor(usage.allocatedMinor)}.`);
        return false;
    }
    if (proposedMinor < usage.billedMinor) {
        req.reject(409, `Cannot amend contract value to ${fromMinor(proposedMinor)} below already billed invoice total of ${fromMinor(usage.billedMinor)}.`);
        return false;
    }

    let activeItemsSumMinor = 0n;
    for (const it of items) {
        const actionType = it.actionType || 'UNCHANGED';
        if (actionType === 'REMOVE') {
            if (it.sourceItemId) {
                const iUsage = await computeItemUsage(db, amd.contractType, it.sourceItemId);
                if (iUsage.poCount > 0 || iUsage.invCount > 0) {
                    req.reject(409, `Cannot remove contract item '${it.itemNumber || it.sourceItemId}' because POs or invoices reference it.`);
                    return false;
                }
            }
            continue;
        }
        const itemMinor = toMinor(it.targetValue || 0);
        if (itemMinor < 0n) {
            req.error(400, `Item '${it.itemNumber || it.description}' targetValue cannot be negative.`);
            return false;
        }
        if (it.sourceItemId) {
            const iUsage = await computeItemUsage(db, amd.contractType, it.sourceItemId);
            if (itemMinor < iUsage.minRequiredMinor) {
                req.reject(409, `Cannot reduce item '${it.itemNumber || it.sourceItemId}' to ${fromMinor(itemMinor)} below used PO/invoiced amount ${fromMinor(iUsage.minRequiredMinor)}.`);
                return false;
            }
        }
        activeItemsSumMinor += itemMinor;
    }

    if (proposedMinor < activeItemsSumMinor) {
        req.error(400, `Amendment header value (${fromMinor(proposedMinor)}) must be greater than or equal to the sum of active items (${fromMinor(activeItemsSumMinor)}).`);
        return false;
    }
    return true;
}

async function createAmendmentDraft({ req, db, dbEntity, contractType, valueField, id }) {
    if (!req.user || !req.user.is('Admin')) {
        return req.reject(403, 'Only Administrators can amend contracts.');
    }
    const effectiveDate = req.data?.effectiveDate;
    const reason = String(req.data?.reason || '').trim();
    if (!effectiveDate) {
        return req.error(400, 'An effectiveDate is required to create a contract amendment.');
    }
    if (!reason) {
        return req.error(400, 'A reason is required to create a contract amendment.');
    }

    await lockRowForUpdate(dbEntity, id);
    const current = await SELECT.one.from(dbEntity).where({ ID: id });
    if (!current) return req.error(404, 'Contract not found.');
    if (current.status_code !== 'ACTIVE') {
        return req.reject(409, 'Only ACTIVE contracts can be amended.');
    }

    const { ContractAmendments, ContractAmendmentItems } = db;
    const existingOpen = await SELECT.one.from(ContractAmendments).columns('ID', 'amendmentNumber', 'status_code').where({
        contractType,
        contractId: id,
        status_code: { in: ['DRAFT', 'SUBMITTED', 'APPROVED'] }
    });
    if (existingOpen) {
        return req.reject(409, `Contract already has an open amendment (${existingOpen.amendmentNumber || existingOpen.ID}) in status '${existingOpen.status_code}'.`);
    }

    const existingAmds = await SELECT.from(ContractAmendments).columns('versionNumber').where({ contractType, contractId: id });
    const nextVersion = existingAmds.reduce((m, v) => Math.max(m, v.versionNumber || 0), 0) + 1;

    const rawNewVal = contractType === 'VENDOR'
        ? (req.data?.newValueLimit ?? req.data?.newTotalValue)
        : req.data?.newTotalValue;
    const proposedValue = rawNewVal !== undefined && rawNewVal !== null
        ? fromMinor(toMinor(rawNewVal))
        : current[valueField];
    const proposedEndDate = req.data?.newEndDate || current.endDate;
    const proposedDescription = req.data?.newDescription !== undefined ? req.data.newDescription : current.description;

    const itemDbEntity = contractType === 'CUSTOMER' ? db.CustomerContractItems : db.VendorContractItems;
    const sourceItems = itemDbEntity
        ? await SELECT.from(itemDbEntity).where({ contract_ID: id }).orderBy('itemNumber')
        : [];

    const amdId = cds.utils.uuid();
    const amdNumber = `${current.contractNumber || id}-AMD-${String(nextVersion).padStart(2, '0')}`;
    const amdRecord = {
        ID: amdId,
        contractType,
        contractId: id,
        amendmentNumber: amdNumber,
        versionNumber: nextVersion,
        status_code: 'DRAFT',
        effectiveDate,
        proposedEndDate,
        proposedValue,
        proposedDescription,
        currency_code: current.currency_code,
        reason
    };

    const clonedAmdItems = sourceItems.map((it) => ({
        ID: cds.utils.uuid(),
        amendment_ID: amdId,
        sourceItemId: it.ID,
        actionType: 'UNCHANGED',
        itemNumber: it.itemNumber,
        description: it.description,
        billingModel: contractType === 'CUSTOMER' ? it.billingModel : null,
        targetValue: it.targetValue,
        currency_code: it.currency_code || current.currency_code
    }));

    const valid = await validateAmendmentConsistency(req, db, amdRecord, clonedAmdItems, current);
    if (!valid) return;

    await INSERT.into(ContractAmendments).entries(amdRecord);
    if (clonedAmdItems.length > 0) {
        await INSERT.into(ContractAmendmentItems).entries(clonedAmdItems);
    }
    return await SELECT.one.from(ContractAmendments).where({ ID: amdId });
}

function registerAmendmentsHandlers(srv) {
    const db = cds.entities('contractmanagement');
    const { ContractAmendments, ContractAmendmentItems } = srv.entities;
    const dbAmd = db.ContractAmendments;
    const dbAmdItems = db.ContractAmendmentItems;

    if (ContractAmendments && dbAmd) {
        srv.before(['UPDATE', 'PATCH', 'DELETE'], ContractAmendments, async (req) => {
            const id = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            if (!id) return;
            const current = await SELECT.one.from(dbAmd).columns('ID', 'status_code').where({ ID: id });
            if (current && current.status_code !== 'DRAFT') {
                return req.reject(403, `Cannot modify or delete Contract Amendment in status '${current.status_code}'.`);
            }
        });
    }

    if (ContractAmendmentItems && dbAmdItems && dbAmd) {
        srv.before(['CREATE', 'UPDATE', 'PATCH', 'DELETE'], ContractAmendmentItems, async (req) => {
            let amdId = req.data?.amendment_ID;
            let existingItem = null;
            const itemId = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
            if (itemId) {
                existingItem = await SELECT.one.from(dbAmdItems).where({ ID: itemId });
                if (existingItem && !amdId) amdId = existingItem.amendment_ID;
            }
            if (!amdId) return;

            const amd = await SELECT.one.from(dbAmd).where({ ID: amdId });
            if (!amd) return req.error(404, 'Parent Contract Amendment not found.');
            if (amd.status_code !== 'DRAFT') {
                return req.reject(403, `Cannot modify Contract Amendment Items when amendment is '${amd.status_code}'.`);
            }

            if (req.event !== 'DELETE') {
                const merged = { ...(existingItem || {}), ...req.data };
                const actionType = merged.actionType || 'UNCHANGED';
                const sourceItemId = merged.sourceItemId;
                if (sourceItemId && actionType === 'REMOVE') {
                    const usage = await computeItemUsage(db, amd.contractType, sourceItemId);
                    if (usage.poCount > 0 || usage.invCount > 0) {
                        return req.reject(409, `Cannot remove contract item '${merged.itemNumber || sourceItemId}' because POs or invoices reference it.`);
                    }
                }
                if (sourceItemId && actionType !== 'REMOVE' && merged.targetValue !== undefined && merged.targetValue !== null) {
                    const usage = await computeItemUsage(db, amd.contractType, sourceItemId);
                    const newMinor = toMinor(merged.targetValue);
                    if (newMinor < usage.minRequiredMinor) {
                        return req.reject(409, `Cannot reduce item '${merged.itemNumber || sourceItemId}' below used PO/invoiced amount ${fromMinor(usage.minRequiredMinor)}.`);
                    }
                }
            }
        });
    }

    if (ContractAmendments && dbAmd) {
        srv.on('submit', ContractAmendments, async (req) => {
            if (!req.user || !req.user.is('Admin')) return req.reject(403, 'Only Administrators can submit amendments.');
            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbAmd, id);
            const amd = await SELECT.one.from(dbAmd).where({ ID: id });
            if (!amd) return req.error(404, 'Contract Amendment not found.');
            if (amd.status_code !== 'DRAFT') return req.reject(409, `Cannot submit amendment from status '${amd.status_code}'.`);

            const liveTbl = amd.contractType === 'CUSTOMER' ? db.CustomerContracts : db.VendorContracts;
            const contract = await SELECT.one.from(liveTbl).where({ ID: amd.contractId });
            if (!contract || contract.status_code !== 'ACTIVE') {
                return req.reject(409, 'Parent contract must be ACTIVE to submit an amendment.');
            }
            const amdItems = await SELECT.from(dbAmdItems).where({ amendment_ID: id });
            const valid = await validateAmendmentConsistency(req, db, amd, amdItems, contract);
            if (!valid) return;

            const nowIso = new Date().toISOString();
            await UPDATE(dbAmd).set({
                status_code: 'SUBMITTED',
                submittedBy: req.user.id || 'system',
                submittedAt: nowIso
            }).where({ ID: id, status_code: 'DRAFT' });

            if (db.StatusHistory) {
                await INSERT.into(db.StatusHistory).entries({
                    ID: cds.utils.uuid(), entityName: 'ContractAmendments', entityId: id,
                    fromStatus: 'DRAFT', toStatus: 'SUBMITTED',
                    changedBy: req.user.id || 'system', changedAt: nowIso,
                    reason: req.data?.reason || null
                });
            }
            return await SELECT.one.from(dbAmd).where({ ID: id });
        });

        srv.on('approve', ContractAmendments, async (req) => {
            if (!req.user || !req.user.is('Admin')) return req.reject(403, 'Only Administrators can approve amendments.');
            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbAmd, id);
            const amd = await SELECT.one.from(dbAmd).where({ ID: id });
            if (!amd) return req.error(404, 'Contract Amendment not found.');
            if (amd.status_code !== 'SUBMITTED') return req.reject(409, `Cannot approve amendment from status '${amd.status_code}'.`);

            const actor = req.user.id || 'system';
            const isSameUser = actor === amd.createdBy || actor === amd.submittedBy;
            let usedOverride = false;
            if (isSameUser) {
                if (process.env.ALLOW_SELF_APPROVAL === 'true') {
                    usedOverride = true;
                } else {
                    return req.reject(403, 'Four-eyes policy: approver must differ from the amendment creator and submitter.');
                }
            }

            const nowIso = new Date().toISOString();
            await UPDATE(dbAmd).set({
                status_code: 'APPROVED',
                approvedBy: actor,
                approvedAt: nowIso,
                selfApprovalOverride: usedOverride
            }).where({ ID: id, status_code: 'SUBMITTED' });

            if (db.StatusHistory) {
                const baseReason = req.data?.reason || '';
                const auditReason = usedOverride ? `[SELF_APPROVAL_OVERRIDE] ${baseReason}`.trim() : (baseReason || null);
                await INSERT.into(db.StatusHistory).entries({
                    ID: cds.utils.uuid(), entityName: 'ContractAmendments', entityId: id,
                    fromStatus: 'SUBMITTED', toStatus: 'APPROVED',
                    changedBy: actor, changedAt: nowIso, reason: auditReason
                });
            }
            return await SELECT.one.from(dbAmd).where({ ID: id });
        });

        srv.on('rejectAmendment', ContractAmendments, async (req) => {
            if (!req.user || !req.user.is('Admin')) return req.reject(403, 'Only Administrators can reject amendments.');
            const reason = String(req.data?.reason || '').trim();
            if (!reason) return req.error(400, 'A reason is required to reject an amendment.');

            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbAmd, id);
            const amd = await SELECT.one.from(dbAmd).where({ ID: id });
            if (!amd) return req.error(404, 'Contract Amendment not found.');
            if (!['SUBMITTED', 'APPROVED'].includes(amd.status_code)) {
                return req.reject(409, `Cannot reject amendment from status '${amd.status_code}'.`);
            }

            const nowIso = new Date().toISOString();
            await UPDATE(dbAmd).set({
                status_code: 'REJECTED',
                rejectedBy: req.user.id || 'system',
                rejectedAt: nowIso,
                rejectionReason: reason
            }).where({ ID: id, status_code: amd.status_code });

            if (db.StatusHistory) {
                await INSERT.into(db.StatusHistory).entries({
                    ID: cds.utils.uuid(), entityName: 'ContractAmendments', entityId: id,
                    fromStatus: amd.status_code, toStatus: 'REJECTED',
                    changedBy: req.user.id || 'system', changedAt: nowIso, reason
                });
            }
            return await SELECT.one.from(dbAmd).where({ ID: id });
        });

        srv.on('apply', ContractAmendments, async (req) => {
            if (!req.user || !req.user.is('Admin')) return req.reject(403, 'Only Administrators can apply amendments.');
            const id = req.params?.[0]?.ID || req.params?.[0];
            await lockRowForUpdate(dbAmd, id);
            const amd = await SELECT.one.from(dbAmd).where({ ID: id });
            if (!amd) return req.error(404, 'Contract Amendment not found.');
            if (amd.status_code !== 'APPROVED') return req.reject(409, `Only APPROVED amendments can be applied (current status: '${amd.status_code}').`);

            const liveTbl = amd.contractType === 'CUSTOMER' ? db.CustomerContracts : db.VendorContracts;
            const liveItemTbl = amd.contractType === 'CUSTOMER' ? db.CustomerContractItems : db.VendorContractItems;
            const valueField = amd.contractType === 'CUSTOMER' ? 'totalValue' : 'valueLimit';

            await lockRowForUpdate(liveTbl, amd.contractId);
            const liveContract = await SELECT.one.from(liveTbl).where({ ID: amd.contractId });
            if (!liveContract || liveContract.status_code !== 'ACTIVE') {
                return req.reject(409, 'Target contract must be ACTIVE to apply an amendment.');
            }

            const amdItems = await SELECT.from(dbAmdItems).where({ amendment_ID: id }).orderBy('itemNumber');
            const valid = await validateAmendmentConsistency(req, db, amd, amdItems, liveContract);
            if (!valid) return;

            const nowIso = new Date().toISOString();
            const actor = req.user.id || 'system';
            // Atomic transition APPROVED -> APPLIED prevents concurrent double-apply
            const updatedRows = await UPDATE(dbAmd).set({
                status_code: 'APPLIED',
                appliedBy: actor,
                appliedAt: nowIso
            }).where({ ID: id, status_code: 'APPROVED' });
            if (updatedRows === 0) {
                return req.reject(409, 'Concurrent modification detected: amendment was already applied or changed.');
            }

            const liveItemsBefore = await SELECT.from(liveItemTbl).where({ contract_ID: amd.contractId }).orderBy('itemNumber');
            const beforeSnapshot = { header: liveContract, items: liveItemsBefore };

            const headerPatch = {};
            if (amd.proposedEndDate) headerPatch.endDate = amd.proposedEndDate;
            if (amd.proposedValue !== undefined && amd.proposedValue !== null) headerPatch[valueField] = amd.proposedValue;
            if (amd.proposedDescription !== undefined) headerPatch.description = amd.proposedDescription;
            if (Object.keys(headerPatch).length > 0) {
                await UPDATE(liveTbl).set(headerPatch).where({ ID: amd.contractId });
            }

            for (const it of amdItems) {
                const actionType = it.actionType || 'UNCHANGED';
                if (actionType === 'MODIFY' && it.sourceItemId) {
                    const itemPatch = {
                        itemNumber: it.itemNumber,
                        description: it.description,
                        targetValue: it.targetValue,
                        currency_code: it.currency_code || liveContract.currency_code
                    };
                    if (amd.contractType === 'CUSTOMER') itemPatch.billingModel = it.billingModel;
                    await UPDATE(liveItemTbl).set(itemPatch).where({ ID: it.sourceItemId, contract_ID: amd.contractId });
                } else if (actionType === 'ADD') {
                    const newItem = {
                        ID: cds.utils.uuid(),
                        contract_ID: amd.contractId,
                        itemNumber: it.itemNumber,
                        description: it.description,
                        targetValue: it.targetValue,
                        currency_code: it.currency_code || liveContract.currency_code
                    };
                    if (amd.contractType === 'CUSTOMER') newItem.billingModel = it.billingModel;
                    await INSERT.into(liveItemTbl).entries(newItem);
                } else if (actionType === 'REMOVE' && it.sourceItemId) {
                    await DELETE.from(liveItemTbl).where({ ID: it.sourceItemId, contract_ID: amd.contractId });
                }
            }

            const liveContractAfter = await SELECT.one.from(liveTbl).where({ ID: amd.contractId });
            const liveItemsAfter = await SELECT.from(liveItemTbl).where({ contract_ID: amd.contractId }).orderBy('itemNumber');
            const afterSnapshot = { header: liveContractAfter, items: liveItemsAfter };

            const beforeJson = JSON.stringify(beforeSnapshot);
            const afterJson = JSON.stringify(afterSnapshot);
            await UPDATE(dbAmd).set({
                beforeSnapshotJson: beforeJson,
                afterSnapshotJson: afterJson
            }).where({ ID: id });

            if (db.ContractVersions) {
                await INSERT.into(db.ContractVersions).entries({
                    ID: cds.utils.uuid(),
                    contractType: amd.contractType,
                    contractId: amd.contractId,
                    versionNumber: amd.versionNumber,
                    snapshotJson: JSON.stringify({ amendmentId: id, effectiveDate: amd.effectiveDate, before: beforeSnapshot, after: afterSnapshot }),
                    reason: amd.reason,
                    changedBy: actor,
                    changedAt: nowIso
                });
            }
            if (db.StatusHistory) {
                await INSERT.into(db.StatusHistory).entries({
                    ID: cds.utils.uuid(), entityName: 'ContractAmendments', entityId: id,
                    fromStatus: 'APPROVED', toStatus: 'APPLIED',
                    changedBy: actor, changedAt: nowIso,
                    reason: req.data?.reason || amd.reason
                });
            }

            return await SELECT.one.from(dbAmd).where({ ID: id });
        });
    }
}

module.exports = {
    createAmendmentDraft,
    registerAmendmentsHandlers
};
