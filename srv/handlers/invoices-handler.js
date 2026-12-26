const cds = require('@sap/cds');
const { assertPartnerActive, transitionStatus } = require('./workflow-helper');
const {
    toMinor,
    fromMinor,
    computePaymentAllocation,
    assertSameCurrency,
    getIndianFiscalYear
} = require('../lib/financial-engine');
const { determineSupplyType } = require('../lib/tax-engine');

function validateInvoiceGstFields(req, d) {
    if (!d) return;
    const cgst = toMinor(d.cgstAmount || 0);
    const sgst = toMinor(d.sgstAmount || 0);
    const igst = toMinor(d.igstAmount || 0);
    const utgst = toMinor(d.utgstAmount || 0);
    const hasSplitGst = cgst > 0n || sgst > 0n || igst > 0n || utgst > 0n;
    if (!hasSplitGst) return;

    let computedSupplyType = d.supplyType;
    if (!computedSupplyType) {
        if (!d.supplierStateCode || !d.placeOfSupplyStateCode) {
            return req.error(400, 'Both supplierStateCode and placeOfSupplyStateCode (Place of Supply) are required when GST split amounts are provided.');
        }
        computedSupplyType = determineSupplyType({
            supplierStateCode: d.supplierStateCode,
            placeOfSupplyStateCode: d.placeOfSupplyStateCode
        });
        d.supplyType = computedSupplyType;
    } else if (d.supplierStateCode && d.placeOfSupplyStateCode) {
        const expected = determineSupplyType({
            supplierStateCode: d.supplierStateCode,
            placeOfSupplyStateCode: d.placeOfSupplyStateCode
        });
        if (computedSupplyType === 'INTRA_STATE' && expected === 'INTER_STATE') {
            return req.error(400, `Invalid supplyType 'INTRA_STATE' for different states (${d.supplierStateCode} -> ${d.placeOfSupplyStateCode}).`);
        }
        if (computedSupplyType === 'INTER_STATE' && expected === 'INTRA_STATE') {
            return req.error(400, `Invalid supplyType 'INTER_STATE' for same state (${d.supplierStateCode} -> ${d.placeOfSupplyStateCode}).`);
        }
    }

    if ((computedSupplyType === 'INTRA_STATE' || computedSupplyType === 'UT') && igst > 0n) {
        return req.error(400, `IGST cannot be charged on '${computedSupplyType}' supply. Use CGST + SGST/UTGST.`);
    }
    if ((computedSupplyType === 'INTER_STATE' || computedSupplyType === 'EXPORT' || computedSupplyType === 'SEZ') && (cgst > 0n || sgst > 0n || utgst > 0n)) {
        return req.error(400, `CGST/SGST/UTGST cannot be charged on '${computedSupplyType}' supply. Use IGST.`);
    }
}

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

