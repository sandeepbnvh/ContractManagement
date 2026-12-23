namespace contractmanagement;

using { cuid, managed } from '@sap/cds/common';
using { contractmanagement.ProjectStatuses } from '../statuses';

using from './business-partners';

@assert.unique: { projectCode: [ projectCode ] }
entity Projects : cuid, managed {
    projectCode    : String(50);
    name           : String(200) @mandatory;
    description    : String(1000);
    customer       : Association to contractmanagement.BusinessPartners @mandatory; // Always tied to a CUSTOMER BP
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    status_code    : String(20) default 'PLANNING';
    status         : Association to ProjectStatuses on status.code = status_code;
}

/**
 * Atomic sequence counter table used by srv/handlers/sequence-helper.js
 * to allocate unique human-readable numbers under concurrent saves.
 */
entity NumberRanges {
    key name         : String(60);
        currentValue : Integer not null default 0;
}
