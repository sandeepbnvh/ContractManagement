namespace contractmanagement;

using { cuid, managed, Country, Currency } from '@sap/cds/common';
using from '@sap/cds-common-content';
using { 
    contractmanagement.ConsultantStatuses,
    contractmanagement.ProjectStatuses,
    contractmanagement.TimesheetStatuses,
    contractmanagement.InvoiceStatuses,
    contractmanagement.POTypes,
    contractmanagement.UserTypes,
    contractmanagement.TimesheetTypes,
    contractmanagement.ContractStatuses,
    contractmanagement.POStatuses
} from './statuses';

entity Users : cuid, managed {
    username       : String(100);
    password       : String(100);
    email          : String(255);
    userType_code  : String(20);
    userType       : Association to UserTypes on userType.code = userType_code;
    consultant     : Association to Consultants;
    
    @Core.MediaType: profilePicMimeType
    profilePic         : LargeBinary;
    @Core.IsMediaType: true
    profilePicMimeType : String(100);
    profilePicFileName : String(255);
}

entity Consultants : cuid, managed {
    firstName      : String(100) @mandatory;
    lastName       : String(100) @mandatory;
    fullName       : String(201);
    email          : String(255) @mandatory;
    phone          : String(20);
    dateOfBirth    : Date;
    employeeId     : String(50);
    billingType    : String(20) @mandatory; // 'HOURLY', 'WEEKLY', 'MONTHLY'
    designation    : String(100);
    dateOfJoining  : Date;
    status_code    : String(20) default 'ACTIVE';
    status         : Association to ConsultantStatuses on status.code = status_code;
    buyRate        : Decimal(15, 2);
    sellRate       : Decimal(15, 2);
    currency       : Currency;
    country        : Country;
    
    // Bank Payment Information (GDPR Sensitive data)
    bankName           : String(150);
    bankAccountNumber  : String(50) @PersonalData.IsPotentiallySensitive;
    bankRoutingNumber  : String(50) @PersonalData.IsPotentiallySensitive;
    swiftCode          : String(20) @PersonalData.IsPotentiallySensitive;

    assignments    : Composition of many ProjectAssignments on assignments.consultant = $self;
    timesheets     : Association to many Timesheets on timesheets.consultant = $self;
    notes          : Association to many Notes on notes.refId = ID and notes.refType = 'Consultants';
    attachments    : Association to many Attachments on attachments.refId = ID and attachments.refType = 'Consultants';
}

entity Projects : cuid, managed {
    projectCode    : String(50);
    name           : String(200) @mandatory;
    description    : String(1000);
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    status_code    : String(20) default 'PLANNED';
    status         : Association to ProjectStatuses on status.code = status_code;
    assignments    : Association to many ProjectAssignments on assignments.project = $self;
    contracts      : Association to many Contracts on contracts.project = $self;
    timesheets     : Association to many Timesheets on timesheets.project = $self;
    invoices       : Association to many Invoices on invoices.project = $self;
    notes          : Association to many Notes on notes.refId = ID and notes.refType = 'Projects';
    attachments    : Association to many Attachments on attachments.refId = ID and attachments.refType = 'Projects';
}

entity ProjectAssignments : cuid, managed {
    consultant     : Association to Consultants @mandatory;
    project        : Association to Projects @mandatory;
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    projectRate    : Decimal(15, 2) @mandatory;
    currency       : Currency;
}

entity Timesheets : cuid, managed {
    header         : Association to TimesheetHeaders;
    consultant     : Association to Consultants @mandatory;
    project        : Association to Projects @mandatory;
    date           : Date @mandatory;
    startTime      : Time;
    endTime        : Time;
    hoursWorked    : Decimal(4, 2) @mandatory;
    description    : String(500);
    taskDetails    : String(2000) @mandatory;
    status_code    : String(20) default 'DRAFT';
    status         : Association to TimesheetStatuses on status.code = status_code;
    type_code      : String(20);
    type           : Association to TimesheetTypes on type.code = type_code;
    invoice        : Association to Invoices;
    notes          : Association to many Notes on notes.refId = ID and notes.refType = 'Timesheets';
    attachments    : Association to many Attachments on attachments.refId = ID and attachments.refType = 'Timesheets';
}

entity TimesheetHeaders : cuid, managed {
    timesheetNumber : String(50);
    consultant      : Association to Consultants @mandatory;
    billingType     : String(20) @mandatory; // 'HOURLY', 'WEEKLY', 'MONTHLY'
    month           : Date;  // Selection of any date inside the target month
    week            : Date;       // Start date of the week
    status_code     : String(20) default 'DRAFT';
    status          : Association to TimesheetStatuses on status.code = status_code;
    items           : Composition of many Timesheets on items.header = $self;
}

entity Contracts : cuid, managed {
    contractNumber : String(100);
    description    : String(500);
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    value          : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    project        : Association to Projects @mandatory;
    purchaseOrders : Association to many PurchaseOrders on purchaseOrders.contract = $self;
    invoices       : Association to many Invoices on invoices.contract = $self;
    status_code    : String(20) default 'DRAFT';
    status         : Association to ContractStatuses on status.code = status_code;
    notes          : Association to many Notes on notes.refId = ID and notes.refType = 'Contracts';
    attachments    : Association to many Attachments on attachments.refId = ID and attachments.refType = 'Contracts';
}

entity PurchaseOrders : cuid, managed {
    poNumber       : String(100);
    amount         : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    date           : Date @mandatory;
    poType_code    : String(20) @mandatory;
    poType         : Association to POTypes on poType.code = poType_code;
    contract       : Association to Contracts @mandatory;
    status_code    : String(20) default 'DRAFT';
    status         : Association to POStatuses on status.code = status_code;
    notes          : Association to many Notes on notes.refId = ID and notes.refType = 'PurchaseOrders';
    attachments    : Association to many Attachments on attachments.refId = ID and attachments.refType = 'PurchaseOrders';
}

entity Invoices : cuid, managed {
    invoiceNumber  : String(100);
    invoiceDate    : Date @mandatory;
    contract       : Association to Contracts @mandatory;
    project        : Association to Projects @mandatory;
    amount         : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    status_code    : String(20) default 'DRAFT';
    status         : Association to InvoiceStatuses on status.code = status_code;
    timesheets     : Association to many Timesheets on timesheets.invoice = $self;
    notes          : Association to many Notes on notes.refId = ID and notes.refType = 'Invoices';
    attachments    : Association to many Attachments on attachments.refId = ID and attachments.refType = 'Invoices';
}

entity Notes : cuid, managed {
    refId       : UUID;
    refType     : String(100);
    title       : String(255);
    content     : String(5000);
    author      : String(100);
    
}

entity Attachments : cuid, managed {
    refId       : UUID;
    refType     : String(100);
    @Core.MediaType: mimeType
    content     : LargeBinary;
    @Core.IsMediaType: true
    mimeType    : String(100);
    fileName    : String(255);
    size        : Integer;
    uploadedBy  : String(100);
    uploadedOn  : DateTime;

}
