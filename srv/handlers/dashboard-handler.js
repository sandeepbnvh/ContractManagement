const cds = require('@sap/cds');
const { groupByCurrency, toDecimalNumber, toMinor } = require('../lib/financial-engine');

/**
 * Sums amounts safely by currency using BigInt minor units.
 * Never sums different currencies together at 1:1.
 * Returns both the base-currency scalar total and the full per-currency map
 * so non-base currencies are never silently dropped.
 * Database errors are propagated rather than masked as 0.
 */
async function collectCurrencyTotals(entity, amountField, where) {
    const q = SELECT.from(entity)
        .columns('currency_code', `coalesce(sum(${amountField}), 0) as total`)
        .groupBy('currency_code');
    if (where) q.where(where);
    const rows = (await q) || [];
    const base = String(process.env.COMPANY_CURRENCY || 'INR').trim().toUpperCase();
    if (rows.length === 0) return { baseTotal: 0, byCurrency: {} };
    const grouped = groupByCurrency(rows, 'total', 'currency_code', 2);
    const byCurrency = {};
    for (const [curr, amtStr] of Object.entries(grouped)) {
        byCurrency[curr] = toDecimalNumber(toMinor(amtStr, 2), 2);
    }
    const currencies = Object.keys(byCurrency);
    const baseTotal = currencies.length === 1
        ? byCurrency[currencies[0]]
        : (byCurrency[base] || 0);
    return { baseTotal, byCurrency };
}

