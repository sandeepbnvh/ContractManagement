const cds = require('@sap/cds');

function registerDashboardHandlers(srv) {
    const {
        Projects, Consultants, CustomerContracts, VendorContracts,
        CustomerInvoices, VendorInvoices, Timesheets
    } = cds.entities('contractmanagement');

    srv.on('READ', 'DashboardOverview', async (req) => {
        try {
            const isAdmin = req.user.is('Admin');
            const isPartner = req.user.is('Partner');
            const isConsultant = req.user.is('Consultant');
            const bpId = req.user.attr?.businessPartnerId;
            const consultantId = req.user.attr?.consultantId;

            const safeAgg = async (entity, columns, where) => {
                try {
                    const q = SELECT.one.from(entity).columns(...columns);
                    if (where) q.where(where);
                    return (await q) || {};
                } catch {
                    return {};
                }
            };

            const consultantWhere =
                !isAdmin && isConsultant && consultantId ? { ID: consultantId }
                    : !isAdmin && isPartner && bpId ? { vendor_ID: bpId }
                    : null;
            const custWhere = !isAdmin && isPartner && bpId ? { customer_ID: bpId } : null;
            const vendWhere = !isAdmin && isPartner && bpId ? { vendor_ID: bpId } : null;
            const tsWhere = !isAdmin && isConsultant && consultantId ? { consultant_ID: consultantId } : null;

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
                safeAgg(Projects, ['count(*) as cnt']),
                safeAgg(Projects, ['count(*) as cnt'], { status_code: { in: ['ACTIVE', 'IN_PROGRESS', 'active', 'in_progress'] } }),
                safeAgg(Consultants, ['count(*) as cnt'], consultantWhere),
                safeAgg(CustomerContracts, ['coalesce(sum(totalValue), 0) as total'], custWhere),
                safeAgg(CustomerContracts, ['count(*) as cnt'], { ...custWhere, status_code: { in: ['ACTIVE', 'active'] } }),
                safeAgg(CustomerContracts, ['count(*) as cnt'], { ...custWhere, status_code: { in: ['DRAFT', 'draft'] } }),
                safeAgg(CustomerContracts, ['count(*) as cnt'], { ...custWhere, status_code: { in: ['COMPLETED', 'CLOSED', 'completed', 'closed'] } }),
                safeAgg(VendorContracts, ['coalesce(sum(valueLimit), 0) as total'], vendWhere),
                safeAgg(CustomerInvoices, ['coalesce(sum(totalAmount), 0) as total'], custWhere),
                safeAgg(VendorInvoices, ['coalesce(sum(totalAmount), 0) as total'], vendWhere),
                safeAgg(Timesheets, ['coalesce(sum(hoursWorked), 0) as total'], tsWhere)
            ]);

            return [{
                ID: 'CURRENT',
                totalProjects: Number(projTotal.cnt || 0),
                activeProjects: Number(projActive.cnt || 0),
                totalConsultants: Number(consTotal.cnt || 0),
                totalCustomerValue: Number(custContractAgg.total || 0),
                totalVendorLimit: Number(vendContractAgg.total || 0),
                totalCustomerInvoices: Number(custInvAgg.total || 0),
                totalVendorInvoices: Number(vendInvAgg.total || 0),
                totalTimesheetHours: Number(tsAgg.total || 0),
                activeContractsCount: Number(custActive.cnt || 0),
                draftContractsCount: Number(custDraft.cnt || 0),
                completedContractsCount: Number(custCompleted.cnt || 0)
            }];
        } catch (err) {
            console.error('Error reading DashboardOverview:', err);
            return [{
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
        }
    });
}

module.exports = { registerDashboardHandlers };
