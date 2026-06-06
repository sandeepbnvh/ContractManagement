using { contractmanagement as my } from '../db/schema';

service ContractService {
    @odata.draft.enabled
    entity Consultants as projection on my.Consultants;

    @odata.draft.enabled
    entity Projects as projection on my.Projects;

    entity ProjectAssignments as projection on my.ProjectAssignments;
    
    @odata.draft.enabled
    entity TimesheetHeaders as projection on my.TimesheetHeaders;
    
    entity Timesheets as projection on my.Timesheets;

    @odata.draft.enabled
    entity Contracts as projection on my.Contracts;

    entity PurchaseOrders as projection on my.PurchaseOrders;

    @odata.draft.enabled
    entity Invoices as projection on my.Invoices;

    entity Users as projection on my.Users;
    entity Notes as projection on my.Notes;
    entity Attachments as projection on my.Attachments;

    // Status & Type entities exposed for Value Helps
    @readonly
    entity ConsultantStatuses as projection on my.ConsultantStatuses;
    @readonly
    entity ProjectStatuses as projection on my.ProjectStatuses;
    @readonly
    entity TimesheetStatuses as projection on my.TimesheetStatuses;
    @readonly
    entity InvoiceStatuses as projection on my.InvoiceStatuses;
    @readonly
    entity POTypes as projection on my.POTypes;
    @readonly
    entity UserTypes as projection on my.UserTypes;
    @readonly
    entity TimesheetTypes as projection on my.TimesheetTypes;
    @readonly
    entity ContractStatuses as projection on my.ContractStatuses;
    @readonly
    entity POStatuses as projection on my.POStatuses;

    // Custom Actions for user authentication and onboarding
    action register(
        username  : String, 
        password  : String, 
        email     : String, 
        userType  : String, 
        firstName : String, 
        lastName  : String
    ) returns Users;

    action login(
        username  : String, 
        password  : String
    ) returns { 
        token        : String; 
        userType     : String; 
        username     : String; 
        consultantId : UUID; 
    };

    action resetPassword(
        userId      : UUID,
        newPassword : String
    ) returns String;
}
