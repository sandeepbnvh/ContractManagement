const cds = require('@sap/cds');

function registerDashboardHandlers(srv) {
    srv.on('READ', 'DashboardOverview', async (req) => {
        try {
            const {
                Projects, Consultants, CustomerContracts, VendorContracts,
                CustomerInvoices, VendorInvoices, Timesheets
            } = cds.entities('contractmanagement');

            const [
                aProjects, aConsultants, aCustContracts, aVendContracts,
                aCustInvoices, aVendInvoices, aTimesheets
            ] = await Promise.all([
                SELECT.from(Projects).catch(() => []),
                SELECT.from(Consultants).catch(() => []),
                SELECT.from(CustomerContracts).catch(() => []),
                SELECT.from(VendorContracts).catch(() => []),
                SELECT.from(CustomerInvoices).catch(() => []),
                SELECT.from(VendorInvoices).catch(() => []),
                SELECT.from(Timesheets).catch(() => [])
            ]);

            const totalProjects = aProjects.length;
            const activeProjects = aProjects.filter(p => (p.status_code || '').toUpperCase() === 'ACTIVE' || (p.status_code || '').toUpperCase() === 'IN_PROGRESS').length;
            const totalConsultants = aConsultants.length;

            const totalCustomerValue = aCustContracts.reduce((sum, c) => sum + Number(c.totalValue || 0), 0);
            const totalVendorLimit = aVendContracts.reduce((sum, c) => sum + Number(c.valueLimit || 0), 0);
            const totalCustomerInvoices = aCustInvoices.reduce((sum, c) => sum + Number(c.totalAmount || 0), 0);
            const totalVendorInvoices = aVendInvoices.reduce((sum, c) => sum + Number(c.totalAmount || 0), 0);
            const totalTimesheetHours = aTimesheets.reduce((sum, t) => sum + Number(t.hoursWorked || 0), 0);

            const activeContractsCount = aCustContracts.filter(c => (c.status_code || '').toUpperCase() === 'ACTIVE').length;
            const draftContractsCount = aCustContracts.filter(c => (c.status_code || '').toUpperCase() === 'DRAFT').length;
            const completedContractsCount = aCustContracts.filter(c => (c.status_code || '').toUpperCase() === 'COMPLETED' || (c.status_code || '').toUpperCase() === 'CLOSED').length;

            return [{
                ID: 'CURRENT',
                totalProjects,
                activeProjects,
                totalConsultants,
                totalCustomerValue,
                totalVendorLimit,
                totalCustomerInvoices,
                totalVendorInvoices,
                totalTimesheetHours,
                activeContractsCount,
                draftContractsCount,
                completedContractsCount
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
