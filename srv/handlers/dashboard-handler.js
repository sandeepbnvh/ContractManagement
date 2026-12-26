const cds = require('@sap/cds');
const { groupByCurrency, toDecimalNumber, toMinor } = require('../lib/financial-engine');

/**
 * Sums amounts safely by currency using BigInt minor units.
 * Never sums different currencies together at 1:1.
 * When multiple currencies exist, returns the configured COMPANY_CURRENCY (default INR) total.
 */
async function safeCurrencyTotal(entity, amountField, where) {
    try {
        const q = SELECT.from(entity).columns(amountField, 'currency_code');
        if (where) q.where(where);
        const rows = (await q) || [];
        if (rows.length === 0) return 0;
        const grouped = groupByCurrency(rows, amountField, 'currency_code', 2);
        const currencies = Object.keys(grouped);
        if (currencies.length === 1) {
            return toDecimalNumber(toMinor(grouped[currencies[0]], 2), 2);
        }
        const base = String(process.env.COMPANY_CURRENCY || 'INR').trim().toUpperCase();
        return toDecimalNumber(toMinor(grouped[base] || '0.00', 2), 2);
    } catch {
        return 0;
    }
}

function registerDashboardHandlers(srv) {
    const {
        Projects, Consultants, ProjectAssignments,
        CustomerContracts, VendorContracts,
        CustomerInvoices, VendorInvoices, Timesheets
    } = cds.entities('contractmanagement');

    srv.on('READ', 'DashboardOverview', async (req) => {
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
            completedContractsCount: 0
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

            const safeAgg = async (entity, columns, where) => {
                try {
                    const q = SELECT.one.from(entity).columns(...columns);
                    if (where) q.where(where);
                    return (await q) || {};
                } catch {
                    return {};
                }
            };

            // Consultants only see their own profile, assigned projects, and own timesheet hours.
            // Zero company-wide contract or invoice totals.
            if (!isAdmin && isConsultant) {
                const assigns = await SELECT.from(ProjectAssignments)
                    .columns('project_ID')
                    .where({ consultant_ID: consultantId });
                const projIds = [...new Set(assigns.map(a => a.project_ID).filter(Boolean))];
                const activeProj = projIds.length
                    ? await safeAgg(Projects, ['count(*) as cnt'], {
                        ID: { in: projIds },
                        status_code: { in: ['ACTIVE', 'IN_PROGRESS', 'active', 'in_progress'] }
                    })
                    : { cnt: 0 };
                const tsAgg = await safeAgg(Timesheets, ['coalesce(sum(hoursWorked), 0) as total'], { consultant_ID: consultantId });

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
                    completedContractsCount: 0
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
                safeAgg(Projects, ['count(*) as cnt'], projWhere),
                safeAgg(Projects, ['count(*) as cnt'], { ...(projWhere || {}), status_code: { in: ['ACTIVE', 'IN_PROGRESS', 'active', 'in_progress'] } }),
                safeAgg(Consultants, ['count(*) as cnt'], consultantWhere),
                safeCurrencyTotal(CustomerContracts, 'totalValue', custWhere),
                safeAgg(CustomerContracts, ['count(*) as cnt'], { ...(custWhere || {}), status_code: { in: ['ACTIVE', 'active'] } }),
                safeAgg(CustomerContracts, ['count(*) as cnt'], { ...(custWhere || {}), status_code: { in: ['DRAFT', 'draft'] } }),
                safeAgg(CustomerContracts, ['count(*) as cnt'], { ...(custWhere || {}), status_code: { in: ['COMPLETED', 'CLOSED', 'completed', 'closed'] } }),
                safeCurrencyTotal(VendorContracts, 'valueLimit', vendWhere),
                safeCurrencyTotal(CustomerInvoices, 'totalAmount', custWhere),
                safeCurrencyTotal(VendorInvoices, 'totalAmount', vendWhere),
                isAdmin ? safeAgg(Timesheets, ['coalesce(sum(hoursWorked), 0) as total'], tsWhere) : Promise.resolve({ total: 0 })
            ]);

            return [{
                ID: 'CURRENT',
                totalProjects: Number(projTotal.cnt || 0),
                activeProjects: Number(projActive.cnt || 0),
                totalConsultants: Number(consTotal.cnt || 0),
                totalCustomerValue: Number(custContractAgg || 0),
                totalVendorLimit: Number(vendContractAgg || 0),
                totalCustomerInvoices: Number(custInvAgg || 0),
                totalVendorInvoices: Number(vendInvAgg || 0),
                totalTimesheetHours: Number(tsAgg.total || 0),
                activeContractsCount: Number(custActive.cnt || 0),
                draftContractsCount: Number(custDraft.cnt || 0),
                completedContractsCount: Number(custCompleted.cnt || 0)
            }];
        } catch (err) {
            console.error('Error reading DashboardOverview:', err);
            return empty();
        }
    });
}

module.exports = { registerDashboardHandlers };
