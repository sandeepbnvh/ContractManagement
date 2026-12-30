'use strict';

const cds = require('@sap/cds');
const { assertPartnerActive, transitionStatus, registerChildItemLock } = require('./workflow-helper');
const {
    toMinor,
    fromMinor,
    computePaymentAllocation,
    computeLineItem,
    reconcileInvoice,
    assertSameCurrency,
    getIndianFiscalYear
} = require('../lib/financial-engine');
const {
    determineSupplyType,
    selectEffectiveRule,
    calculateGst,
    selectEffectiveTdsSection,
    calculateTds,
    buildTaxSnapshot,
    buildEInvoicePayload
} = require('../lib/tax-engine');
const { lockRowForUpdate } = require('../lib/db-lock');

const LOCKED_CI_FIELDS = [
    'customer_ID', 'customerContract_ID', 'customerPO_ID',
    'totalAmount', 'taxAmount', 'currency_code', 'dueDate',
    'subtotalAmount', 'discountAmount', 'taxableAmount',
    'cgstAmount', 'sgstAmount', 'igstAmount', 'utgstAmount', 'cessAmount'
];

const LOCKED_VI_FIELDS = [
    'vendor_ID', 'vendorContract_ID', 'vendorPO_ID', 'vendorInvoiceRef',
    'totalAmount', 'taxAmount', 'currency_code', 'dueDate',
    'subtotalAmount', 'discountAmount', 'taxableAmount',
    'cgstAmount', 'sgstAmount', 'igstAmount', 'utgstAmount', 'cessAmount',
    'tdsSection', 'tdsRate', 'tdsAmount'
];

function getRecordId(req) {
    return req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
}

