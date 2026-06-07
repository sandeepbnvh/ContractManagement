namespace contractmanagement;

using { cuid, managed } from '@sap/cds/common';
using { contractmanagement.TimesheetStatuses, contractmanagement.TimesheetTypes } from '../statuses';

using from './consultants';
using from './projects';
using from './invoices';
using from './attachments';

entity Timesheets : cuid, managed {
    header          : Association to TimesheetHeaders;
    consultant      : Association to contractmanagement.Consultants @mandatory;
    project         : Association to contractmanagement.Projects     @mandatory;
    customerInvoice : Association to contractmanagement.CustomerInvoices;  // Linked during customer billing run
    vendorInvoice   : Association to contractmanagement.VendorInvoices;   // Linked during vendor cost settlement
    date            : Date @mandatory;
    startTime       : Time;
    endTime         : Time;
    hoursWorked     : Decimal(4, 2) @mandatory;
    description     : String(500);
    taskDetails     : String(2000) @mandatory;
    status_code     : String(20) default 'DRAFT';
    status          : Association to TimesheetStatuses on status.code = status_code;
    type_code       : String(20);
    type            : Association to TimesheetTypes on type.code = type_code;
}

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
