namespace contractmanagement;

using { cuid, managed, Currency } from '@sap/cds/common';
using { contractmanagement.ContractStatuses, contractmanagement.POTypes, contractmanagement.POStatuses } from '../statuses';

using from './projects';
using from './invoices';
using from './attachments';

entity Contracts : cuid, managed {
    contractNumber : String(100);
    description    : String(500);
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    value          : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    purchaseOrders : Association to many PurchaseOrders on purchaseOrders.contract = $self;
    status_code    : String(20) default 'DRAFT';
    status         : Association to ContractStatuses on status.code = status_code;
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
}
