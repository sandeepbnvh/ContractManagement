namespace contractmanagement;

using { cuid, managed } from '@sap/cds/common';
using { contractmanagement.TimesheetStatuses, contractmanagement.TimesheetTypes } from '../statuses';

using from './consultants';
using from './projects';
using from './invoices';
using from './attachments';

entity Timesheets : cuid, managed {
    header              : Association to TimesheetHeaders;
    consultant          : Association to contractmanagement.Consultants @mandatory;
    project             : Association to contractmanagement.Projects     @mandatory;
    customerInvoiceItem : Association to contractmanagement.CustomerInvoiceItems;  // Linked during customer billing run (item level)
    vendorInvoiceItem   : Association to contractmanagement.VendorInvoiceItems;    // Linked during vendor cost settlement (item level)
    customerInvoice     : Association to contractmanagement.CustomerInvoices;      // Helper header link
    vendorInvoice       : Association to contractmanagement.VendorInvoices;        // Helper header link
    date                : Date @mandatory;
    startTime           : Time;
    endTime             : Time;
    hoursWorked         : Decimal(4, 2) @mandatory;
    description         : String(500);
    taskDetails         : String(2000) @mandatory;
    status_code         : String(20) default 'DRAFT';
    status              : Association to TimesheetStatuses on status.code = status_code;
    type_code           : String(20);
    type                : Association to TimesheetTypes on type.code = type_code;
}

@assert.unique: { timesheetNumber: [ timesheetNumber ] }
entity TimesheetHeaders : cuid, managed {
    timesheetNumber : String(50);
    consultant      : Association to contractmanagement.Consultants @mandatory;
    billingType     : String(20) @mandatory; // 'HOURLY', 'WEEKLY', 'MONTHLY'
    month           : Date;  // Selection of any date inside the target month
    week            : Date;  // Start date of the week
    status_code     : String(20) default 'DRAFT';
    status          : Association to TimesheetStatuses on status.code = status_code;
    items           : Composition of many Timesheets on items.header = $self;
}
