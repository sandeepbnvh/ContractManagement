const cds = require('@sap/cds');
const { assertPartnerActive, transitionStatus } = require('./workflow-helper');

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
    srv.before(['CREATE', 'UPDATE'], CustomerInvoices, async (req) => {
        if (req.target.isDraft) return;
        if (req.event === 'CREATE') {
            await assertPartnerActive(req, req.data?.customer_ID, 'Customer Invoice');
            if (req.errors?.length) return;
        }

        const { customerContract_ID, customerPO_ID, totalAmount } = req.data;
        if (!customerContract_ID) {
            return req.error(400, 'Customer Invoice must be linked to a Customer Contract.');
        }
        if (customerPO_ID) {
            const dbCPO = cds.entities('contractmanagement').CustomerPOs;
            const cpo = dbCPO ? await SELECT.one.from(dbCPO).columns('poNumber', 'status_code').where({ ID: customerPO_ID }) : null;
            if (cpo && cpo.status_code === 'CLOSED') {
                return req.error(400, `Cannot invoice against CLOSED Customer PO '${cpo.poNumber || customerPO_ID}'.`);
            }
        }

        const currentInvId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        let items = req.data.items;
        if (!items || items.length === 0) {
            const table = req.target.isDraft ? CustomerInvoiceItems.drafts : CustomerInvoiceItems;
            items = await SELECT.from(table).where({ invoice_ID: currentInvId });
        }

        if (!items || items.length === 0) {
            return req.error(400, 'Customer Invoice must have at least one line item.');
        }

        // Sum all saved invoices except CANCELLED (includes unsent DRAFT invoices)
        const priorInvoices = await SELECT.from(CustomerInvoices).where({
            status_code: { '!=': 'CANCELLED' },
            ID: { '!=': currentInvId }
        });
        const priorInvIds = priorInvoices.map(i => i.ID);

        for (const item of items) {
            if (!item.customerContractItem_ID) {
                return req.error(400, 'Invoice item must be linked to a Customer Contract Item.');
            }
            
            const contractItem = await SELECT.one.from(CustomerContractItems).where({ ID: item.customerContractItem_ID });
            if (!contractItem) {
                return req.error(404, `Customer Contract Item with ID '${item.customerContractItem_ID}' not found.`);
            }

            const targetValue = parseFloat(contractItem.targetValue || 0);
            
            let priorSum = 0;
            if (priorInvIds.length > 0) {
                const priorItems = await SELECT.from(CustomerInvoiceItems).where({
                    customerContractItem_ID: item.customerContractItem_ID,
                    invoice_ID: { in: priorInvIds }
                });
                priorSum = priorItems.reduce((s, pi) => s + parseFloat(pi.amount || 0), 0);
            }
            const totalBilled = priorSum + parseFloat(item.amount || 0);

            if (totalBilled > targetValue) {
                return req.error(400,
                    `Invoice item amount (${item.amount}) plus previously billed (${priorSum.toFixed(2)}) ` +
                    `exceeds the Customer Contract Item cap of ${targetValue}.`
                );
            }

            // If a CustomerPOItem is linked, also validate against PO item allocation
            if (item.customerPOItem_ID) {
                const poItem = await SELECT.one.from(CustomerPOItems).where({ ID: item.customerPOItem_ID });
                if (poItem) {
                    const poAllocation = parseFloat(poItem.allocatedAmount || 0);
                    let priorPOSum = 0;
                    if (priorInvIds.length > 0) {
                        const priorPOItems = await SELECT.from(CustomerInvoiceItems).where({
                            customerPOItem_ID: item.customerPOItem_ID,
                            invoice_ID: { in: priorInvIds }
                        });
                        priorPOSum = priorPOItems.reduce((s, pi) => s + parseFloat(pi.amount || 0), 0);
                    }
                    if (priorPOSum + parseFloat(item.amount || 0) > poAllocation) {
                        return req.error(400,
                            `Invoice item amount (${item.amount}) plus previously billed against PO item (${priorPOSum.toFixed(2)}) ` +
                            `exceeds the Customer PO Item allocation of ${poAllocation.toFixed(2)}.`
                        );
                    }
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
            const amt = Number(req.data?.amount || 0);
            if (!(amt > 0)) {
                return req.error(400, 'Payment amount must be greater than zero.');
            }
            const inv = await SELECT.one.from(dbCI).where({ ID: id });
            if (!inv) return req.error(404, 'Customer Invoice not found.');
            if (!['SENT', 'PARTIALLY_PAID', 'OVERDUE'].includes(inv.status_code)) {
                return req.reject(409, `Cannot record payment for invoice in status '${inv.status_code}'.`);
            }
            const newPaid = Number((Number(inv.paidAmount || 0) + amt).toFixed(2));
            const total = Number(inv.totalAmount || 0);
            if (newPaid > total + 0.009) {
                return req.error(400, `Payment (${amt}) exceeds remaining balance (${(total - Number(inv.paidAmount || 0)).toFixed(2)}).`);
            }
            const toStatus = newPaid >= total - 0.009 ? 'PAID' : 'PARTIALLY_PAID';
            const extraSet = { paidAmount: newPaid };
            if (toStatus === 'PAID') extraSet.paidAt = new Date().toISOString();

            return transitionStatus({
                req, dbEntity: dbCI, entityName: 'CustomerInvoices', id,
                allowedFrom: ['SENT', 'PARTIALLY_PAID', 'OVERDUE'], toStatus,
                allowedRoles: ['Admin'], reason: req.data?.reason || `Payment of ${amt}`,
                extraSet
            });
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
    srv.before(['CREATE', 'UPDATE'], VendorInvoices, async (req) => {
        if (req.target.isDraft) return;
        if (req.event === 'CREATE') {
            await assertPartnerActive(req, req.data?.vendor_ID, 'Vendor Invoice');
            if (req.errors?.length) return;
        }

        const { vendorPO_ID, vendorContract_ID, totalAmount, vendor_ID, vendorInvoiceRef } = req.data;
        const currentInvId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        // Reject duplicate vendorInvoiceRef from the same vendor
        if (vendor_ID && vendorInvoiceRef) {
            const dupWhere = { vendor_ID, vendorInvoiceRef, status_code: { '!=': 'CANCELLED' } };
            if (currentInvId) dupWhere.ID = { '!=': currentInvId };
            const dup = await SELECT.one.from(VendorInvoices).columns('ID').where(dupWhere);
            if (dup) {
                return req.reject(409, `Duplicate vendor invoice reference '${vendorInvoiceRef}' for this vendor.`);
            }
        }
        if (!vendorContract_ID) {
            return req.error(400, 'Vendor Invoice must be linked to a Vendor Contract.');
        }
        if (!vendorPO_ID) {
            return req.error(400, 'Vendor Invoice must be linked to a Vendor PO.');
        }
        const dbVPO = cds.entities('contractmanagement').VendorPOs;
        const vpo = dbVPO ? await SELECT.one.from(dbVPO).columns('poNumber', 'status_code').where({ ID: vendorPO_ID }) : null;
        if (vpo && vpo.status_code === 'CLOSED') {
            return req.error(400, `Cannot invoice against CLOSED Vendor PO '${vpo.poNumber || vendorPO_ID}'.`);
        }
        if (!totalAmount || parseFloat(totalAmount) <= 0) {
            return req.error(400, 'Vendor Invoice must have a positive total amount.');
        }

        let items = req.data.items;
        if (!items || items.length === 0) {
            const table = req.target.isDraft ? VendorInvoiceItems.drafts : VendorInvoiceItems;
            items = await SELECT.from(table).where({ invoice_ID: currentInvId });
        }

        if (!items || items.length === 0) {
            return req.error(400, 'Vendor Invoice must have at least one line item.');
        }

        // Sum all saved vendor invoices except CANCELLED (includes unsent DRAFT invoices)
        const priorInvoices = await SELECT.from(VendorInvoices).where({
            status_code: { '!=': 'CANCELLED' },
            ID: { '!=': currentInvId }
        });
        const priorInvIds = priorInvoices.map(i => i.ID);

        for (const item of items) {
            if (!item.vendorPOItem_ID) {
                return req.error(400, 'Vendor Invoice Item must be linked to a Vendor PO Item.');
            }
            const poItem = await SELECT.one.from(VendorPOItems).where({ ID: item.vendorPOItem_ID });
            if (!poItem) {
                return req.error(404, `Vendor PO Item with ID '${item.vendorPOItem_ID}' not found.`);
            }

            let priorSum = 0;
            if (priorInvIds.length > 0) {
                const priorInvoiceItems = await SELECT.from(VendorInvoiceItems).where({
                    vendorPOItem_ID: item.vendorPOItem_ID,
                    invoice_ID: { in: priorInvIds }
                });
                priorSum = priorInvoiceItems.reduce((s, pi) => s + parseFloat(pi.amount || 0), 0);
            }
            const orderedAmount = parseFloat(poItem.orderedAmount || 0);
            const remaining = orderedAmount - priorSum;

            if (parseFloat(item.amount || 0) > remaining) {
                return req.error(400,
                    `Vendor Invoice Item amount (${item.amount}) exceeds the remaining Vendor PO Item headroom of ` +
                    `${remaining.toFixed(2)}.`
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
            const id = req.params?.[0]?.ID || req.params?.[0];
            const inv = await SELECT.one.from(dbVI).where({ ID: id });
            if (!inv) return req.error(404, 'Vendor Invoice not found.');
            return transitionStatus({
                req, dbEntity: dbVI, entityName: 'VendorInvoices', id,
                allowedFrom: ['APPROVED'], toStatus: 'PAID',
                allowedRoles: ['Admin'], reason: req.data?.reason || 'Vendor payment completed',
                extraSet: { paidAmount: inv.totalAmount, paidAt: new Date().toISOString() }
            });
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

    // ─── Customer Invoice Budget Guard: Enforce PO Item & Contract Headroom ─
    srv.before(['CREATE', 'SAVE'], CustomerInvoices, async (req) => {
        const invoice = req.data;
        if (!invoice) return;

        const items = invoice.items || [];
        for (const item of items) {
            if (item.customerPOItem_ID) {
                const poItem = await SELECT.one.from(CustomerPOItems).where({ ID: item.customerPOItem_ID });
                if (!poItem) {
                    return req.error(404, `Customer PO Item '${item.customerPOItem_ID}' not found.`);
                }
                const priorInvoices = await SELECT.from(CustomerInvoices).where({
                    ID: { '!=': invoice.ID || '' },
                    status_code: { '!=': 'CANCELLED' }
                });
                const priorInvIds = priorInvoices.map(i => i.ID);
                let priorSum = 0;
                if (priorInvIds.length > 0) {
                    const priorItems = await SELECT.from(CustomerInvoiceItems).where({
                        customerPOItem_ID: item.customerPOItem_ID,
                        invoice_ID: { in: priorInvIds }
                    });
                    priorSum = priorItems.reduce((s, pi) => s + parseFloat(pi.amount || 0), 0);
                }
                const remaining = parseFloat(poItem.allocatedAmount || 0) - priorSum;
                if (parseFloat(item.amount || 0) > remaining) {
                    return req.error(400,
                        `Customer Invoice Item amount (${item.amount}) exceeds remaining Customer PO Item balance (${remaining.toFixed(2)}).`
                    );
                }
            }
        }
    });
    } // end if (CustomerInvoices)

    // ─── ABAC: Scope CustomerContracts / VendorContracts ────────────────────
    if (CustomerContracts) {
        srv.before('READ', CustomerContracts, async (req) => {
            const isAdmin  = req.user && req.user.is('Admin');
            const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;
            if (!isAdmin && bpId) req.query.where({ customer_ID: bpId });
        });
    }

    if (VendorContracts) {
        srv.before('READ', VendorContracts, async (req) => {
            const isAdmin  = req.user && req.user.is('Admin');
            const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;
            if (!isAdmin && bpId) req.query.where({ vendor_ID: bpId });
        });
    }

    // ─── Validation for VendorPO type ────────────────────────────────────────
    if (VendorPOs) {
        srv.before(['CREATE', 'UPDATE'], VendorPOs, async (req) => {
            const { poType_code } = req.data;
            if (poType_code !== undefined) {
                const validTypes = ['FIXED_PRICE', 'TIME_MATERIAL', 'MILESTONE'];
                if (!validTypes.includes(poType_code)) {
                    return req.error(400,
                        `Vendor PO type must be one of: ${validTypes.join(', ')}.`
                    );
                }
            }
        });
    }
}

module.exports = { registerInvoicesHandlers };
