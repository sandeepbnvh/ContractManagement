namespace contractmanagement;

using { cuid, managed } from '@sap/cds/common';
using { contractmanagement.ProjectStatuses } from '../statuses';

using from './consultants';
using from './contracts';
using from './timesheets';
using from './invoices';
using from './attachments';

entity Projects : cuid, managed {
    projectCode    : String(50);
    name           : String(200) @mandatory;
    description    : String(1000);
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    status_code    : String(20) default 'PLANNED';
    status         : Association to ProjectStatuses on status.code = status_code;
}
