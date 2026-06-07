const cds = require('@sap/cds');

function registerInvoicesHandlers(srv) {
    const {
        CustomerContracts,
        CustomerPOs,
        CustomerInvoices,
        VendorContracts,
        VendorPOs,
        VendorInvoices,
        ProjectAssignments,
        Timesheets
    } = srv.entities;

    // =========================================================================
    // CUSTOMER INVOICE (Accounts Receivable) — Sell-Side
    // =========================================================================

    /**
     * Draft PATCH handler: when customerContract_ID changes in a CustomerInvoice draft,
     * auto-link eligible APPROVED timesheets and compute totalAmount from
     * customSellRate × hoursWorked.
     */
    srv.after('PATCH', CustomerInvoices, async (data, req) => {
        if (!req.target.isDraft) return;
        if (data.customerContract_ID === undefined) return;

        const draftId = data.ID || req.data.ID;

        // Detach any timesheets previously linked to this draft invoice
        await UPDATE(Timesheets)
            .set({ customerInvoice_ID: null })
            .where({ customerInvoice_ID: draftId });

        if (!data.customerContract_ID) {
            // Contract was cleared – reset computed fields
            await UPDATE(CustomerInvoices.drafts)
                .set({ project_ID: null, totalAmount: 0, currency_code: null })
                .where({ ID: draftId });
            return;
        }

        const contract = await SELECT.one.from(CustomerContracts).where({ ID: data.customerContract_ID });
        if (!contract || !contract.project_ID) return;

        // Find APPROVED timesheets for this project that are not yet billed
        const eligibleTimesheets = await SELECT.from(Timesheets).where({
            project_ID: contract.project_ID,
            status_code: 'APPROVED',
            customerInvoice_ID: null
        });

        if (eligibleTimesheets.length > 0) {
            await UPDATE(Timesheets)
                .set({ customerInvoice_ID: draftId })
                .where({ ID: { in: eligibleTimesheets.map(t => t.ID) } });
        }

        // Get project assignments to look up customSellRate
        const assignments = await SELECT.from(ProjectAssignments).where({
            project_ID: contract.project_ID
        });

        let totalAmount = 0;
        for (const ts of eligibleTimesheets) {
            const assign = assignments.find(a => a.consultant_ID === ts.consultant_ID);
            const rate = assign ? parseFloat(assign.customSellRate || 0) : 0;
            totalAmount += parseFloat(ts.hoursWorked || 0) * rate;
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

    /**
     * Before activation of a CustomerInvoice: validate contract cap and PO allocation.
     */
    srv.before(['CREATE', 'UPDATE'], CustomerInvoices, async (req) => {
        if (req.target.isDraft) return;

        const { customerContract_ID, totalAmount } = req.data;
        if (!customerContract_ID) {
            return req.error(400, 'Customer Invoice must be linked to a Customer Contract.');
        }
        if (!totalAmount || parseFloat(totalAmount) <= 0) {
            return req.error(400, 'Invoice must have at least one approved timesheet with a valid sell rate.');
        }

        const contract = await SELECT.one.from(CustomerContracts).where({ ID: customerContract_ID });
        if (!contract) {
            return req.error(404, `Customer Contract with ID '${customerContract_ID}' not found.`);
        }

        const contractValue = parseFloat(contract.totalValue || 0);
        const currentInvId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        // Sum prior non-draft invoices for this contract (excluding current)
        const priorInvoices = await SELECT.from(CustomerInvoices).where({
            customerContract_ID,
            status_code: { '!=': 'DRAFT' },
            ID: { '!=': currentInvId }
        });
        const priorSum = priorInvoices.reduce((s, i) => s + parseFloat(i.totalAmount || 0), 0);
        const totalBilled = priorSum + parseFloat(totalAmount);

        if (totalBilled > contractValue) {
            return req.error(400,
                `Invoice amount (${totalAmount}) plus previously billed (${priorSum.toFixed(2)}) ` +
                `exceeds the Customer Contract cap of ${contractValue}.`
            );
        }

        // If a CustomerPO is linked, also validate against PO allocation
        const customerPO_ID = req.data.customerPO_ID;
        if (customerPO_ID) {
            const po = await SELECT.one.from(CustomerPOs).where({ ID: customerPO_ID });
            if (po) {
                const poAllocation = parseFloat(po.allocatedAmount || 0);
                const priorAgainstPO = await SELECT.from(CustomerInvoices).where({
                    customerPO_ID,
                    status_code: { '!=': 'DRAFT' },
                    ID: { '!=': currentInvId }
                });
                const priorPOSum = priorAgainstPO.reduce((s, i) => s + parseFloat(i.totalAmount || 0), 0);
                if (priorPOSum + parseFloat(totalAmount) > poAllocation) {
                    return req.error(400,
                        `Invoice amount exceeds the remaining Customer PO allocation of ` +
                        `${(poAllocation - priorPOSum).toFixed(2)} ${po.currency_code}.`
                    );
                }
            }
        }
    });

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

        const { vendorPO_ID, vendorContract_ID, totalAmount } = req.data;
        if (!vendorContract_ID) {
            return req.error(400, 'Vendor Invoice must be linked to a Vendor Contract.');
        }
        if (!vendorPO_ID) {
            return req.error(400, 'Vendor Invoice must be linked to a Vendor PO.');
        }
        if (!totalAmount || parseFloat(totalAmount) <= 0) {
            return req.error(400, 'Vendor Invoice must have a positive total amount.');
        }

        const po = await SELECT.one.from(VendorPOs).where({ ID: vendorPO_ID });
        if (!po) {
            return req.error(404, `Vendor PO with ID '${vendorPO_ID}' not found.`);
        }

        const currentInvId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

        // Sum prior approved/received vendor invoices against the same VendorPO
        const priorInvoices = await SELECT.from(VendorInvoices).where({
            vendorPO_ID,
            status_code: { '!=': 'DRAFT' },
            ID: { '!=': currentInvId }
        });
        const priorSum = priorInvoices.reduce((s, i) => s + parseFloat(i.totalAmount || 0), 0);
        const orderedAmount = parseFloat(po.orderedAmount || 0);
        const remaining = orderedAmount - priorSum;

        if (parseFloat(totalAmount) > remaining) {
            return req.error(400,
                `Vendor Invoice amount (${totalAmount}) exceeds the remaining Vendor PO headroom of ` +
                `${remaining.toFixed(2)} ${po.currency_code}.`
            );
        }
    });

    // ─── ABAC: Scope VendorInvoice reads for Partner users ───────────────────
    srv.before('READ', VendorInvoices, async (req) => {
        const isAdmin  = req.user && req.user.is('Admin');
        const isPartner = req.user && req.user.is('Partner');
        const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;

        if (!isAdmin && isPartner && bpId) {
            req.query.where({ vendor_ID: bpId });
        }
    });

    // ─── ABAC: Scope CustomerContracts / CustomerPOs / VendorContracts / VendorPOs
    srv.before('READ', CustomerContracts, async (req) => {
        const isAdmin  = req.user && req.user.is('Admin');
        const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;
        if (!isAdmin && bpId) req.query.where({ customer_ID: bpId });
    });

    srv.before('READ', VendorContracts, async (req) => {
        const isAdmin  = req.user && req.user.is('Admin');
        const bpId     = req.user && req.user.attr && req.user.attr.businessPartnerId;
        if (!isAdmin && bpId) req.query.where({ vendor_ID: bpId });
    });

    // ─── Validation for VendorPO type ────────────────────────────────────────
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

module.exports = { registerInvoicesHandlers };
