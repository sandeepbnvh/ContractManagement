using { contractmanagement as my } from '../db/schema';
using { sap.changelog } from '@cap-js/change-tracking';

// ─── 1. Authentication & User Management ─────────────────────────────────────
@path: 'auth'
@cds.server.body_parser.limit: '5mb'
service AuthService {
    entity Users as projection on my.Users excluding { password, inviteTokenHash, resetTokenHash };

    @readonly entity UserTypes               as projection on my.UserTypes;
    @readonly entity Consultants             as projection on my.Consultants { ID, employeeId, firstName, lastName, fullName, email, designation, status_code };
    @readonly entity BusinessPartners        as projection on my.BusinessPartners { ID, bpNumber, name, legalName, roleType_code, status_code };
    @readonly entity ConsultantStatuses      as projection on my.ConsultantStatuses;
    @readonly entity BusinessPartnerRoles    as projection on my.BusinessPartnerRoles;
    @readonly entity BusinessPartnerStatuses as projection on my.BusinessPartnerStatuses;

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

    @(requires: 'any')
    action logout() returns Boolean;

    action inviteUser(
        entityType : String,
        recordId   : UUID,
        email      : String,
        username   : String
    ) returns {
        userId     : UUID;
        username   : String;
        email      : String;
        userType   : String;
        inviteLink : String;
        expiresAt  : Timestamp;
    };

    @(requires: 'any')
    action acceptInvite(
        token       : String,
        newPassword : String
    ) returns String;

    action resendInvite(
        userId : UUID
    ) returns {
        inviteLink : String;
        expiresAt  : Timestamp;
    };

    action revokeInvite(
        userId : UUID
    ) returns String;

    action disableUser(
        userId   : UUID,
        disabled : Boolean
    ) returns String;

    @(requires: 'any')
    action forgotPassword(
        email : String
    ) returns String;

    @(requires: 'any')
    action completePasswordReset(
        token       : String,
        newPassword : String
    ) returns String;

    action resetPassword(
        userId      : UUID,
        newPassword : String
    ) returns String;

    action updateProfilePic(
        userId   : UUID,
        fileName : String,
        mimeType : String,
        content  : String
    ) returns String;

    action removeProfilePic(
        userId : UUID
    ) returns String;
}

// ─── 2. Master Data ──────────────────────────────────────────────────────────
@path: 'master-data'
service MasterDataService {
    entity BusinessPartners   as projection on my.BusinessPartners;

    entity Consultants        as projection on my.Consultants;

    entity Projects           as projection on my.Projects actions {
        action start(reason : String) returns Projects;
        action hold(reason : String) returns Projects;
        action complete(reason : String) returns Projects;
    };

    entity ProjectAssignments as projection on my.ProjectAssignments;

    @readonly entity BusinessPartnerStatuses as projection on my.BusinessPartnerStatuses;
    @readonly entity BusinessPartnerRoles    as projection on my.BusinessPartnerRoles;
    @readonly entity ConsultantStatuses      as projection on my.ConsultantStatuses;
    @readonly entity ProjectStatuses         as projection on my.ProjectStatuses;
    @readonly entity CustomerContracts       as projection on my.CustomerContracts { ID, contractNumber, description, customer, project, status_code };
    @readonly entity VendorContracts         as projection on my.VendorContracts   { ID, contractNumber, description, vendor, project, status_code };
    @readonly entity ContractStatuses        as projection on my.ContractStatuses;
}