async function computeAndVerifyInvoiceFinancials({ req, d, items, isVendor, party, db, currentInvId }) {
    const invoiceDate = d.billingPeriodEnd || d.receivedDate || d.dueDate || new Date().toISOString().slice(0, 10);
    if (!d.fiscalYear) {
        d.fiscalYear = getIndianFiscalYear(invoiceDate);
    }
    if (!d.supplyType && d.supplierStateCode && d.placeOfSupplyStateCode) {
        d.supplyType = determineSupplyType({
            supplierStateCode: d.supplierStateCode,
            placeOfSupplyStateCode: d.placeOfSupplyStateCode
        });
    }

    const { TaxCodes, TaxRules, TdsSections, VendorInvoices } = db;
    let allTaxCodes = null;
    let allTaxRules = null;
    let hasItemTax = false;

    let cgstSum = 0n;
    let sgstSum = 0n;
    let igstSum = 0n;
    let utgstSum = 0n;
    let cessSum = 0n;

    for (const item of items) {
        if (item.quantity !== undefined && item.quantity !== null && item.rate !== undefined && item.rate !== null) {
            const calc = computeLineItem({
                quantity: item.quantity,
                rate: item.rate,
                discountAmount: item.discountAmount || 0
            });
            if (item.amount !== undefined && item.amount !== null && toMinor(item.amount) !== calc.netMinor && toMinor(item.amount) !== calc.grossMinor) {
                return req.error(400, `Invoice line amount (${item.amount}) does not match quantity × rate (${calc.gross}).`);
            }
            item.amount = calc.net;
            item.taxableAmount = calc.net;
        } else if (item.amount !== undefined && item.amount !== null) {
            item.taxableAmount = fromMinor(toMinor(item.amount));
        }

        if (item.taxCode || item.taxability) {
            if (!allTaxCodes && TaxCodes) allTaxCodes = await SELECT.from(TaxCodes).where({ isActive: true });
            if (!allTaxRules && TaxRules) allTaxRules = await SELECT.from(TaxRules).where({ isActive: true });

            const tc = item.taxCode && allTaxCodes ? allTaxCodes.find(t => t.code === item.taxCode) : null;
            const taxability = item.taxability || tc?.taxability || 'TAXABLE';
            let rule = null;
            if (taxability === 'TAXABLE') {
                if (!d.supplyType) {
                    return req.error(400, 'supplyType (or supplierStateCode + placeOfSupplyStateCode) is required for taxable items.');
                }
                const matchingRules = (allTaxRules || []).filter(r =>
                    (!tc || r.taxCode_ID === tc.ID) && r.supplyType === d.supplyType
                );
                rule = selectEffectiveRule(matchingRules, {
                    taxCode: tc ? tc.ID : item.taxCode,
                    supplyType: d.supplyType,
                    invoiceDate
                });
                if (!rule) {
                    return req.error(400, `No active TaxRule found for taxCode '${item.taxCode || ''}' and supplyType '${d.supplyType}' on ${invoiceDate}.`);
                }
            }

            const gst = calculateGst({
                amount: item.amount || 0,
                taxability,
                rule,
                isTaxInclusive: Boolean(d.isTaxInclusive),
                isReverseCharge: Boolean(d.isReverseCharge),
                documentType: d.documentType || 'INVOICE'
            });
            hasItemTax = true;
            item.taxability = taxability;
            item.taxableAmount = gst.taxableAmount;
            item.cgstRate = gst.cgstRate;
            item.cgstAmount = gst.cgstAmount;
            item.sgstRate = gst.sgstRate;
            item.sgstAmount = gst.sgstAmount;
            item.igstRate = gst.igstRate;
            item.igstAmount = gst.igstAmount;
            item.utgstRate = gst.utgstRate;
            item.utgstAmount = gst.utgstAmount;
            item.cessRate = gst.cessRate;
            item.cessAmount = gst.cessAmount;
            item.lineTotal = gst.totalAmount;
            const { minor: _gstMinor, ...gstPublic } = gst;
            item.taxSnapshotJson = JSON.stringify(gstPublic);

            cgstSum += toMinor(gst.cgstAmount);
            sgstSum += toMinor(gst.sgstAmount);
            igstSum += toMinor(gst.igstAmount);
            utgstSum += toMinor(gst.utgstAmount);
            cessSum += toMinor(gst.cessAmount);
        }
    }

    let totalTaxMinor;
    if (hasItemTax) {
        d.cgstAmount = fromMinor(cgstSum);
        d.sgstAmount = fromMinor(sgstSum);
        d.igstAmount = fromMinor(igstSum);
        d.utgstAmount = fromMinor(utgstSum);
        d.cessAmount = fromMinor(cessSum);
        totalTaxMinor = cgstSum + sgstSum + igstSum + utgstSum + cessSum;
        d.taxAmount = fromMinor(totalTaxMinor);
    } else {
        const splitMinor = toMinor(d.cgstAmount || 0) + toMinor(d.sgstAmount || 0) +
            toMinor(d.igstAmount || 0) + toMinor(d.utgstAmount || 0) + toMinor(d.cessAmount || 0);
        totalTaxMinor = splitMinor > 0n ? splitMinor : toMinor(d.taxAmount || 0);
        d.taxAmount = fromMinor(totalTaxMinor);
    }

    const rec = reconcileInvoice({
        items,
        headerDiscount: d.discountAmount || 0,
        taxAmount: fromMinor(totalTaxMinor),
        roundOffAmount: d.roundOffAmount || 0,
        expectedTotal: d.totalAmount !== undefined && d.totalAmount !== null ? d.totalAmount : null
    });

    d.subtotalAmount = rec.subtotal;
    d.taxableAmount = rec.taxable;
    d.taxAmount = rec.tax;
    d.totalAmount = rec.grandTotal;
    d.outstandingAmount = fromMinor(toMinor(rec.grandTotal) - toMinor(d.paidAmount || 0));

    if (party) {
        d.partyLegalName = d.partyLegalName || party.legalName || party.name || null;
        d.partyGstin = d.partyGstin || party.gstin || null;
        d.partyPan = d.partyPan || party.pan || null;
        d.partyAddress = d.partyAddress || party.billingAddress || null;
    }

    let tdsResult = null;
    if (isVendor) {
        const secCode = d.tdsSection || party?.defaultTdsSection;
        if (party?.isTdsApplicable && secCode && TdsSections) {
            const sections = await SELECT.from(TdsSections).where({ sectionCode: secCode, isActive: true });
            const matchedSec = selectEffectiveTdsSection(sections, {
                sectionCode: secCode,
                entityType: party.tdsEntityType || 'ALL',
                invoiceDate
            });
            if (matchedSec) {
                let cumFyMinor = 0n;
                if (VendorInvoices && party?.ID) {
                    const fyWhere = { vendor_ID: party.ID, fiscalYear: d.fiscalYear, status_code: { '!=': 'CANCELLED' } };
                    if (currentInvId) fyWhere.ID = { '!=': currentInvId };
                    const priorVis = await SELECT.from(VendorInvoices).columns('taxableAmount', 'subtotalAmount', 'totalAmount').where(fyWhere);
                    for (const pv of priorVis) {
                        cumFyMinor += toMinor(pv.taxableAmount ?? pv.subtotalAmount ?? pv.totalAmount ?? 0);
                    }
                }
                tdsResult = calculateTds({
                    vendor: party,
                    tdsSection: matchedSec,
                    baseAmount: d.taxableAmount,
                    grossPayableAmount: d.totalAmount,
                    cumulativeFyBase: fromMinor(cumFyMinor),
                    invoiceDate
                });
                d.tdsSection = tdsResult.sectionCode || secCode;
                d.tdsRate = tdsResult.rate;
                d.tdsAmount = tdsResult.tdsAmount;
                d.netPayableAmount = tdsResult.netPayableAmount;
            }
        }
        if (!tdsResult) {
            d.tdsRate = d.tdsRate || 0;
            d.tdsAmount = d.tdsAmount || 0;
            d.netPayableAmount = fromMinor(toMinor(d.totalAmount) - toMinor(d.tdsAmount || 0));
        }
    }

    const snapStr = buildTaxSnapshot({
        invoice: d,
        party,
        gstResult: {
            taxability: items[0]?.taxability || 'TAXABLE',
            taxableAmount: d.taxableAmount,
            cgstRate: items[0]?.cgstRate || 0,
            cgstAmount: d.cgstAmount || '0.00',
            sgstRate: items[0]?.sgstRate || 0,
            sgstAmount: d.sgstAmount || '0.00',
            igstRate: items[0]?.igstRate || 0,
            igstAmount: d.igstAmount || '0.00',
            utgstRate: items[0]?.utgstRate || 0,
            utgstAmount: d.utgstAmount || '0.00',
            cessRate: items[0]?.cessRate || 0,
            cessAmount: d.cessAmount || '0.00',
            totalTaxAmount: d.taxAmount || '0.00',
            roundOffAmount: d.roundOffAmount || '0.00',
            totalAmount: d.totalAmount
        },
        tdsResult
    });
    d.taxSnapshotJson = snapStr;
}

