namespace contractmanagement;

using { cuid, managed, Currency } from '@sap/cds/common';
using {
    contractmanagement.ContractStatuses,
    contractmanagement.POTypes,
    contractmanagement.POStatuses
} from '../statuses';

using from './business-partners';
using from './projects';

// ─── Sell-Side (Customer) ────────────────────────────────────────────────────

/**
 * Legal agreement between your company and the customer.
 * FK associations are defined here for CDS compile-time visibility.
 */
entity CustomerContracts : cuid, managed {
    contractNumber : String(100);
    description    : String(500);
    customer       : Association to contractmanagement.BusinessPartners @mandatory;
    project        : Association to contractmanagement.Projects          @mandatory;
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    totalValue     : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    status_code    : String(20) default 'DRAFT';
    status         : Association to ContractStatuses on status.code = status_code;
}

/**
 * Purchase Order issued BY the customer TO your company.
 * poNumber is provided by the customer (not auto-generated).
 */
entity CustomerPOs : cuid, managed {
    poNumber             : String(100) @mandatory; // Customer-issued PO reference
    date                 : Date @mandatory;
    allocatedAmount      : Decimal(15, 2) @mandatory;
    currency             : Currency @mandatory;
    customerContract     : Association to CustomerContracts @mandatory;
    status_code          : String(20) default 'ACTIVE';
    status               : Association to POStatuses on status.code = status_code;
}

// ─── Buy-Side (Vendor) ───────────────────────────────────────────────────────

/**
 * Frame agreement with a vendor/subcontractor agency supplying workforce.
 */
entity VendorContracts : cuid, managed {
    contractNumber : String(100);
    description    : String(500);
    vendor         : Association to contractmanagement.BusinessPartners @mandatory;
    project        : Association to contractmanagement.Projects;          // Optional – master frame agreement
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    valueLimit     : Decimal(15, 2); // Max financial liability cap
    currency       : Currency @mandatory;
    status_code    : String(20) default 'DRAFT';
    status         : Association to ContractStatuses on status.code = status_code;
}

/**
 * Purchase Order issued BY your company TO the vendor.
 * poNumber is auto-generated internally.
 */
entity VendorPOs : cuid, managed {
    poNumber       : String(100); // Auto-generated (VPO prefix)
    date           : Date;
    orderedAmount  : Decimal(15, 2) @mandatory;
    currency       : Currency @mandatory;
    vendorContract : Association to VendorContracts @mandatory;
    poType_code    : String(20) @mandatory;
    poType         : Association to POTypes on poType.code = poType_code;
    status_code    : String(20) default 'DRAFT';
    status         : Association to POStatuses on status.code = status_code;
}
