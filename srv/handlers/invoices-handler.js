const cds = require('@sap/cds');

function registerInvoicesHandlers(srv) {
    const { Contracts, ProjectAssignments, Timesheets, Invoices, PurchaseOrders } = srv.entities;

    // Validation before creating or updating Purchase Orders
    srv.before(['CREATE', 'UPDATE'], 'PurchaseOrders', async (req) => {
        const { poType_code } = req.data;
        if (poType_code !== undefined) {
            if (poType_code !== 'PAYABLE' && poType_code !== 'RECEIVABLE') {
                return req.error(400, `Purchase Order type must be either 'PAYABLE' or 'RECEIVABLE'.`);
            }
        }
    });

    // Draft PATCH handler on Invoices to auto-populate Project and calculate Amount
    srv.after('PATCH', 'Invoices', async (data, req) => {
        // We only process if contract_ID was modified in the draft
        if (req.target.isDraft && data.contract_ID !== undefined) {
            const draftId = data.ID || req.data.ID;

            // Clear any previously linked timesheets for this invoice draft
            await UPDATE(Timesheets)
                .set({ invoice_ID: null })
                .where({ invoice_ID: draftId });

            if (data.contract_ID) {
                // Fetch the contract and its associated project
                const contract = await SELECT.one.from(Contracts).where({ ID: data.contract_ID });
                if (contract && contract.project_ID) {
                    // Find all APPROVED timesheets for this project that are not yet invoiced
                    const eligibleTimesheets = await SELECT.from(Timesheets).where({
                        project_ID: contract.project_ID,
                        status_code: 'APPROVED',
                        invoice_ID: null
                    });

                    // Link eligible timesheets to this draft invoice
                    if (eligibleTimesheets.length > 0) {
                        await UPDATE(Timesheets)
                            .set({ invoice_ID: draftId })
                            .where({ ID: { in: eligibleTimesheets.map(t => t.ID) } });
                    }

                    // Get project assignments to calculate the rates
                    const assignments = await SELECT.from(ProjectAssignments).where({
                        project_ID: contract.project_ID
                    });

                    let totalAmount = 0;
                    for (const ts of eligibleTimesheets) {
                        const assign = assignments.find(a => a.consultant_ID === ts.consultant_ID);
                        const rate = assign ? parseFloat(assign.projectRate || 0) : 0;
                        totalAmount += parseFloat(ts.hoursWorked || 0) * rate;
                    }

                    // Update the draft invoice with the project, amount, and currency
                    await UPDATE(Invoices.drafts)
                        .set({
                            project_ID: contract.project_ID,
                            amount: totalAmount,
                            currency_code: contract.currency_code
                        })
                        .where({ ID: draftId });
                }
            } else {
                // Reset if contract was cleared
                await UPDATE(Invoices.drafts)
                    .set({
                        project_ID: null,
                        amount: 0,
                        currency_code: null
                    })
                    .where({ ID: draftId });
            }
        }
    });

    // Validation before activating/saving Invoices
    srv.before(['CREATE', 'UPDATE'], 'Invoices', async (req) => {
        if (!req.target.isDraft) {
            const { contract_ID, amount } = req.data;
            if (!contract_ID) {
                return req.error(400, 'Invoice must have a contract.');
            }
            if (amount === undefined || amount <= 0) {
                return req.error(400, 'Invoice must contain at least one approved timesheet entry with a valid project assignment rate.');
            }

            const contract = await SELECT.one.from(Contracts).where({ ID: contract_ID });
            if (!contract) {
                return req.error(404, `Contract with ID ${contract_ID} not found.`);
            }

            const contractVal = parseFloat(contract.value || 0);
            const currentInvId = req.data.ID || (req.params && req.params[0] && (req.params[0].ID || req.params[0]));

            // Sum all other non-draft invoices for this contract
            const priorInvoices = await SELECT.from(Invoices).where({
                contract_ID,
                status_code: { '!=': 'DRAFT' },
                ID: { '!=': currentInvId }
            });

            const priorInvoicedSum = priorInvoices.reduce((sum, inv) => sum + parseFloat(inv.amount || 0), 0);
            const totalBilled = priorInvoicedSum + parseFloat(amount);

            if (totalBilled > contractVal) {
                return req.error(400, `Invoice amount (${amount}) plus prior invoiced amount (${priorInvoicedSum}) exceeds the Contract budget limit of ${contractVal}.`);
            }

            // Check against RECEIVABLE POs
            const pos = await SELECT.from(PurchaseOrders).where({
                contract_ID,
                poType_code: 'RECEIVABLE'
            });

            if (pos.length > 0) {
                const totalPOAmount = pos.reduce((sum, po) => sum + parseFloat(po.amount || 0), 0);
                if (totalBilled > totalPOAmount) {
                    return req.error(400, `Total billed amount (${totalBilled}) exceeds the total active Purchase Order limit of ${totalPOAmount} for this contract.`);
                }
            }
        }
    });
}

module.exports = {
    registerInvoicesHandlers
};
