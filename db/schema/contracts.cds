namespace contractmanagement;

using {
  cuid,
  managed,
  Currency
} from '@sap/cds/common';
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
 */
@assert.unique: { contractNumber: [ contractNumber ] }
entity CustomerContracts : cuid, managed {
  contractNumber : String(100);
  description    : String(500);
  customer       : Association to contractmanagement.BusinessPartners @mandatory;
  project        : Association to contractmanagement.Projects; // Optional – master frame agreement
  startDate      : Date                                               @mandatory;
  endDate        : Date                                               @mandatory;
  totalValue     : Decimal(15, 2)                                     @mandatory;
  currency       : Currency                                           @mandatory;
  status_code    : String(20) default 'DRAFT';
  status         : Association to ContractStatuses
                     on status.code = status_code;
  renewedFromContract : Association to CustomerContracts;
  items          : Composition of many CustomerContractItems
                     on items.contract = $self;
}

/**
 * Specific scope line items of the Customer Contract.
 */
@assert.unique: { contractItemNumber: [ contract, itemNumber ] }
entity CustomerContractItems : cuid, managed {
  itemNumber   : String(10); // e.g. '10', '20'
  description  : String(255);
  billingModel : String(20) @mandatory; // TIME_MATERIAL / FIXED_PRICE / MILESTONE
  targetValue  : Decimal(15, 2);
  currency     : Currency;
  contract     : Association to CustomerContracts;
}

/**
 * Purchase Order issued BY the customer TO your company.
 */
@assert.unique: { contractPoNumber: [ customerContract, poNumber ] }
entity CustomerPOs : cuid, managed {
  poNumber         : String(100)                      @mandatory; // Customer-issued PO reference
  date             : Date                             @mandatory;
  status_code      : String(20) default 'DRAFT';
  status           : Association to POStatuses
                       on status.code = status_code;
  customerContract : Association to CustomerContracts @mandatory;
  items            : Composition of many CustomerPOItems
                       on items.po = $self;
}

/**
 * Specific funding line item allocated against a CustomerContractItem.
 */
@assert.unique: { poItemNumber: [ po, itemNumber ] }
entity CustomerPOItems : cuid, managed {
  itemNumber      : String(10);
  allocatedAmount : Decimal(15, 2)                       @mandatory;
  currency        : Currency                             @mandatory;
  contractItem    : Association to CustomerContractItems @mandatory;
  po              : Association to CustomerPOs;
}

// ─── Buy-Side (Vendor) ───────────────────────────────────────────────────────

/**
 * Frame agreement with a vendor/subcontractor agency supplying workforce.
 */
@assert.unique: { contractNumber: [ contractNumber ] }
entity VendorContracts : cuid, managed {
  contractNumber : String(100);
  description    : String(500);
  vendor         : Association to contractmanagement.BusinessPartners @mandatory;
  project        : Association to contractmanagement.Projects; // Optional – master frame agreement
  startDate      : Date                                               @mandatory;
  endDate        : Date                                               @mandatory;
  valueLimit     : Decimal(15, 2); // Max financial liability cap
  currency       : Currency                                           @mandatory;
  status_code    : String(20) default 'DRAFT';
  status         : Association to ContractStatuses
                     on status.code = status_code;
  renewedFromContract : Association to VendorContracts;
  items          : Composition of many VendorContractItems
                     on items.contract = $self;
}

/**
 * Specific scope line items of the Vendor Contract.
 */
@assert.unique: { vendorContractItemNumber: [ contract, itemNumber ] }
entity VendorContractItems : cuid, managed {
  itemNumber  : String(10);
  description : String(255);
  targetValue : Decimal(15, 2);
  currency    : Currency;
  contract    : Association to VendorContracts;
}

/**
 * Purchase Order issued BY your company TO the vendor.
 */
@assert.unique: { poNumber: [ poNumber ] }
entity VendorPOs : cuid, managed {
  poNumber       : String(100); // Auto-generated (VPO prefix)
  date           : Date;
  vendorContract : Association to VendorContracts @mandatory;
  status_code    : String(20) default 'DRAFT';
  status         : Association to POStatuses
                     on status.code = status_code;
  items          : Composition of many VendorPOItems
                     on items.po = $self;
}

/**
 * Specific line item issued against a VendorContractItem for a project.
 */
@assert.unique: { vendorPoItemNumber: [ po, itemNumber ] }
entity VendorPOItems : cuid, managed {
  itemNumber         : String(10);
  orderedAmount      : Decimal(15, 2)                             @mandatory;
  currency           : Currency                                   @mandatory;
  poType_code        : String(20)                                 @mandatory;
  poType             : Association to POTypes
                         on poType.code = poType_code;
  project            : Association to contractmanagement.Projects @mandatory;
  vendorContractItem : Association to VendorContractItems         @mandatory;
  po                 : Association to VendorPOs;
}

// ─── Versioned Contract Amendments ───────────────────────────────────────────

@assert.unique: { contractAmendmentNumber: [ amendmentNumber ] }
entity ContractAmendments : cuid, managed {
  contractType         : String(20)  @mandatory; // 'CUSTOMER' | 'VENDOR'
  contractId           : UUID        @mandatory;
  amendmentNumber      : String(100);
  versionNumber        : Integer     @mandatory;
  status_code          : String(20)  default 'DRAFT'; // DRAFT | SUBMITTED | APPROVED | APPLIED | REJECTED
  effectiveDate        : Date        @mandatory;
  proposedEndDate      : Date;
  proposedValue        : Decimal(15, 2);
  proposedDescription  : String(500);
  currency_code        : String(3);
  reason               : String(500) @mandatory;
  submittedBy          : String(100);
  submittedAt          : Timestamp;
  approvedBy           : String(100);
  approvedAt           : Timestamp;
  appliedBy            : String(100);
  appliedAt            : Timestamp;
  rejectedBy           : String(100);
  rejectedAt           : Timestamp;
  rejectionReason      : String(500);
  selfApprovalOverride : Boolean     default false;
  beforeSnapshotJson   : LargeString;
  afterSnapshotJson    : LargeString;
  items                : Composition of many ContractAmendmentItems
                           on items.amendment = $self;
}

entity ContractAmendmentItems : cuid, managed {
  amendment     : Association to ContractAmendments;
  sourceItemId  : UUID;
  actionType    : String(20) default 'UNCHANGED'; // UNCHANGED | ADD | MODIFY | REMOVE
  itemNumber    : String(10);
  description   : String(255);
  billingModel  : String(20);
  targetValue   : Decimal(15, 2);
  currency_code : String(3);
}
