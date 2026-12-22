using {
    AuthService,
    MasterDataService,
    ContractingService,
    BillingService,
    AnalyticsService,
    CollaborationService
} from './services';

// ─── AuthService ─────────────────────────────────────────────────────────────
// Allow anonymous access at the service gate so login / register / googleAuth
// (annotated @(requires: 'any')) work in NODE_ENV=production where CAP defaults
// unannotated services to ['authenticated-user']. Every entity and other action
// in AuthService keeps its own explicit @restrict / @requires below.
annotate AuthService with @(requires: 'any');

annotate AuthService.Users with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: ['READ', 'UPDATE'], to: ['Consultant', 'Partner'], where: 'username = $user' }
];
annotate AuthService.UserTypes               with @(requires: 'authenticated-user');
annotate AuthService.Consultants             with @(requires: 'authenticated-user');
annotate AuthService.BusinessPartners        with @(requires: 'authenticated-user');
annotate AuthService.ConsultantStatuses      with @(requires: 'authenticated-user');
annotate AuthService.BusinessPartnerRoles    with @(requires: 'authenticated-user');
annotate AuthService.BusinessPartnerStatuses with @(requires: 'authenticated-user');
annotate AuthService.resetPassword    with @(requires: 'Admin');
annotate AuthService.updateProfilePic with @(requires: 'authenticated-user');
annotate AuthService.removeProfilePic with @(requires: 'authenticated-user');

// ─── MasterDataService ───────────────────────────────────────────────────────
annotate MasterDataService.BusinessPartners with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: ['READ', 'UPDATE'], to: 'Partner', where: 'ID = $user.businessPartnerId' }
];
annotate MasterDataService.Consultants with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: ['READ', 'UPDATE'], to: 'Consultant', where: 'ID = $user.consultantId' },
    { grant: 'READ', to: 'Partner', where: 'vendor_ID = $user.businessPartnerId' }
];
annotate MasterDataService.Projects with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: ['Consultant', 'Partner'] }
];
annotate MasterDataService.ProjectAssignments with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Consultant', where: 'consultant_ID = $user.consultantId' },
    { grant: 'READ', to: 'Partner' }
];
annotate MasterDataService.BusinessPartnerStatuses with @(requires: 'authenticated-user');
annotate MasterDataService.BusinessPartnerRoles    with @(requires: 'authenticated-user');
annotate MasterDataService.ConsultantStatuses      with @(requires: 'authenticated-user');
annotate MasterDataService.ProjectStatuses         with @(requires: 'authenticated-user');
annotate MasterDataService.CustomerContracts       with @(requires: 'authenticated-user');
annotate MasterDataService.VendorContracts         with @(requires: 'authenticated-user');
annotate MasterDataService.ContractStatuses        with @(requires: 'authenticated-user');

// ─── ContractingService ──────────────────────────────────────────────────────
annotate ContractingService.CustomerContracts with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'customer_ID = $user.businessPartnerId' }
];
annotate ContractingService.CustomerContractItems with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'contract.customer_ID = $user.businessPartnerId' }
];
annotate ContractingService.CustomerPOs with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'customerContract.customer_ID = $user.businessPartnerId' }
];
annotate ContractingService.CustomerPOItems with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'po.customerContract.customer_ID = $user.businessPartnerId' }
];
annotate ContractingService.VendorContracts with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'vendor_ID = $user.businessPartnerId' }
];
annotate ContractingService.VendorContractItems with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'contract.vendor_ID = $user.businessPartnerId' }
];
annotate ContractingService.VendorPOs with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'vendorContract.vendor_ID = $user.businessPartnerId' }
];
annotate ContractingService.VendorPOItems with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'po.vendorContract.vendor_ID = $user.businessPartnerId' }
];
annotate ContractingService.ContractStatuses with @(requires: 'authenticated-user');
annotate ContractingService.POStatuses       with @(requires: 'authenticated-user');
annotate ContractingService.POTypes          with @(requires: 'authenticated-user');
annotate ContractingService.TimesheetTypes   with @(requires: 'authenticated-user');
annotate ContractingService.BusinessPartners        with @(requires: 'authenticated-user');
annotate ContractingService.Projects                with @(requires: 'authenticated-user');
annotate ContractingService.BusinessPartnerRoles    with @(requires: 'authenticated-user');
annotate ContractingService.BusinessPartnerStatuses with @(requires: 'authenticated-user');
annotate ContractingService.ProjectStatuses         with @(requires: 'authenticated-user');

// ─── BillingService ──────────────────────────────────────────────────────────
annotate BillingService.TimesheetHeaders with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: '*', to: 'Consultant', where: 'consultant_ID = $user.consultantId' }
];
annotate BillingService.Timesheets with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: '*', to: 'Consultant', where: 'consultant_ID = $user.consultantId' }
];
annotate BillingService.CustomerInvoices with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'customer_ID = $user.businessPartnerId' }
];
annotate BillingService.CustomerInvoiceItems with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'invoice.customer_ID = $user.businessPartnerId' }
];
annotate BillingService.VendorInvoices with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'vendor_ID = $user.businessPartnerId' }
];
annotate BillingService.VendorInvoiceItems with @restrict: [
    { grant: '*', to: 'Admin' },
    { grant: 'READ', to: 'Partner', where: 'invoice.vendor_ID = $user.businessPartnerId' }
];
annotate BillingService.TimesheetStatuses with @(requires: 'authenticated-user');
annotate BillingService.TimesheetTypes    with @(requires: 'authenticated-user');
annotate BillingService.InvoiceStatuses   with @(requires: 'authenticated-user');
annotate BillingService.Consultants       with @(requires: 'authenticated-user');
annotate BillingService.BusinessPartners  with @(requires: 'authenticated-user');
annotate BillingService.Projects          with @(requires: 'authenticated-user');
annotate BillingService.CustomerContracts       with @(requires: 'authenticated-user');
annotate BillingService.VendorContracts         with @(requires: 'authenticated-user');
annotate BillingService.ConsultantStatuses      with @(requires: 'authenticated-user');
annotate BillingService.BusinessPartnerRoles    with @(requires: 'authenticated-user');
annotate BillingService.BusinessPartnerStatuses with @(requires: 'authenticated-user');
annotate BillingService.ProjectStatuses         with @(requires: 'authenticated-user');
annotate BillingService.ContractStatuses        with @(requires: 'authenticated-user');

// ─── AnalyticsService ────────────────────────────────────────────────────────
annotate AnalyticsService.DashboardOverview with @(requires: ['Admin', 'Consultant', 'Partner']);
annotate AnalyticsService.AuditLogs         with @(requires: 'Admin');
annotate AnalyticsService.askAssistant      with @(requires: 'authenticated-user');

// ─── CollaborationService ────────────────────────────────────────────────────
annotate CollaborationService.Notes       with @(requires: 'authenticated-user');
annotate CollaborationService.Attachments with @(requires: 'authenticated-user');
