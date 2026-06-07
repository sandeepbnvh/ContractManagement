using { contractmanagement as my } from '../db/schema';

service ContractService {

    // ─── Master Data ─────────────────────────────────────────────────────────

    @odata.draft.enabled
    entity BusinessPartners   as projection on my.BusinessPartners;

    @odata.draft.enabled
    entity Consultants        as projection on my.Consultants;

    @odata.draft.enabled
    entity Projects           as projection on my.Projects;

    entity ProjectAssignments as projection on my.ProjectAssignments;

    // ─── Timesheets ──────────────────────────────────────────────────────────

    @odata.draft.enabled
    entity TimesheetHeaders   as projection on my.TimesheetHeaders;

    entity Timesheets         as projection on my.Timesheets;

    // ─── Customer / Sell-Side Contracts ──────────────────────────────────────

    @odata.draft.enabled
    entity CustomerContracts  as projection on my.CustomerContracts;

    entity CustomerPOs        as projection on my.CustomerPOs;

    // ─── Vendor / Buy-Side Contracts ─────────────────────────────────────────

    @odata.draft.enabled
    entity VendorContracts    as projection on my.VendorContracts;

    entity VendorPOs          as projection on my.VendorPOs;

    // ─── Invoices ────────────────────────────────────────────────────────────

    @odata.draft.enabled
    entity CustomerInvoices   as projection on my.CustomerInvoices;

    @odata.draft.enabled
    entity VendorInvoices     as projection on my.VendorInvoices;

    // ─── Notes & Attachments ─────────────────────────────────────────────────

    entity Users              as projection on my.Users;
    entity Notes              as projection on my.Notes;
    entity Attachments        as projection on my.Attachments;

    // ─── Status & Type Value Helps ───────────────────────────────────────────

    @readonly entity BusinessPartnerStatuses as projection on my.BusinessPartnerStatuses;
    @readonly entity BusinessPartnerRoles    as projection on my.BusinessPartnerRoles;
    @readonly entity ConsultantStatuses      as projection on my.ConsultantStatuses;
    @readonly entity ProjectStatuses         as projection on my.ProjectStatuses;
    @readonly entity TimesheetStatuses       as projection on my.TimesheetStatuses;
    @readonly entity InvoiceStatuses         as projection on my.InvoiceStatuses;
    @readonly entity POTypes                 as projection on my.POTypes;
    @readonly entity POStatuses              as projection on my.POStatuses;
    @readonly entity UserTypes               as projection on my.UserTypes;
    @readonly entity TimesheetTypes          as projection on my.TimesheetTypes;
    @readonly entity ContractStatuses        as projection on my.ContractStatuses;

    // ─── Custom Actions ───────────────────────────────────────────────────────

    /**
     * Register a new user.
     * - userType ADMIN        : creates User only
     * - userType CONSULTANT   : creates Consultant + User; if businessPartnerId provided → EXTERNAL_VENDOR
     * - userType PARTNER      : requires businessPartnerId; creates User linked to a BusinessPartner (no consultant)
     */
    @(requires: 'any')
    action register(
        username          : String,
        password          : String,
        email             : String,
        userType          : String,
        firstName         : String,
        lastName          : String,
        businessPartnerId : UUID   // Optional for CONSULTANT; required for PARTNER
    ) returns Users;

    @(requires: 'any')
    action login(
        username : String,
        password : String
    ) returns {
        token             : String;
        userType          : String;
        username          : String;
        consultantId      : UUID;
        businessPartnerId : UUID;
    };

    action resetPassword(
        userId      : UUID,
        newPassword : String
    ) returns String;
}

// ─── Role-Based Access Annotations ───────────────────────────────────────────

// annotate ContractService.BusinessPartners  with @(requires: ['Admin', 'Partner']);
// annotate ContractService.CustomerContracts with @(requires: ['Admin', 'Partner']);
// annotate ContractService.CustomerPOs       with @(requires: ['Admin', 'Partner']);
// annotate ContractService.VendorContracts   with @(requires: ['Admin', 'Partner']);
// annotate ContractService.VendorPOs         with @(requires: ['Admin', 'Partner']);
// annotate ContractService.CustomerInvoices  with @(requires: ['Admin', 'Partner']);
// annotate ContractService.VendorInvoices    with @(requires: ['Admin', 'Partner']);
// annotate ContractService.Consultants       with @(requires: ['Admin', 'Consultant']);
// annotate ContractService.TimesheetHeaders  with @(requires: ['Admin', 'Consultant']);
// annotate ContractService.Timesheets        with @(requires: ['Admin', 'Consultant']);
// annotate ContractService.Projects          with @(requires: ['Admin', 'Consultant', 'Partner']);
// annotate ContractService.Users with @(restrict: [
//     { grant: ['READ', 'UPDATE'], to: ['Consultant', 'Partner'], where: 'username = $user' },
//     { grant: ['*'], to: 'Admin' }
// ]);