function validateInvoiceGstFields(req, d) {
    if (!d) return;
    const cgst = toMinor(d.cgstAmount || 0);
    const sgst = toMinor(d.sgstAmount || 0);
    const igst = toMinor(d.igstAmount || 0);
    const utgst = toMinor(d.utgstAmount || 0);
    if (cgst === 0n && sgst === 0n && igst === 0n && utgst === 0n) return;

    let supplyType = d.supplyType;
    if (!supplyType) {
        if (!d.supplierStateCode || !d.placeOfSupplyStateCode) {
            return req.error(400, 'Both supplierStateCode and placeOfSupplyStateCode (Place of Supply) are required when GST split amounts are provided.');
        }
        supplyType = determineSupplyType({
            supplierStateCode: d.supplierStateCode,
            placeOfSupplyStateCode: d.placeOfSupplyStateCode
        });
        d.supplyType = supplyType;
    } else if (d.supplierStateCode && d.placeOfSupplyStateCode) {
        const expected = determineSupplyType({
            supplierStateCode: d.supplierStateCode,
            placeOfSupplyStateCode: d.placeOfSupplyStateCode
        });
        if (supplyType === 'INTRA_STATE' && expected === 'INTER_STATE') {
            return req.error(400, `Invalid supplyType 'INTRA_STATE' for different states (${d.supplierStateCode} -> ${d.placeOfSupplyStateCode}).`);
        }
        if (supplyType === 'INTER_STATE' && expected === 'INTRA_STATE') {
            return req.error(400, `Invalid supplyType 'INTER_STATE' for same state (${d.supplierStateCode} -> ${d.placeOfSupplyStateCode}).`);
        }
    }

    if ((supplyType === 'INTRA_STATE' || supplyType === 'UT') && igst > 0n) {
        return req.error(400, `IGST cannot be charged on '${supplyType}' supply. Use CGST + SGST/UTGST.`);
    }
    if (['INTER_STATE', 'EXPORT', 'SEZ'].includes(supplyType) && (cgst > 0n || sgst > 0n || utgst > 0n)) {
        return req.error(400, `CGST/SGST/UTGST cannot be charged on '${supplyType}' supply. Use IGST.`);
    }
}

function registerFinancialDeleteGuard(srv, entity, label, deletableStatuses) {
    if (!entity) return;
    srv.before('DELETE', entity, async (req) => {
        const id = getRecordId(req);
        if (!id) return;
        const inv = await SELECT.one.from(entity).columns('ID', 'status_code', 'paidAmount').where({ ID: id });
        if (!inv) return;
        if (!deletableStatuses.includes(inv.status_code) || Number(inv.paidAmount || 0) > 0) {
            return req.reject(409, `Cannot delete ${label} in status '${inv.status_code}'. Financial records must be cancelled instead.`);
        }
    });
}

async function enforceInvoiceImmutability(req, entity, id, label, editableStatuses, lockedFields, payActionHint) {
    if (req.event === 'CREATE') return false;
    if (req.data && (Object.hasOwn(req.data, 'paidAmount') || Object.hasOwn(req.data, 'paidAt'))) {
        req.reject(403, `Direct modification of paidAmount or paidAt is forbidden. Use ${payActionHint}.`);
        return true;
    }
    if (!id) return false;
    const existing = await SELECT.one.from(entity).where({ ID: id });
    if (!existing || editableStatuses.includes(existing.status_code)) return false;

    for (const field of lockedFields) {
        if (Object.hasOwn(req.data || {}, field) && String(req.data[field] ?? '') !== String(existing[field] ?? '')) {
            req.reject(403, `Cannot modify '${field}' on ${label} in status '${existing.status_code}'. Historical financial records are immutable.`);
            return true;
        }
    }
    return true;
}

function scopeByPartnerField(srv, entity, fieldName, denyUnscoped = false) {
    if (!entity) return;
    srv.before('READ', entity, async (req) => {
        if (req.user?.is('Admin')) return;
        const bpId = req.user?.attr?.businessPartnerId;
        if (bpId) {
            req.query.where({ [fieldName]: bpId });
        } else if (denyUnscoped) {
            req.query.where({ ID: '__NO_ACCESS__' });
        }
    });
}