function registerInvoicesHandlers(srv) {
    const {
        CustomerContracts,
        VendorContracts,
        VendorPOs,
        CustomerInvoices,
        CustomerInvoiceItems,
        VendorInvoices,
        VendorInvoiceItems,
        Timesheets
    } = srv.entities;

    const db = cds.entities('contractmanagement');
    const CustomerContractItems = db.CustomerContractItems;
    const CustomerPOItems = db.CustomerPOItems;
    const VendorPOItems = db.VendorPOItems;
    const ProjectAssignments = db.ProjectAssignments;
    const Consultants = db.Consultants;
    const dbCustomerContracts = db.CustomerContracts;

    if (CustomerInvoices) {

    // =========================================================================
    // CUSTOMER INVOICE (Accounts Receivable) — Sell-Side
    // =========================================================================

    // Helper: release Timesheets linked to specific draft invoice item IDs or invoice ID
    async function releaseTimesheetsForItems(itemIds) {
        if (!Array.isArray(itemIds) || itemIds.length === 0) return;
        await UPDATE(Timesheets)
            .set({ customerInvoiceItem_ID: null, customerInvoice_ID: null })
            .where({ customerInvoiceItem_ID: { in: itemIds } });
    }

    async function releaseTimesheetsForDraftInvoice(draftId) {
        if (!draftId) return;
        const draftItems = await SELECT.from(CustomerInvoiceItems.drafts).where({ invoice_ID: draftId });
        const draftItemIds = draftItems.map(item => item.ID).filter(Boolean);
        await releaseTimesheetsForItems(draftItemIds);
        await UPDATE(Timesheets)
            .set({ customerInvoiceItem_ID: null, customerInvoice_ID: null })
            .where({ customerInvoice_ID: draftId });
    }

    // ─── Financial Records Protection: Cancel instead of Delete ──────────────
    srv.before('DELETE', CustomerInvoices, async (req) => {
        const id = req.data?.ID || (req.params?.[0]?.ID || req.params?.[0]);
        if (!id) return;
        const inv = await SELECT.one.from(CustomerInvoices).columns('ID', 'status_code', 'paidAmount').where({ ID: id });
        if (!inv) return;
        if (inv.status_code !== 'DRAFT' || Number(inv.paidAmount || 0) > 0) {
            return req.reject(409, `Cannot delete Customer Invoice in status '${inv.status_code}'. Financial records must be cancelled instead.`);
        }
    });

    if (VendorInvoices) {
        srv.before('DELETE', VendorInvoices, async (req) => {
            const id = req.data?.ID || (req.params?.[0]?.ID || req.params?.[0]);
            if (!id) return;
            const inv = await SELECT.one.from(VendorInvoices).columns('ID', 'status_code', 'paidAmount').where({ ID: id });
            if (!inv) return;
            if (!['DRAFT', 'RECEIVED'].includes(inv.status_code) || Number(inv.paidAmount || 0) > 0) {
                return req.reject(409, `Cannot delete Vendor Invoice in status '${inv.status_code}'. Financial records must be cancelled instead.`);
            }
        });
    }

    /**
     * Draft-only handlers (registered only when @odata.draft.enabled is active).
     */
    if (CustomerInvoices.drafts && CustomerInvoiceItems.drafts) {
    srv.before('DELETE', CustomerInvoices.drafts, async (req) => {
        const draftId = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
        await releaseTimesheetsForDraftInvoice(draftId);
    });

    /**
     * Release timesheets when a draft CustomerInvoiceItem is removed.
     */
    srv.before('DELETE', CustomerInvoiceItems.drafts, async (req) => {
        const itemId = req.data?.ID || req.params?.[0]?.ID || req.params?.[0];
        if (itemId) {
            await releaseTimesheetsForItems([itemId]);
        }
    });

    /**
     * Draft PATCH handler: when customerContract_ID changes in a CustomerInvoice draft,
     * release prior draft-linked timesheets, auto-link eligible APPROVED timesheets,
     * and compute totalAmount from customSellRate × hoursWorked.
     */
    srv.after('UPDATE', CustomerInvoices.drafts, async (data, req) => {
        const hasContractField = (req.data && Object.prototype.hasOwnProperty.call(req.data, 'customerContract_ID'))
            || (data && Object.prototype.hasOwnProperty.call(data, 'customerContract_ID'));
        if (!hasContractField) return;

        const contractId = (req.data && Object.prototype.hasOwnProperty.call(req.data, 'customerContract_ID'))
            ? req.data.customerContract_ID
            : data.customerContract_ID;

        const draftId = (data && data.ID) || (req.data && req.data.ID) || req.params?.[0]?.ID || req.params?.[0];
        if (!draftId) return;

        // Detach any timesheets previously linked to this draft invoice or its items
        await releaseTimesheetsForDraftInvoice(draftId);

        // Purge existing draft invoice items
        await DELETE.from(CustomerInvoiceItems.drafts).where({ invoice_ID: draftId });

        if (!contractId) {
            // Contract was cleared – reset computed fields
            await UPDATE(CustomerInvoices.drafts)
                .set({ project_ID: null, totalAmount: 0, currency_code: null })
                .where({ ID: draftId });
            return;
        }

        const contract = await SELECT.one.from(dbCustomerContracts).where({ ID: contractId });
        if (!contract || !contract.project_ID) return;

        const contractItems = await SELECT.from(CustomerContractItems).where({ contract_ID: contractId });
        if (contractItems.length === 0) {
            await UPDATE(CustomerInvoices.drafts)
                .set({ project_ID: contract.project_ID, totalAmount: 0, currency_code: contract.currency_code })
                .where({ ID: draftId });
            return;
        }
        const defaultContractItem = contractItems[0];

        // Find APPROVED timesheets for this project that are not yet billed (customerInvoiceItem_ID is null)
        const eligibleTimesheets = await SELECT.from(Timesheets).where({
            project_ID: contract.project_ID,
            status_code: 'APPROVED',
            customerInvoiceItem_ID: null
        });

        // Get project assignments to look up customSellRate
        const assignments = await SELECT.from(ProjectAssignments).where({
            project_ID: contract.project_ID
        });
        const consultantIds = assignments.map(a => a.consultant_ID);
        const consultants = consultantIds.length > 0
            ? await SELECT.from(Consultants).where({ ID: { in: consultantIds } })
            : [];

        // Group the eligible timesheets by consultant
        const timesheetsByConsultant = {};
        for (const ts of eligibleTimesheets) {
            if (!timesheetsByConsultant[ts.consultant_ID]) {
                timesheetsByConsultant[ts.consultant_ID] = [];
            }
            timesheetsByConsultant[ts.consultant_ID].push(ts);
        }

        // Fetch parent draft details for draft administrative data mapping
        const parentDraft = await SELECT.one.from(CustomerInvoices.drafts).where({ ID: draftId });
        const draftUUID = parentDraft ? parentDraft.DraftAdministrativeData_DraftUUID : null;

        let itemSeq = 10;
        let totalAmount = 0;
        const invoiceItemsToInsert = [];
        const timesheetUpdates = [];

        for (const consultantId in timesheetsByConsultant) {
            const consultantTs = timesheetsByConsultant[consultantId];
            const assign = assignments.find(a => a.consultant_ID === consultantId);
            const consultant = consultants.find(c => c.ID === consultantId);
            const consultantName = consultant ? `${consultant.firstName} ${consultant.lastName}` : 'Consultant';
            
            const rate = assign ? parseFloat(assign.customSellRate || 0) : 0;
            const quantity = consultantTs.reduce((sum, ts) => sum + parseFloat(ts.hoursWorked || 0), 0);
            const amount = parseFloat((quantity * rate).toFixed(2));
            totalAmount += amount;

            const itemId = cds.utils.uuid();

            // Check if there is a matching PO item for this contract item
            let customerPOItem_ID = null;
            if (data.customerPO_ID) {
                const poItem = await SELECT.one.from(CustomerPOItems).where({
                    po_ID: data.customerPO_ID,
                    contractItem_ID: defaultContractItem.ID
                });
                if (poItem) customerPOItem_ID = poItem.ID;
            }

            invoiceItemsToInsert.push({
                ID: itemId,
                invoice_ID: draftId,
                itemNumber: String(itemSeq),
                description: `Consulting Services - ${consultantName}`,
                quantity: quantity,
                rate: rate,
                amount: amount,
                project_ID: contract.project_ID,
                customerContractItem_ID: defaultContractItem.ID,
                customerPOItem_ID: customerPOItem_ID,
                DraftAdministrativeData_DraftUUID: draftUUID
            });

            // Mark timesheets to update their customerInvoiceItem_ID and helper customerInvoice_ID
            for (const ts of consultantTs) {
                timesheetUpdates.push({
                    timesheetId: ts.ID,
                    customerInvoiceItem_ID: itemId,
                    customerInvoice_ID: draftId
                });
            }

            itemSeq += 10;
        }

        if (invoiceItemsToInsert.length > 0) {
            await INSERT.into(CustomerInvoiceItems.drafts).entries(invoiceItemsToInsert);
            
            // Update the timesheets with their linked invoice item ID and helper invoice ID
            for (const update of timesheetUpdates) {
                await UPDATE(Timesheets)
                    .set({
                        customerInvoiceItem_ID: update.customerInvoiceItem_ID,
                        customerInvoice_ID: update.customerInvoice_ID
                    })
                    .where({ ID: update.timesheetId });
            }
        }

        await UPDATE(CustomerInvoices.drafts)
            .set({
                project_ID: contract.project_ID,
                customer_ID: contract.customer_ID,
                totalAmount: parseFloat(totalAmount.toFixed(2)),
                currency_code: contract.currency_code
            })
            .where({ ID: draftId });
    });
    } // end draft-only handlers

    /**
     * Before activation of a CustomerInvoice: validate contract cap and PO allocation.
     */
    srv.before(['CREATE', 'UPDATE', 'PATCH'], CustomerInvoices, async (req) => {
        if (req.target.isDraft) return;
        const currentInvId = req.data?.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        // Block direct mutation of payment settlement fields always
        if (req.event !== 'CREATE' && req.data) {
            if (Object.prototype.hasOwnProperty.call(req.data, 'paidAmount') ||
                Object.prototype.hasOwnProperty.call(req.data, 'paidAt')) {
                return req.reject(403, 'Direct modification of paidAmount or paidAt is forbidden. Use recordPayment or reversePayment.');
            }
        }

        // Lock financial & relationship fields once invoice leaves DRAFT
        if ((req.event === 'UPDATE' || req.event === 'PATCH') && currentInvId) {
            const existingInv = await SELECT.one.from(CustomerInvoices).where({ ID: currentInvId });
            if (existingInv && existingInv.status_code !== 'DRAFT') {
                for (const field of LOCKED_CI_FIELDS) {
                    if (Object.prototype.hasOwnProperty.call(req.data, field)) {
                        const changed = String(req.data[field] ?? '') !== String(existingInv[field] ?? '');
                        if (changed) {
                            return req.reject(403, `Cannot modify '${field}' on Customer Invoice in status '${existingInv.status_code}'. Historical financial records are immutable.`);
                        }
                    }
                }
                return;
            }
        }

        if (req.event === 'CREATE') {
            await assertPartnerActive(req, req.data?.customer_ID, 'Customer Invoice');
            if (req.errors?.length) return;
        }

        const { customerContract_ID, customerPO_ID, customer_ID, currency_code } = req.data;
        if (!customerContract_ID) {
            return req.error(400, 'Customer Invoice must be linked to a Customer Contract.');
        }

        const contract = dbCustomerContracts
            ? await SELECT.one.from(dbCustomerContracts).where({ ID: customerContract_ID })
            : null;
        if (contract) {
            if (customer_ID && contract.customer_ID && customer_ID !== contract.customer_ID) {
                return req.error(400, 'Customer Invoice customer does not match the linked Customer Contract.');
            }
            if (currency_code && contract.currency_code) {
                try {
                    assertSameCurrency(contract.currency_code, currency_code, 'Customer Invoice currency');
                } catch (e) {
                    return req.error(400, e.message);
                }
            }
        }

        if (customerPO_ID) {
            const dbCPO = cds.entities('contractmanagement').CustomerPOs;
            const cpo = dbCPO ? await SELECT.one.from(dbCPO).columns('poNumber', 'status_code', 'customerContract_ID').where({ ID: customerPO_ID }) : null;
            if (cpo && cpo.status_code === 'CLOSED') {
                return req.error(400, `Cannot invoice against CLOSED Customer PO '${cpo.poNumber || customerPO_ID}'.`);
            }
            if (cpo && cpo.customerContract_ID && cpo.customerContract_ID !== customerContract_ID) {
                return req.error(400, 'Selected Customer PO does not belong to the linked Customer Contract.');
            }
        }

        // Capture fiscal year automatically if missing
        if (!req.data.fiscalYear && (req.data.billingPeriodEnd || req.data.dueDate)) {
            req.data.fiscalYear = getIndianFiscalYear(req.data.billingPeriodEnd || req.data.dueDate);
        }

        // Validate GST split & Place of Supply consistency when GST split fields are supplied
        validateInvoiceGstFields(req, req.data);
        if (req.errors?.length) return;

        let items = req.data.items;
        if (!items || items.length === 0) {
            const table = req.target.isDraft ? CustomerInvoiceItems.drafts : CustomerInvoiceItems;
            items = currentInvId ? await SELECT.from(table).where({ invoice_ID: currentInvId }) : [];
        }

        if (!items || items.length === 0) {
            return req.error(400, 'Customer Invoice must have at least one line item.');
        }

        // Sum all saved invoices except CANCELLED (includes unsent DRAFT invoices)
        const priorWhere = { status_code: { '!=': 'CANCELLED' } };
        if (currentInvId) priorWhere.ID = { '!=': currentInvId };
        const priorInvoices = await SELECT.from(CustomerInvoices).columns('ID').where(priorWhere);
        const priorInvIds = priorInvoices.map(i => i.ID);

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
            const totalBilledMinor = priorSumMinor + itemAmtMinor;

            if (totalBilledMinor > targetMinor) {
                return req.error(400,
                    `Invoice item amount (${fromMinor(itemAmtMinor)}) plus previously billed (${fromMinor(priorSumMinor)}) ` +
                    `exceeds the Customer Contract Item cap of ${fromMinor(targetMinor)}.`
                );
            }

            // If a CustomerPOItem is linked, also validate against PO item allocation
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

    // ─── Customer Invoice workflow actions (send / cancel / recordPayment / overdue) ──
    const dbCI = cds.entities('contractmanagement').CustomerInvoices;
    if (CustomerInvoices && dbCI) {
        srv.on('sendInvoice', CustomerInvoices, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity: dbCI, entityName: 'CustomerInvoices', id,
                allowedFrom: ['DRAFT'], toStatus: 'SENT',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });

        srv.on('cancel', CustomerInvoices, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            const updated = await transitionStatus({
                req, dbEntity: dbCI, entityName: 'CustomerInvoices', id,
                allowedFrom: ['DRAFT', 'SENT', 'OVERDUE'], toStatus: 'CANCELLED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
            if (updated) {
                const items = await SELECT.from(CustomerInvoiceItems).columns('ID').where({ invoice_ID: id });
                const itemIds = items.map(i => i.ID);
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

        srv.on('recordPayment', CustomerInvoices, async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can record payments.');
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            const inv = await SELECT.one.from(dbCI).where({ ID: id });
            if (!inv) return req.error(404, 'Customer Invoice not found.');
            if (!['SENT', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status_code)) {
                return req.reject(409, `Cannot record payment for invoice in status '${inv.status_code}'.`);
            }

            let alloc;
            try {
                alloc = computePaymentAllocation({
                    invoiceTotal: inv.totalAmount,
                    alreadyPaid: inv.paidAmount || 0,
                    paymentAmount: req.data?.amount
                });
            } catch (e) {
                return req.error(400, e.message);
            }

            const nowIso = new Date().toISOString();
            const payDate = req.data?.paymentDate || nowIso.slice(0, 10);
            const expectedPaid = inv.paidAmount ?? 0;
            const extraSet = {
                paidAmount: alloc.newPaid,
                outstandingAmount: alloc.outstandingAfter,
                status_code: alloc.nextStatus
            };
            if (alloc.nextStatus === 'PAID') extraSet.paidAt = nowIso;

            // Atomic conditional update prevents concurrent double-overpayment
            const updatedRows = await UPDATE(dbCI).set(extraSet).where({
                ID: id,
                status_code: inv.status_code,
                paidAmount: expectedPaid
            });
            if (typeof updatedRows === 'number' && updatedRows === 0) {
                return req.reject(409, 'Concurrent payment detected on this Customer Invoice. Please retry.');
            }

            const { Payments, StatusHistory } = cds.entities('contractmanagement');
            if (Payments) {
                await INSERT.into(Payments).entries({
                    ID: cds.utils.uuid(),
                    invoiceType: 'CUSTOMER',
                    invoiceId: id,
                    paymentDate: payDate,
                    amount: fromMinor(alloc.paymentMinor),
                    tdsAmount: '0.00',
                    netAmount: fromMinor(alloc.paymentMinor),
                    currency_code: inv.currency_code || 'INR',
                    method: req.data?.method || null,
                    referenceNo: req.data?.referenceNo || null,
                    status: 'POSTED',
                    reason: req.data?.reason || null
                });
            }
            if (StatusHistory) {
                await INSERT.into(StatusHistory).entries({
                    ID: cds.utils.uuid(),
                    entityName: 'CustomerInvoices',
                    entityId: id,
                    fromStatus: inv.status_code,
                    toStatus: alloc.nextStatus,
                    changedBy: req.user.id || 'system',
                    changedAt: nowIso,
                    reason: req.data?.reason || `Payment of ${fromMinor(alloc.paymentMinor)}`
                });
            }
            return await SELECT.one.from(dbCI).where({ ID: id });
        });

        srv.on('reversePayment', CustomerInvoices, async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can reverse payments.');
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            const paymentId = req.data?.paymentId;
            const reason = String(req.data?.reason || '').trim();
            if (!paymentId) return req.error(400, 'paymentId is required.');
            if (!reason) return req.error(400, 'A reason is required when reversing a payment.');

            const { Payments, StatusHistory } = cds.entities('contractmanagement');
            const orig = Payments ? await SELECT.one.from(Payments).where({ ID: paymentId, invoiceType: 'CUSTOMER', invoiceId: id }) : null;
            if (!orig) return req.error(404, 'Payment entry not found for this Customer Invoice.');
            if (orig.status === 'REVERSED') return req.reject(409, 'This payment has already been reversed.');

            const inv = await SELECT.one.from(dbCI).where({ ID: id });
            if (!inv) return req.error(404, 'Customer Invoice not found.');

            const oldPaidMinor = toMinor(inv.paidAmount || 0);
            const revAmtMinor = toMinor(orig.amount || 0);
            const newPaidMinor = oldPaidMinor - revAmtMinor > 0n ? oldPaidMinor - revAmtMinor : 0n;
            const totalMinor = toMinor(inv.totalAmount || 0);
            const outstandingMinor = totalMinor - newPaidMinor;
            const nextStatus = newPaidMinor === 0n ? 'SENT' : 'PARTIALLY_PAID';
            const nowIso = new Date().toISOString();

            await UPDATE(Payments).set({ status: 'REVERSED' }).where({ ID: paymentId });
            await INSERT.into(Payments).entries({
                ID: cds.utils.uuid(),
                invoiceType: 'CUSTOMER',
                invoiceId: id,
                paymentDate: nowIso.slice(0, 10),
                amount: fromMinor(-revAmtMinor),
                tdsAmount: '0.00',
                netAmount: fromMinor(-revAmtMinor),
                currency_code: orig.currency_code,
                method: orig.method,
                referenceNo: orig.referenceNo,
                status: 'POSTED',
                reversalOf_ID: paymentId,
                reason
            });
            await UPDATE(dbCI).set({
                paidAmount: fromMinor(newPaidMinor),
                outstandingAmount: fromMinor(outstandingMinor),
                status_code: nextStatus,
                paidAt: nextStatus === 'PAID' ? inv.paidAt : null
            }).where({ ID: id });

            if (StatusHistory) {
                await INSERT.into(StatusHistory).entries({
                    ID: cds.utils.uuid(),
                    entityName: 'CustomerInvoices',
                    entityId: id,
                    fromStatus: inv.status_code,
                    toStatus: nextStatus,
                    changedBy: req.user.id || 'system',
                    changedAt: nowIso,
                    reason: `Payment reversed: ${reason}`
                });
            }
            return await SELECT.one.from(dbCI).where({ ID: id });
        });

        srv.on('markOverdueInvoices', async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can run overdue check.');
            }
            const today = new Date().toISOString().slice(0, 10);
            const overdue = await SELECT.from(dbCI).columns('ID').where({
                status_code: { in: ['SENT', 'PARTIALLY_PAID'] },
                dueDate: { '<': today }
            });
            for (const row of overdue) {
                await transitionStatus({
                    req, dbEntity: dbCI, entityName: 'CustomerInvoices', id: row.ID,
                    allowedFrom: ['SENT', 'PARTIALLY_PAID'], toStatus: 'OVERDUE',
                    allowedRoles: ['Admin'], reason: 'Auto-marked overdue past dueDate'
                });
            }
            return { overdueCount: overdue.length };
        });
    }

    // ─── ABAC: Scope CustomerInvoice reads for Partner users ─────────────────
    srv.before('READ', CustomerInvoices, async (req) => {
        const isAdmin  = req.user && req.user.is('Admin');
        const isPartner = req.user && req.user.is('Partner');
        const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (!isAdmin && isPartner && bpId) {
            req.query.where({ customer_ID: bpId });
        }
    });

    // =========================================================================
    // VENDOR INVOICE (Accounts Payable) — Buy-Side
    // =========================================================================

    /**
     * Before creating/updating a VendorInvoice (on activation):
     * validate that the submitted amount does not exceed remaining VendorPO headroom.
     */
    srv.before(['CREATE', 'UPDATE', 'PATCH'], VendorInvoices, async (req) => {
        if (req.target.isDraft) return;
        const currentInvId = req.data?.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        if (req.event !== 'CREATE' && req.data) {
            if (Object.prototype.hasOwnProperty.call(req.data, 'paidAmount') ||
                Object.prototype.hasOwnProperty.call(req.data, 'paidAt')) {
                return req.reject(403, 'Direct modification of paidAmount or paidAt is forbidden. Use pay or reversePayment.');
            }
        }

        if ((req.event === 'UPDATE' || req.event === 'PATCH') && currentInvId) {
            const existingInv = await SELECT.one.from(VendorInvoices).where({ ID: currentInvId });
            if (existingInv && !['DRAFT', 'RECEIVED'].includes(existingInv.status_code)) {
                for (const field of LOCKED_VI_FIELDS) {
                    if (Object.prototype.hasOwnProperty.call(req.data, field)) {
                        const changed = String(req.data[field] ?? '') !== String(existingInv[field] ?? '');
                        if (changed) {
                            return req.reject(403, `Cannot modify '${field}' on Vendor Invoice in status '${existingInv.status_code}'. Historical financial records are immutable.`);
                        }
                    }
                }
                return;
            }
        }

        if (req.event === 'CREATE') {
            await assertPartnerActive(req, req.data?.vendor_ID, 'Vendor Invoice');
            if (req.errors?.length) return;
        }

        const { vendorPO_ID, vendorContract_ID, totalAmount, vendor_ID, vendorInvoiceRef, currency_code } = req.data;

        // Reject duplicate vendorInvoiceRef from the same vendor
        if (vendor_ID && vendorInvoiceRef) {
            const dupWhere = { vendor_ID, vendorInvoiceRef, status_code: { '!=': 'CANCELLED' } };
            if (currentInvId) dupWhere.ID = { '!=': currentInvId };
            const dup = await SELECT.one.from(VendorInvoices).columns('ID').where(dupWhere);
            if (dup) {
                return req.error(409, `Duplicate vendor invoice reference '${vendorInvoiceRef}' for this vendor.`);
            }
        }
        if (!vendorContract_ID) {
            return req.error(400, 'Vendor Invoice must be linked to a Vendor Contract.');
        }
        if (!vendorPO_ID) {
            return req.error(400, 'Vendor Invoice must be linked to a Vendor PO.');
        }
        const dbVC = cds.entities('contractmanagement').VendorContracts;
        const vc = dbVC ? await SELECT.one.from(dbVC).where({ ID: vendorContract_ID }) : null;
        if (vc) {
            if (vendor_ID && vc.vendor_ID && vendor_ID !== vc.vendor_ID) {
                return req.error(400, 'Vendor Invoice vendor does not match the linked Vendor Contract.');
            }
            if (currency_code && vc.currency_code) {
                try {
                    assertSameCurrency(vc.currency_code, currency_code, 'Vendor Invoice currency');
                } catch (e) {
                    return req.error(400, e.message);
                }
            }
        }
        const dbVPO = cds.entities('contractmanagement').VendorPOs;
        const vpo = dbVPO ? await SELECT.one.from(dbVPO).columns('poNumber', 'status_code', 'vendorContract_ID').where({ ID: vendorPO_ID }) : null;
        if (vpo && vpo.status_code === 'CLOSED') {
            return req.error(400, `Cannot invoice against CLOSED Vendor PO '${vpo.poNumber || vendorPO_ID}'.`);
        }
        if (vpo && vpo.vendorContract_ID && vpo.vendorContract_ID !== vendorContract_ID) {
            return req.error(400, 'Selected Vendor PO does not belong to the linked Vendor Contract.');
        }
        if (!totalAmount || toMinor(totalAmount) <= 0n) {
            return req.error(400, 'Vendor Invoice must have a positive total amount.');
        }

        validateInvoiceGstFields(req, req.data);
        if (req.errors?.length) return;

        let items = req.data.items;
        if (!items || items.length === 0) {
            const table = req.target.isDraft ? VendorInvoiceItems.drafts : VendorInvoiceItems;
            items = currentInvId ? await SELECT.from(table).where({ invoice_ID: currentInvId }) : [];
        }

        if (!items || items.length === 0) {
            return req.error(400, 'Vendor Invoice must have at least one line item.');
        }

        // Sum all saved vendor invoices except CANCELLED (includes unsent DRAFT invoices)
        const priorWhere = { status_code: { '!=': 'CANCELLED' } };
        if (currentInvId) priorWhere.ID = { '!=': currentInvId };
        const priorInvoices = await SELECT.from(VendorInvoices).columns('ID').where(priorWhere);
        const priorInvIds = priorInvoices.map(i => i.ID);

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
            const orderedMinor = toMinor(poItem.orderedAmount || 0);
            const remainingMinor = orderedMinor - priorSumMinor;

            if (itemAmtMinor > remainingMinor) {
                return req.error(400,
                    `Vendor Invoice Item amount (${fromMinor(itemAmtMinor)}) exceeds the remaining Vendor PO Item headroom of ` +
                    `${fromMinor(remainingMinor)}.`
                );
            }
        }
    });

    // ─── Vendor Invoice workflow actions (approve / pay / cancel) ────────────
    const dbVI = cds.entities('contractmanagement').VendorInvoices;
    if (VendorInvoices && dbVI) {
        srv.on('approve', VendorInvoices, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity: dbVI, entityName: 'VendorInvoices', id,
                allowedFrom: ['RECEIVED', 'DRAFT'], toStatus: 'APPROVED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });
        srv.on('pay', VendorInvoices, async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can pay vendor invoices.');
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            const inv = await SELECT.one.from(dbVI).where({ ID: id });
            if (!inv) return req.error(404, 'Vendor Invoice not found.');
            if (!['APPROVED', 'PARTIALLY_PAID'].includes(inv.status_code)) {
                return req.reject(409, `Cannot pay Vendor Invoice in status '${inv.status_code}'.`);
            }
            const alreadyPaidMinor = toMinor(inv.paidAmount || 0);
            const totalMinor = toMinor(inv.totalAmount || 0);
            const tdsArg = req.data?.tdsAmount !== undefined && req.data?.tdsAmount !== null ? req.data.tdsAmount : 0;
            const payArg = (req.data?.amount !== undefined && req.data?.amount !== null)
                ? req.data.amount
                : fromMinor(totalMinor - alreadyPaidMinor - toMinor(tdsArg));

            let alloc;
            try {
                alloc = computePaymentAllocation({
                    invoiceTotal: inv.totalAmount,
                    alreadyPaid: inv.paidAmount || 0,
                    paymentAmount: payArg,
                    tdsAmount: tdsArg
                });
            } catch (e) {
                return req.error(400, e.message);
            }

            const nowIso = new Date().toISOString();
            const payDate = req.data?.paymentDate || nowIso.slice(0, 10);
            const expectedPaid = inv.paidAmount ?? 0;
            const extraSet = {
                paidAmount: alloc.newPaid,
                outstandingAmount: alloc.outstandingAfter,
                status_code: alloc.nextStatus
            };
            if (alloc.nextStatus === 'PAID') extraSet.paidAt = nowIso;

            const updatedRows = await UPDATE(dbVI).set(extraSet).where({
                ID: id,
                status_code: inv.status_code,
                paidAmount: expectedPaid
            });
            if (typeof updatedRows === 'number' && updatedRows === 0) {
                return req.reject(409, 'Concurrent payment detected on this Vendor Invoice. Please retry.');
            }

            const { Payments, StatusHistory } = cds.entities('contractmanagement');
            if (Payments) {
                await INSERT.into(Payments).entries({
                    ID: cds.utils.uuid(),
                    invoiceType: 'VENDOR',
                    invoiceId: id,
                    paymentDate: payDate,
                    amount: fromMinor(alloc.settlementMinor),
                    tdsAmount: fromMinor(alloc.tdsMinor),
                    netAmount: fromMinor(alloc.paymentMinor),
                    currency_code: inv.currency_code || 'INR',
                    method: req.data?.method || null,
                    referenceNo: req.data?.referenceNo || null,
                    status: 'POSTED',
                    reason: req.data?.reason || 'Vendor payment completed'
                });
            }
            if (StatusHistory) {
                await INSERT.into(StatusHistory).entries({
                    ID: cds.utils.uuid(),
                    entityName: 'VendorInvoices',
                    entityId: id,
                    fromStatus: inv.status_code,
                    toStatus: alloc.nextStatus,
                    changedBy: req.user.id || 'system',
                    changedAt: nowIso,
                    reason: req.data?.reason || 'Vendor payment completed'
                });
            }
            return await SELECT.one.from(dbVI).where({ ID: id });
        });
        srv.on('reversePayment', VendorInvoices, async (req) => {
            if (!req.user || !req.user.is('Admin')) {
                return req.reject(403, 'Only Administrators can reverse payments.');
            }
            const id = req.params?.[0]?.ID || req.params?.[0];
            const paymentId = req.data?.paymentId;
            const reason = String(req.data?.reason || '').trim();
            if (!paymentId) return req.error(400, 'paymentId is required.');
            if (!reason) return req.error(400, 'A reason is required when reversing a payment.');

            const { Payments, StatusHistory } = cds.entities('contractmanagement');
            const orig = Payments ? await SELECT.one.from(Payments).where({ ID: paymentId, invoiceType: 'VENDOR', invoiceId: id }) : null;
            if (!orig) return req.error(404, 'Payment entry not found for this Vendor Invoice.');
            if (orig.status === 'REVERSED') return req.reject(409, 'This payment has already been reversed.');

            const inv = await SELECT.one.from(dbVI).where({ ID: id });
            if (!inv) return req.error(404, 'Vendor Invoice not found.');

            const oldPaidMinor = toMinor(inv.paidAmount || 0);
            const revAmtMinor = toMinor(orig.amount || 0);
            const revTdsMinor = toMinor(orig.tdsAmount || 0);
            const revNetMinor = toMinor(orig.netAmount || 0);
            const newPaidMinor = oldPaidMinor - revAmtMinor > 0n ? oldPaidMinor - revAmtMinor : 0n;
            const totalMinor = toMinor(inv.totalAmount || 0);
            const nextStatus = newPaidMinor === 0n ? 'APPROVED' : 'PARTIALLY_PAID';
            const nowIso = new Date().toISOString();

            await UPDATE(Payments).set({ status: 'REVERSED' }).where({ ID: paymentId });
            await INSERT.into(Payments).entries({
                ID: cds.utils.uuid(),
                invoiceType: 'VENDOR',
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
            await UPDATE(dbVI).set({
                paidAmount: fromMinor(newPaidMinor),
                outstandingAmount: fromMinor(totalMinor - newPaidMinor),
                status_code: nextStatus,
                paidAt: nextStatus === 'PAID' ? inv.paidAt : null
            }).where({ ID: id });

            if (StatusHistory) {
                await INSERT.into(StatusHistory).entries({
                    ID: cds.utils.uuid(),
                    entityName: 'VendorInvoices',
                    entityId: id,
                    fromStatus: inv.status_code,
                    toStatus: nextStatus,
                    changedBy: req.user.id || 'system',
                    changedAt: nowIso,
                    reason: `Payment reversed: ${reason}`
                });
            }
            return await SELECT.one.from(dbVI).where({ ID: id });
        });
        srv.on('cancel', VendorInvoices, async (req) => {
            const id = req.params?.[0]?.ID || req.params?.[0];
            return transitionStatus({
                req, dbEntity: dbVI, entityName: 'VendorInvoices', id,
                allowedFrom: ['RECEIVED', 'DRAFT', 'APPROVED'], toStatus: 'CANCELLED',
                allowedRoles: ['Admin'], reason: req.data?.reason
            });
        });
    }

    // ─── ABAC: Scope VendorInvoice reads for Partner users ───────────────────
    srv.before('READ', VendorInvoices, async (req) => {
        const isAdmin  = req.user && req.user.is('Admin');
        const isPartner = req.user && req.user.is('Partner');
        const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (!isAdmin && isPartner && bpId) {
            req.query.where({ vendor_ID: bpId });
        }
    });

    } // end if (CustomerInvoices)

    // ─── ABAC: Scope CustomerContracts / VendorContracts (deny by default) ──
    if (CustomerContracts) {
        srv.before('READ', CustomerContracts, async (req) => {
            const isAdmin = req.user && req.user.is('Admin');
            if (isAdmin) return;
            const bpId = req.user && req.user.attr && req.user.attr.businessPartnerId;
            req.query.where(bpId ? { customer_ID: bpId } : { ID: '__NO_ACCESS__' });
        });
    }

    if (VendorContracts) {
        srv.before('READ', VendorContracts, async (req) => {
            const isAdmin = req.user && req.user.is('Admin');
            if (isAdmin) return;
            const bpId = req.user && req.user.attr && req.user.attr.businessPartnerId;
            req.query.where(bpId ? { vendor_ID: bpId } : { ID: '__NO_ACCESS__' });
        });
    }

    // ─── Validation for VendorPOItems type (moved from dead VendorPOs hook) ─
    const srvVPOI = srv.entities.VendorPOItems;
    if (srvVPOI) {
        srv.before(['CREATE', 'UPDATE', 'PATCH'], srvVPOI, async (req) => {
            const { poType_code } = req.data || {};
            if (poType_code !== undefined) {
                const validTypes = ['FIXED_PRICE', 'TIME_MATERIAL', 'MILESTONE'];
                if (!validTypes.includes(poType_code)) {
                    return req.error(400,
                        `Vendor PO Item type must be one of: ${validTypes.join(', ')}.`
                    );
                }
            }
        });
    }
}

module.exports = { registerInvoicesHandlers };
