namespace contractmanagement;

using { cuid, managed, Currency } from '@sap/cds/common';
using { contractmanagement.InvoiceStatuses } from '../statuses';

using from './contracts';
using from './projects';
using from './timesheets';
using from './attachments';

entity Invoices : cuid, managed {
    invoiceNumber  : String(100);
    invoiceDate    : Date @mandatory;
    amount         : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    status_code    : String(20) default 'DRAFT';
    status         : Association to InvoiceStatuses on status.code = status_code;
}