// ─── 3. Contracting & Purchase Orders ────────────────────────────────────────
@path: 'contracts'
service ContractingService {
    @cds.redirection.target
    entity CustomerContracts     as projection on my.CustomerContracts actions {
        action submit(reason : String) returns CustomerContracts;
        action approve(reason : String) returns CustomerContracts;
        action activate(reason : String) returns CustomerContracts;
        action recall(reason : String) returns CustomerContracts;
        action reject(reason : String) returns CustomerContracts;
        action terminate(reason : String) returns CustomerContracts;
        action renew(newStartDate : Date, newEndDate : Date, newTotalValue : Decimal(15, 2), reason : String) returns CustomerContracts;
        action amend(effectiveDate : Date, newEndDate : Date, newTotalValue : Decimal(15, 2), newDescription : String, reason : String) returns ContractAmendments;
    };
    entity CustomerContractItems as projection on my.CustomerContractItems;
    entity CustomerPOs           as projection on my.CustomerPOs actions {
        action approve(reason : String) returns CustomerPOs;
        action close(reason : String) returns CustomerPOs;
    };
    entity CustomerPOItems       as projection on my.CustomerPOItems;

    @cds.redirection.target
    entity VendorContracts       as projection on my.VendorContracts actions {
        action submit(reason : String) returns VendorContracts;
        action approve(reason : String) returns VendorContracts;
        action activate(reason : String) returns VendorContracts;
        action recall(reason : String) returns VendorContracts;
        action reject(reason : String) returns VendorContracts;
        action terminate(reason : String) returns VendorContracts;
        action renew(newStartDate : Date, newEndDate : Date, newValueLimit : Decimal(15, 2), newTotalValue : Decimal(15, 2), reason : String) returns VendorContracts;
        action amend(effectiveDate : Date, newEndDate : Date, newValueLimit : Decimal(15, 2), newTotalValue : Decimal(15, 2), newDescription : String, reason : String) returns ContractAmendments;
    };
    action expireOverdueContracts() returns {
        expiredCount : Integer;
    };
    action sendExpiryReminders() returns {
        sentCount : Integer;
    };
    entity VendorContractItems   as projection on my.VendorContractItems;
    entity VendorPOs             as projection on my.VendorPOs actions {
        action approve(reason : String) returns VendorPOs;
        action close(reason : String) returns VendorPOs;
    };
    entity VendorPOItems         as projection on my.VendorPOItems;

    entity ContractAmendments    as projection on my.ContractAmendments actions {
        action submit(reason : String) returns ContractAmendments;
        action approve(reason : String) returns ContractAmendments;
        action rejectAmendment(reason : String) returns ContractAmendments;
        action apply(reason : String) returns ContractAmendments;
    };
    entity ContractAmendmentItems as projection on my.ContractAmendmentItems;

    @readonly entity CustomerContractsAnalytics as projection on my.CustomerContracts;
    @readonly entity VendorContractsAnalytics   as projection on my.VendorContracts;

    @readonly entity ContractStatuses as projection on my.ContractStatuses;
    @readonly entity POStatuses       as projection on my.POStatuses;
    @readonly entity POTypes          as projection on my.POTypes;
    @readonly entity TimesheetTypes   as projection on my.TimesheetTypes;
    @readonly entity BillingModels    as projection on my.BillingModels;
    @readonly entity BusinessPartners        as projection on my.BusinessPartners { ID, bpNumber, name, legalName, roleType_code, status_code };
    @readonly entity Projects                as projection on my.Projects         { ID, projectCode, name, status_code };
    @readonly entity BusinessPartnerRoles    as projection on my.BusinessPartnerRoles;
    @readonly entity BusinessPartnerStatuses as projection on my.BusinessPartnerStatuses;
    @readonly entity ProjectStatuses         as projection on my.ProjectStatuses;
}