async function handleInvoicePayment({ req, dbEntity, entityName, label, invoiceType, allowedStatuses, isVendor }) {
    const id = getRecordId(req);
    const inv = await SELECT.one.from(dbEntity).where({ ID: id });
    if (!inv) return req.error(404, `${label} not found.`);
    if (!allowedStatuses.includes(inv.status_code)) {
        return req.reject(409, `Cannot ${isVendor ? 'pay' : 'record payment for'} ${label} in status '${inv.status_code}'.`);
    }

    const tdsArg = isVendor && req.data?.tdsAmount !== undefined && req.data?.tdsAmount !== null ? req.data.tdsAmount : 0;
    const payArg = isVendor && (req.data?.amount === undefined || req.data?.amount === null)
        ? fromMinor(toMinor(inv.totalAmount || 0) - toMinor(inv.paidAmount || 0) - toMinor(tdsArg))
        : req.data?.amount;

    const alloc = computePaymentAllocation({
        invoiceTotal: inv.totalAmount,
        alreadyPaid: inv.paidAmount || 0,
        paymentAmount: payArg,
        tdsAmount: tdsArg
    });

    const nowIso = new Date().toISOString();
    const payDate = req.data?.paymentDate || nowIso.slice(0, 10);
    const extraSet = {
        paidAmount: alloc.newPaid,
        outstandingAmount: alloc.outstandingAfter,
        status_code: alloc.nextStatus
    };
    if (alloc.nextStatus === 'PAID') extraSet.paidAt = nowIso;

    const updatedRows = await UPDATE(dbEntity).set(extraSet).where({
        ID: id,
        status_code: inv.status_code,
        paidAmount: inv.paidAmount ?? 0
    });
    if (typeof updatedRows === 'number' && updatedRows === 0) {
        return req.reject(409, `Concurrent payment detected on this ${label}. Please retry.`);
    }

    const { Payments, StatusHistory } = cds.entities('contractmanagement');
    if (Payments) {
        await INSERT.into(Payments).entries({
            ID: cds.utils.uuid(),
            invoiceType,
            invoiceId: id,
            paymentDate: payDate,
            amount: fromMinor(isVendor ? alloc.settlementMinor : alloc.paymentMinor),
            tdsAmount: fromMinor(isVendor ? alloc.tdsMinor : 0n),
            netAmount: fromMinor(alloc.paymentMinor),
            currency_code: inv.currency_code || 'INR',
            method: req.data?.method || null,
            referenceNo: req.data?.referenceNo || null,
            status: 'POSTED',
            reason: req.data?.reason || (isVendor ? 'Vendor payment completed' : null)
        });
    }
    if (StatusHistory) {
        await INSERT.into(StatusHistory).entries({
            ID: cds.utils.uuid(),
            entityName,
            entityId: id,
            fromStatus: inv.status_code,
            toStatus: alloc.nextStatus,
            changedBy: req.user.id || 'system',
            changedAt: nowIso,
            reason: req.data?.reason || (isVendor ? 'Vendor payment completed' : `Payment of ${fromMinor(alloc.paymentMinor)}`)
        });
    }
    return SELECT.one.from(dbEntity).where({ ID: id });
}

async function handleInvoicePaymentReversal({ req, dbEntity, entityName, label, invoiceType, zeroPaidStatus }) {
    const id = getRecordId(req);
    const paymentId = req.data?.paymentId;
    const reason = String(req.data?.reason || '').trim();
    if (!paymentId) return req.error(400, 'paymentId is required.');
    if (!reason) return req.error(400, 'A reason is required when reversing a payment.');

    const { Payments, StatusHistory } = cds.entities('contractmanagement');
    await lockRowForUpdate(dbEntity, id);
    await lockRowForUpdate(Payments, paymentId);
    const orig = Payments ? await SELECT.one.from(Payments).where({ ID: paymentId, invoiceType, invoiceId: id }) : null;
    if (!orig) return req.error(404, `Payment entry not found for this ${label}.`);
    if (orig.status === 'REVERSED') return req.reject(409, 'This payment has already been reversed.');

    const inv = await SELECT.one.from(dbEntity).where({ ID: id });
    if (!inv) return req.error(404, `${label} not found.`);

    const oldPaidMinor = toMinor(inv.paidAmount || 0);
    const revAmtMinor = toMinor(orig.amount || 0);
    const revTdsMinor = toMinor(orig.tdsAmount || 0);
    const revNetMinor = toMinor(orig.netAmount || 0);
    const newPaidMinor = oldPaidMinor - revAmtMinor > 0n ? oldPaidMinor - revAmtMinor : 0n;
    const totalMinor = toMinor(inv.totalAmount || 0);
    const nextStatus = newPaidMinor === 0n ? zeroPaidStatus : 'PARTIALLY_PAID';
    const nowIso = new Date().toISOString();

    const revAffected = await UPDATE(Payments).set({ status: 'REVERSED' }).where({ ID: paymentId, status: 'POSTED' });
    if (typeof revAffected === 'number' && revAffected === 0) {
        return req.reject(409, 'Concurrent payment reversal detected or payment already reversed.');
    }
    await INSERT.into(Payments).entries({
        ID: cds.utils.uuid(),
        invoiceType,
        invoiceId: id,
        paymentDate: nowIso.slice(0, 10),
        amount: fromMinor(-revAmtMinor),
        tdsAmount: fromMinor(-revTdsMinor),
        netAmount: fromMinor(-revNetMinor),
        currency_code: orig.currency_code,
        method: orig.method,
        referenceNo: orig.referenceNo,
        status: 'POSTED',
        reversalOf_ID: paymentId,
        reason
    });
    const invAffected = await UPDATE(dbEntity).set({
        paidAmount: fromMinor(newPaidMinor),
        outstandingAmount: fromMinor(totalMinor - newPaidMinor),
        status_code: nextStatus,
        paidAt: nextStatus === 'PAID' ? inv.paidAt : null
    }).where({ ID: id, paidAmount: inv.paidAmount ?? 0 });
    if (typeof invAffected === 'number' && invAffected === 0) {
        return req.reject(409, `Concurrent modification detected on ${label}. Please retry.`);
    }

    if (StatusHistory) {
        await INSERT.into(StatusHistory).entries({
            ID: cds.utils.uuid(),
            entityName,
            entityId: id,
            fromStatus: inv.status_code,
            toStatus: nextStatus,
            changedBy: req.user.id || 'system',
            changedAt: nowIso,
            reason: `Payment reversed: ${reason}`
        });
    }
    return SELECT.one.from(dbEntity).where({ ID: id });
}