function registerDashboardHandlers(srv) {
    const {
        Projects, Consultants, ProjectAssignments,
        CustomerContracts, VendorContracts,
        CustomerInvoices, VendorInvoices, Timesheets
    } = cds.entities('contractmanagement');

    srv.on('READ', 'DashboardOverview', async (req) => {
        const baseCurrency = String(process.env.COMPANY_CURRENCY || 'INR').trim().toUpperCase();
        const empty = () => [{
            ID: 'CURRENT',
            totalProjects: 0,
            activeProjects: 0,
            totalConsultants: 0,
            totalCustomerValue: 0,
            totalVendorLimit: 0,
            totalCustomerInvoices: 0,
            totalVendorInvoices: 0,
            totalTimesheetHours: 0,
            activeContractsCount: 0,
            draftContractsCount: 0,
            completedContractsCount: 0,
            currencyBreakdown: JSON.stringify({
                baseCurrency,
                customerContracts: {},
                vendorContracts: {},
                customerInvoices: {},
                vendorInvoices: {}
            })
        }];

        try {
            const isAdmin = req.user.is('Admin');
            const isPartner = req.user.is('Partner');
            const isConsultant = req.user.is('Consultant');
            const bpId = req.user.attr?.businessPartnerId;
            const consultantId = req.user.attr?.consultantId;

            if (!isAdmin && !isPartner && !isConsultant) return empty();
            if (!isAdmin && isConsultant && !consultantId) return empty();
            if (!isAdmin && isPartner && !bpId) return empty();

            const runAgg = async (entity, columns, where) => {
                const q = SELECT.one.from(entity).columns(...columns);
                if (where) q.where(where);
                return (await q) || {};
            };

            // Consultants only see their own profile, assigned projects, and own timesheet hours.
            // Zero company-wide contract or invoice totals.
            if (!isAdmin && isConsultant) {
                const assigns = await SELECT.from(ProjectAssignments)
                    .columns('project_ID')
                    .where({ consultant_ID: consultantId });
                const projIds = [...new Set(assigns.map(a => a.project_ID).filter(Boolean))];
                const activeProj = projIds.length
                    ? await runAgg(Projects, ['count(*) as cnt'], {
                        ID: { in: projIds },
                        status_code: { in: ['ACTIVE', 'IN_PROGRESS', 'active', 'in_progress'] }
                    })
                    : { cnt: 0 };
                const tsAgg = await runAgg(Timesheets, ['coalesce(sum(hoursWorked), 0) as total'], { consultant_ID: consultantId });

                return [{
                    ID: 'CURRENT',
                    totalProjects: projIds.length,
                    activeProjects: Number(activeProj.cnt || 0),
                    totalConsultants: 1,
                    totalCustomerValue: 0,
                    totalVendorLimit: 0,
                    totalCustomerInvoices: 0,
                    totalVendorInvoices: 0,
                    totalTimesheetHours: Number(tsAgg.total || 0),
                    activeContractsCount: 0,
                    draftContractsCount: 0,
                    completedContractsCount: 0,
                    currencyBreakdown: JSON.stringify({
                        baseCurrency,
                        customerContracts: {},
                        vendorContracts: {},
                        customerInvoices: {},
                        vendorInvoices: {}
                    })
                }];
            }

            const consultantWhere = isAdmin ? null : { vendor_ID: bpId };
            const custWhere = isAdmin ? null : { customer_ID: bpId };
            const vendWhere = isAdmin ? null : { vendor_ID: bpId };
            const projWhere = isAdmin ? null : { customer_ID: bpId };
            const tsWhere = isAdmin ? null : { consultant_ID: '__NO_ACCESS__' };

            const [
                projTotal,
                projActive,
                consTotal,
                custContractAgg,
                custActive,
                custDraft,
                custCompleted,
                vendContractAgg,
                custInvAgg,
                vendInvAgg,
                tsAgg
            ] = await Promise.all([
                runAgg(Projects, ['count(*) as cnt'], projWhere),
                runAgg(Projects, ['count(*) as cnt'], { ...(projWhere || {}), status_code: { in: ['ACTIVE', 'IN_PROGRESS', 'active', 'in_progress'] } }),
                runAgg(Consultants, ['count(*) as cnt'], consultantWhere),
                collectCurrencyTotals(CustomerContracts, 'totalValue', custWhere),
                runAgg(CustomerContracts, ['count(*) as cnt'], { ...(custWhere || {}), status_code: { in: ['ACTIVE', 'active'] } }),
                runAgg(CustomerContracts, ['count(*) as cnt'], { ...(custWhere || {}), status_code: { in: ['DRAFT', 'draft'] } }),
                runAgg(CustomerContracts, ['count(*) as cnt'], { ...(custWhere || {}), status_code: { in: ['COMPLETED', 'CLOSED', 'completed', 'closed'] } }),
                collectCurrencyTotals(VendorContracts, 'valueLimit', vendWhere),
                collectCurrencyTotals(CustomerInvoices, 'totalAmount', custWhere),
                collectCurrencyTotals(VendorInvoices, 'totalAmount', vendWhere),
                isAdmin ? runAgg(Timesheets, ['coalesce(sum(hoursWorked), 0) as total'], tsWhere) : Promise.resolve({ total: 0 })
            ]);

            return [{
                ID: 'CURRENT',
                totalProjects: Number(projTotal.cnt || 0),
                activeProjects: Number(projActive.cnt || 0),
                totalConsultants: Number(consTotal.cnt || 0),
                totalCustomerValue: Number(custContractAgg.baseTotal || 0),
                totalVendorLimit: Number(vendContractAgg.baseTotal || 0),
                totalCustomerInvoices: Number(custInvAgg.baseTotal || 0),
                totalVendorInvoices: Number(vendInvAgg.baseTotal || 0),
                totalTimesheetHours: Number(tsAgg.total || 0),
                activeContractsCount: Number(custActive.cnt || 0),
                draftContractsCount: Number(custDraft.cnt || 0),
                completedContractsCount: Number(custCompleted.cnt || 0),
                currencyBreakdown: JSON.stringify({
                    baseCurrency,
                    customerContracts: custContractAgg.byCurrency,
                    vendorContracts: vendContractAgg.byCurrency,
                    customerInvoices: custInvAgg.byCurrency,
                    vendorInvoices: vendInvAgg.byCurrency
                })
            }];
        } catch (err) {
            console.error('Error reading DashboardOverview:', err);
            return req.error(500, 'Failed to load dashboard overview metrics.');
        }
    });
}

module.exports = { registerDashboardHandlers };