// ─── 4. Billing & Timesheets ─────────────────────────────────────────────────
@path: 'billing'
service BillingService {
    entity TimesheetHeaders     as projection on my.TimesheetHeaders actions {
        action submit(reason : String)  returns TimesheetHeaders;
        action approve(reason : String)         returns TimesheetHeaders;
        action rejectTimesheet(reason : String) returns TimesheetHeaders;
    };
    entity Timesheets           as projection on my.Timesheets;

    entity CustomerInvoices     as projection on my.CustomerInvoices actions {
        action sendInvoice(reason : String) returns CustomerInvoices;
        action cancel(reason : String) returns CustomerInvoices;
        action recordPayment(amount : Decimal(15, 2), paymentDate : Date, method : String, referenceNo : String, reason : String) returns CustomerInvoices;
        action reversePayment(paymentId : UUID, reason : String) returns CustomerInvoices;
    };
    entity CustomerInvoiceItems as projection on my.CustomerInvoiceItems;

    action markOverdueInvoices() returns {
        overdueCount : Integer;
    };

    entity VendorInvoices       as projection on my.VendorInvoices actions {
        action approve(reason : String) returns VendorInvoices;
        action pay(amount : Decimal(15, 2), tdsAmount : Decimal(15, 2), paymentDate : Date, method : String, referenceNo : String, reason : String) returns VendorInvoices;
        action reversePayment(paymentId : UUID, reason : String) returns VendorInvoices;
        action cancel(reason : String) returns VendorInvoices;
    };
    entity VendorInvoiceItems   as projection on my.VendorInvoiceItems;

    entity Payments             as projection on my.Payments;
    entity TaxCodes             as projection on my.TaxCodes;
    entity HsnSacCodes          as projection on my.HsnSacCodes;
    entity TaxRules             as projection on my.TaxRules;
    entity TdsSections          as projection on my.TdsSections;
    entity ExchangeRates        as projection on my.ExchangeRates;

    @readonly entity TimesheetStatuses as projection on my.TimesheetStatuses;
    @readonly entity TimesheetTypes    as projection on my.TimesheetTypes;
    @readonly entity InvoiceStatuses   as projection on my.InvoiceStatuses;
    @readonly entity Consultants       as projection on my.Consultants      { ID, employeeId, firstName, lastName, fullName, email, designation, billingType, status_code };
    @readonly entity BusinessPartners  as projection on my.BusinessPartners { ID, bpNumber, name, legalName, roleType_code, status_code };
    @readonly entity Projects          as projection on my.Projects         { ID, projectCode, name, status_code };
    @readonly entity CustomerContracts       as projection on my.CustomerContracts { ID, contractNumber, description, customer, project, status_code };
    @readonly entity VendorContracts         as projection on my.VendorContracts   { ID, contractNumber, description, vendor, project, status_code };
    @readonly entity ConsultantStatuses      as projection on my.ConsultantStatuses;
    @readonly entity BusinessPartnerRoles    as projection on my.BusinessPartnerRoles;
    @readonly entity BusinessPartnerStatuses as projection on my.BusinessPartnerStatuses;
    @readonly entity ProjectStatuses         as projection on my.ProjectStatuses;
    @readonly entity ContractStatuses        as projection on my.ContractStatuses;
}

// ─── 5. Analytics, Audit & CAP Native AI ─────────────────────────────────────
@path: 'analytics'
service AnalyticsService {
    @readonly
    entity DashboardOverview {
        key ID                      : String;
            totalProjects           : Integer;
            activeProjects          : Integer;
            totalConsultants        : Integer;
            totalCustomerValue      : Decimal(15, 2);
            totalVendorLimit        : Decimal(15, 2);
            totalCustomerInvoices   : Decimal(15, 2);
            totalVendorInvoices     : Decimal(15, 2);
            totalTimesheetHours     : Decimal(10, 2);
            activeContractsCount    : Integer;
            draftContractsCount     : Integer;
            completedContractsCount : Integer;
            currencyBreakdown       : LargeString;
    };

    @readonly entity AuditLogs as projection on changelog.Changes;

    action askAssistant(
        prompt  : String,
        history : array of {
            role    : String;
            content : String;
        }
    ) returns {
        answer    : String;
        html      : String;
        mode      : String;
        highlights: array of {
            label : String;
            value : String;
        };
        chart     : {
            title     : String;
            chartType : String;
            items     : array of {
                label : String;
                value : Decimal(15, 2);
            };
        };
    };
}

// ─── 6. Collaboration (Notes & Attachments) ──────────────────────────────────
@path: 'collaboration'
@cds.server.body_parser.limit: '15mb'
service CollaborationService {
    entity Notes       as projection on my.Notes;
    entity Attachments as projection on my.Attachments;
}