function registerInvoicesHandlers(srv) {
    const {
        CustomerContracts,
        VendorContracts,
        CustomerInvoices,
        CustomerInvoiceItems,
        VendorInvoices,
        VendorInvoiceItems,
        Timesheets
    } = srv.entities;

    const db = cds.entities('contractmanagement');
    const {
        CustomerContractItems,
        CustomerPOItems,
        VendorPOItems,
        CustomerContracts: dbCustomerContracts,
        VendorContracts: dbVendorContracts,
        CustomerPOs: dbCustomerPOs,
        VendorPOs: dbVendorPOs,
        CustomerInvoices: dbCI,
        VendorInvoices: dbVI
    } = db;

    if (CustomerInvoices) {
        registerFinancialDeleteGuard(srv, CustomerInvoices, 'Customer Invoice', ['DRAFT']);
        registerFinancialDeleteGuard(srv, VendorInvoices, 'Vendor Invoice', ['DRAFT', 'RECEIVED']);

        registerChildItemLock(srv, {
            entity: CustomerInvoiceItems, dbEntity: db.CustomerInvoiceItems,
            parentDbEntity: dbCI, fkField: 'invoice_ID', editableStatuses: ['DRAFT'],
            label: 'Customer Invoice Item', parentLabel: 'Customer Invoice'
        });
        registerChildItemLock(srv, {
            entity: VendorInvoiceItems, dbEntity: db.VendorInvoiceItems,
            parentDbEntity: dbVI, fkField: 'invoice_ID', editableStatuses: ['DRAFT', 'RECEIVED'],
            label: 'Vendor Invoice Item', parentLabel: 'Vendor Invoice'
        });

        // ─── Customer Invoice Validation ────────────────────────────────────
        srv.before(['CREATE', 'UPDATE', 'PATCH'], CustomerInvoices, async (req) => {
            const currentInvId = getRecordId(req);
            if (await enforceInvoiceImmutability(
                req, CustomerInvoices, currentInvId, 'Customer Invoice',
                ['DRAFT'], LOCKED_CI_FIELDS, 'recordPayment or reversePayment'
            )) return;

            if (req.event === 'CREATE') {
                await assertPartnerActive(req, req.data?.customer_ID, 'Customer Invoice');
                if (req.errors?.length) return;
            }

            const stored = (req.event !== 'CREATE' && currentInvId && dbCI)
                ? await SELECT.one.from(dbCI).where({ ID: currentInvId })
                : null;
            const merged = stored ? { ...stored, ...req.data } : req.data;
            const { customerContract_ID, customerPO_ID, customer_ID, currency_code, documentType } = merged;
            if (!customerContract_ID) {
                return req.error(400, 'Customer Invoice must be linked to a Customer Contract.');
            }

            const contract = dbCustomerContracts ? await SELECT.one.from(dbCustomerContracts).where({ ID: customerContract_ID }) : null;
            if (contract) {
                if (customer_ID && contract.customer_ID && customer_ID !== contract.customer_ID) {
                    return req.error(400, 'Customer Invoice customer does not match the linked Customer Contract.');
                }
                if (currency_code && contract.currency_code) {
                    assertSameCurrency(contract.currency_code, currency_code, 'Customer Invoice currency');
                }
            }

            if (customerPO_ID && dbCustomerPOs) {
                const cpo = await SELECT.one.from(dbCustomerPOs).columns('poNumber', 'status_code', 'customerContract_ID').where({ ID: customerPO_ID });
                if (cpo?.status_code === 'CLOSED') {
                    return req.error(400, `Cannot invoice against CLOSED Customer PO '${cpo.poNumber || customerPO_ID}'.`);
                }
                if (cpo?.customerContract_ID && cpo.customerContract_ID !== customerContract_ID) {
                    return req.error(400, 'Selected Customer PO does not belong to the linked Customer Contract.');
                }
            }

            if (!merged.fiscalYear && (merged.billingPeriodEnd || merged.dueDate)) {
                req.data.fiscalYear = getIndianFiscalYear(merged.billingPeriodEnd || merged.dueDate);
                merged.fiscalYear = req.data.fiscalYear;
            }

            validateInvoiceGstFields(req, merged);
            if (req.errors?.length) return;

            let items = req.data.items;
            if ((!items || items.length === 0) && currentInvId) {
                items = await SELECT.from(CustomerInvoiceItems).where({ invoice_ID: currentInvId });
            }
            if (!items || items.length === 0) {
                return req.error(400, 'Customer Invoice must have at least one line item.');
            }

            const party = customer_ID && db.BusinessPartners
                ? await SELECT.one.from(db.BusinessPartners).where({ ID: customer_ID })
                : null;
            await computeAndVerifyInvoiceFinancials({
                req, d: merged, items, isVendor: false, party, db, currentInvId
            });
            if (req.errors?.length) return;
            for (const k of ['fiscalYear', 'supplyType', 'subtotalAmount', 'taxableAmount', 'cgstAmount', 'sgstAmount', 'igstAmount', 'utgstAmount', 'cessAmount', 'taxAmount', 'totalAmount', 'outstandingAmount', 'partyLegalName', 'partyGstin', 'partyPan', 'partyAddress', 'taxSnapshotJson']) {
                if (merged[k] !== undefined) req.data[k] = merged[k];
            }

            if (String(documentType || 'INVOICE').toUpperCase() === 'CREDIT_NOTE') {
                return;
            }

            const priorWhere = { status_code: { '!=': 'CANCELLED' } };
            if (currentInvId) priorWhere.ID = { '!=': currentInvId };
            const priorInvIds = (await SELECT.from(CustomerInvoices).columns('ID').where(priorWhere)).map(i => i.ID);

            for (const item of items) {
                if (!item.customerContractItem_ID) {
                    return req.error(400, 'Invoice item must be linked to a Customer Contract Item.');
                }
                const itemAmtMinor = toMinor(item.amount || 0);
                if (itemAmtMinor < 0n) {
                    return req.error(400, 'Invoice item amount cannot be negative.');
                }

                const contractItem = await SELECT.one.from(CustomerContractItems).where({ ID: item.customerContractItem_ID });
                if (!contractItem) {
                    return req.error(404, `Customer Contract Item with ID '${item.customerContractItem_ID}' not found.`);
                }
                if (contractItem.contract_ID && contractItem.contract_ID !== customerContract_ID) {
                    return req.error(400, 'Invoice item references a Customer Contract Item from a different contract.');
                }

                const targetMinor = toMinor(contractItem.targetValue || 0);
                let priorSumMinor = 0n;
                if (priorInvIds.length > 0) {
                    const priorItems = await SELECT.from(CustomerInvoiceItems).where({
                        customerContractItem_ID: item.customerContractItem_ID,
                        invoice_ID: { in: priorInvIds }
                    });
                    for (const pi of priorItems) priorSumMinor += toMinor(pi.amount || 0);
                }
                if (priorSumMinor + itemAmtMinor > targetMinor) {
                    return req.error(400,
                        `Invoice item amount (${fromMinor(itemAmtMinor)}) plus previously billed (${fromMinor(priorSumMinor)}) ` +
                        `exceeds the Customer Contract Item cap of ${fromMinor(targetMinor)}.`
                    );
                }

                if (item.customerPOItem_ID) {
                    const poItem = await SELECT.one.from(CustomerPOItems).where({ ID: item.customerPOItem_ID });
                    if (!poItem) {
                        return req.error(404, `Customer PO Item with ID '${item.customerPOItem_ID}' not found.`);
                    }
                    const poAllocMinor = toMinor(poItem.allocatedAmount || 0);
                    let priorPOSumMinor = 0n;
                    if (priorInvIds.length > 0) {
                        const priorPOItems = await SELECT.from(CustomerInvoiceItems).where({
                            customerPOItem_ID: item.customerPOItem_ID,
                            invoice_ID: { in: priorInvIds }
                        });
                        for (const pi of priorPOItems) priorPOSumMinor += toMinor(pi.amount || 0);
                    }
                    if (priorPOSumMinor + itemAmtMinor > poAllocMinor) {
                        return req.error(400,
                            `Invoice item amount (${fromMinor(itemAmtMinor)}) plus previously billed against PO item (${fromMinor(priorPOSumMinor)}) ` +
                            `exceeds the Customer PO Item allocation of ${fromMinor(poAllocMinor)}.`
                        );
                    }
                }
            }
        });

        // ─── Customer Invoice Actions ───────────────────────────────────────
        if (dbCI) {
            srv.on('sendInvoice', CustomerInvoices, async (req) => {
                const id = getRecordId(req);
                const updated = await transitionStatus({
                    req, dbEntity: dbCI, entityName: 'CustomerInvoices', id,
                    allowedFrom: ['DRAFT'], toStatus: 'SENT',
                    allowedRoles: ['Admin'], reason: req.data?.reason
                });
                if (updated) {
                    if (!updated.invoiceNumber) {
                        const { getNextSequenceValue } = require('./sequence-helper');
                        updated.invoiceNumber = await getNextSequenceValue(
                            dbCI,
                            'invoiceNumber',
                            'CINV',
                            { fiscalYear: true, referenceDate: updated.billingPeriodEnd || updated.dueDate }
                        );
                    }
                    const buyer = updated.customer_ID && db.BusinessPartners
                        ? await SELECT.one.from(db.BusinessPartners).where({ ID: updated.customer_ID })
                        : null;
                    const invItems = await SELECT.from(CustomerInvoiceItems).where({ invoice_ID: id });
                    const payload = buildEInvoicePayload({ invoice: updated, supplier: {}, buyer, items: invItems });
                    const qrPayload = JSON.stringify(payload);
                    const eInvoiceStatus = updated.partyGstin || buyer?.gstin ? 'PENDING' : 'NOT_APPLICABLE';
                    await UPDATE(dbCI).set({
                        invoiceNumber: updated.invoiceNumber,
                        qrPayload,
                        eInvoiceStatus
                    }).where({ ID: id });
                    updated.qrPayload = qrPayload;
                    updated.eInvoiceStatus = eInvoiceStatus;
                }
                return updated;
            });

            srv.on('cancel', CustomerInvoices, async (req) => {
                const id = getRecordId(req);
                const current = await SELECT.one.from(dbCI).columns('ID', 'paidAmount').where({ ID: id });
                if (current && toMinor(current.paidAmount || 0) > 0n) {
                    return req.reject(409, 'Cannot cancel an invoice that has recorded payments. Reverse payments or issue a Credit Note instead.');
                }
                const updated = await transitionStatus({
                    req, dbEntity: dbCI, entityName: 'CustomerInvoices', id,
                    allowedFrom: ['DRAFT', 'SENT', 'OVERDUE'], toStatus: 'CANCELLED',
                    allowedRoles: ['Admin'], reason: req.data?.reason
                });
                if (updated) {
                    const itemIds = (await SELECT.from(CustomerInvoiceItems).columns('ID').where({ invoice_ID: id })).map(i => i.ID);
                    if (itemIds.length > 0) {
                        await UPDATE(Timesheets)
                            .set({ customerInvoiceItem_ID: null, customerInvoice_ID: null })
                            .where({ customerInvoiceItem_ID: { in: itemIds } });
                    }
                    await UPDATE(Timesheets)
                        .set({ customerInvoiceItem_ID: null, customerInvoice_ID: null })
                        .where({ customerInvoice_ID: id });
                }
                return updated;
            });

            srv.on('recordPayment', CustomerInvoices, (req) => handleInvoicePayment({
                req, dbEntity: dbCI, entityName: 'CustomerInvoices', label: 'Customer Invoice',
                invoiceType: 'CUSTOMER', allowedStatuses: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'], isVendor: false
            }));

            srv.on('reversePayment', CustomerInvoices, (req) => handleInvoicePaymentReversal({
                req, dbEntity: dbCI, entityName: 'CustomerInvoices', label: 'Customer Invoice',
                invoiceType: 'CUSTOMER', zeroPaidStatus: 'SENT'
            }));

            srv.on('markOverdueInvoices', async (req) => {
                const { markOverdueInvoicesJob } = require('./daily-jobs');
                const { overdueCount } = await markOverdueInvoicesJob({
                    changedBy: req.user?.id || 'admin',
                    reasonPrefix: 'Auto-marked overdue past dueDate'
                });
                return { overdueCount };
            });
        }

        // ─── Vendor Invoice Validation ──────────────────────────────────────
        srv.before(['CREATE', 'UPDATE', 'PATCH'], VendorInvoices, async (req) => {
            const currentInvId = getRecordId(req);
            if (await enforceInvoiceImmutability(
                req, VendorInvoices, currentInvId, 'Vendor Invoice',
                ['DRAFT', 'RECEIVED'], LOCKED_VI_FIELDS, 'pay or reversePayment'
            )) return;

            if (req.event === 'CREATE') {
                await assertPartnerActive(req, req.data?.vendor_ID, 'Vendor Invoice');
                if (req.errors?.length) return;
            }

            const stored = (req.event !== 'CREATE' && currentInvId && dbVI)
                ? await SELECT.one.from(dbVI).where({ ID: currentInvId })
                : null;
            const merged = stored ? { ...stored, ...req.data } : req.data;
            const { vendorPO_ID, vendorContract_ID, totalAmount, vendor_ID, vendorInvoiceRef, currency_code, documentType } = merged;
            if (vendor_ID && vendorInvoiceRef) {
                const dupWhere = { vendor_ID, vendorInvoiceRef, status_code: { '!=': 'CANCELLED' } };
                if (currentInvId) dupWhere.ID = { '!=': currentInvId };
                if (await SELECT.one.from(VendorInvoices).columns('ID').where(dupWhere)) {
                    return req.error(409, `Duplicate vendor invoice reference '${vendorInvoiceRef}' for this vendor.`);
                }
            }
            if (!vendorContract_ID) return req.error(400, 'Vendor Invoice must be linked to a Vendor Contract.');
            if (!vendorPO_ID) return req.error(400, 'Vendor Invoice must be linked to a Vendor PO.');

            const vc = dbVendorContracts ? await SELECT.one.from(dbVendorContracts).where({ ID: vendorContract_ID }) : null;
            if (vc) {
                if (vendor_ID && vc.vendor_ID && vendor_ID !== vc.vendor_ID) {
                    return req.error(400, 'Vendor Invoice vendor does not match the linked Vendor Contract.');
                }
                if (currency_code && vc.currency_code) {
                    assertSameCurrency(vc.currency_code, currency_code, 'Vendor Invoice currency');
                }
            }

            const vpo = dbVendorPOs ? await SELECT.one.from(dbVendorPOs).columns('poNumber', 'status_code', 'vendorContract_ID').where({ ID: vendorPO_ID }) : null;
            if (vpo?.status_code === 'CLOSED') {
                return req.error(400, `Cannot invoice against CLOSED Vendor PO '${vpo.poNumber || vendorPO_ID}'.`);
            }
            if (vpo?.vendorContract_ID && vpo.vendorContract_ID !== vendorContract_ID) {
                return req.error(400, 'Selected Vendor PO does not belong to the linked Vendor Contract.');
            }
            if (!totalAmount || toMinor(totalAmount) <= 0n) {
                return req.error(400, 'Vendor Invoice must have a positive total amount.');
            }

            validateInvoiceGstFields(req, merged);
            if (req.errors?.length) return;

            let items = req.data.items;
            if ((!items || items.length === 0) && currentInvId) {
                items = await SELECT.from(VendorInvoiceItems).where({ invoice_ID: currentInvId });
            }
            if (!items || items.length === 0) {
                return req.error(400, 'Vendor Invoice must have at least one line item.');
            }

            const party = vendor_ID && db.BusinessPartners
                ? await SELECT.one.from(db.BusinessPartners).where({ ID: vendor_ID })
                : null;
            await computeAndVerifyInvoiceFinancials({
                req, d: merged, items, isVendor: true, party, db, currentInvId
            });
            if (req.errors?.length) return;
            for (const k of ['fiscalYear', 'supplyType', 'subtotalAmount', 'taxableAmount', 'cgstAmount', 'sgstAmount', 'igstAmount', 'utgstAmount', 'cessAmount', 'taxAmount', 'totalAmount', 'outstandingAmount', 'tdsSection', 'tdsRate', 'tdsAmount', 'netPayableAmount', 'partyLegalName', 'partyGstin', 'partyPan', 'partyAddress', 'taxSnapshotJson']) {
                if (merged[k] !== undefined) req.data[k] = merged[k];
            }

            if (String(documentType || 'INVOICE').toUpperCase() === 'CREDIT_NOTE') {
                return;
            }

            const priorWhere = { status_code: { '!=': 'CANCELLED' } };
            if (currentInvId) priorWhere.ID = { '!=': currentInvId };
            const priorInvIds = (await SELECT.from(VendorInvoices).columns('ID').where(priorWhere)).map(i => i.ID);

            for (const item of items) {
                if (!item.vendorPOItem_ID) {
                    return req.error(400, 'Vendor Invoice Item must be linked to a Vendor PO Item.');
                }
                const itemAmtMinor = toMinor(item.amount || 0);
                if (itemAmtMinor < 0n) {
                    return req.error(400, 'Vendor Invoice Item amount cannot be negative.');
                }
                const poItem = await SELECT.one.from(VendorPOItems).where({ ID: item.vendorPOItem_ID });
                if (!poItem) {
                    return req.error(404, `Vendor PO Item with ID '${item.vendorPOItem_ID}' not found.`);
                }

                let priorSumMinor = 0n;
                if (priorInvIds.length > 0) {
                    const priorInvoiceItems = await SELECT.from(VendorInvoiceItems).where({
                        vendorPOItem_ID: item.vendorPOItem_ID,
                        invoice_ID: { in: priorInvIds }
                    });
                    for (const pi of priorInvoiceItems) priorSumMinor += toMinor(pi.amount || 0);
                }
                const remainingMinor = toMinor(poItem.orderedAmount || 0) - priorSumMinor;
                if (itemAmtMinor > remainingMinor) {
                    return req.error(400,
                        `Vendor Invoice Item amount (${fromMinor(itemAmtMinor)}) exceeds the remaining Vendor PO Item headroom of ` +
                        `${fromMinor(remainingMinor)}.`
                    );
                }
            }
        });

        // ─── Vendor Invoice Actions ─────────────────────────────────────────
        if (dbVI) {
            srv.on('approve', VendorInvoices, async (req) => transitionStatus({
                req, dbEntity: dbVI, entityName: 'VendorInvoices', id: getRecordId(req),
                allowedFrom: ['RECEIVED', 'DRAFT'], toStatus: 'APPROVED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            }));

            srv.on('pay', VendorInvoices, (req) => handleInvoicePayment({
                req, dbEntity: dbVI, entityName: 'VendorInvoices', label: 'Vendor Invoice',
                invoiceType: 'VENDOR', allowedStatuses: ['APPROVED', 'PARTIALLY_PAID'], isVendor: true
            }));

            srv.on('reversePayment', VendorInvoices, (req) => handleInvoicePaymentReversal({
                req, dbEntity: dbVI, entityName: 'VendorInvoices', label: 'Vendor Invoice',
                invoiceType: 'VENDOR', zeroPaidStatus: 'APPROVED'
            }));

            srv.on('cancel', VendorInvoices, async (req) => {
                const id = getRecordId(req);
                const current = await SELECT.one.from(dbVI).columns('ID', 'paidAmount').where({ ID: id });
                if (current && toMinor(current.paidAmount || 0) > 0n) {
                    return req.reject(409, 'Cannot cancel a vendor invoice that has recorded payments. Reverse payments or issue a Credit Note instead.');
                }
                return transitionStatus({
                    req, dbEntity: dbVI, entityName: 'VendorInvoices', id,
                    allowedFrom: ['RECEIVED', 'DRAFT', 'APPROVED'], toStatus: 'CANCELLED',
                    allowedRoles: ['Admin'], reason: req.data?.reason
                });
            });
        }

        scopeByPartnerField(srv, CustomerInvoices, 'customer_ID');
        scopeByPartnerField(srv, VendorInvoices, 'vendor_ID');
    }

    scopeByPartnerField(srv, CustomerContracts, 'customer_ID', true);
    scopeByPartnerField(srv, VendorContracts, 'vendor_ID', true);

    if (srv.entities.VendorPOItems) {
        srv.before(['CREATE', 'UPDATE', 'PATCH'], srv.entities.VendorPOItems, async (req) => {
            const { poType_code } = req.data || {};
            if (poType_code !== undefined && !['FIXED_PRICE', 'TIME_MATERIAL', 'MILESTONE'].includes(poType_code)) {
                return req.error(400, 'Vendor PO Item type must be one of: FIXED_PRICE, TIME_MATERIAL, MILESTONE.');
            }
        });
    }
}

module.exports = { registerInvoicesHandlers };
