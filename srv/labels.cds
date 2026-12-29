using { contractmanagement as db } from '../db/schema';
using { AnalyticsService } from './services';

annotate db.BusinessPartners with {
    bpNumber          @title : 'BP Number';
    name              @title : 'Partner Name';
    legalName         @title : 'Legal Name';
    roleType_code     @title : 'Role Type';
    roleType          @title : 'Role Type';
    taxId             @title : 'Tax ID';
    email             @title : 'Email Address';
    phoneCountryCode  @title : 'Country Code';
    phone             @title : 'Phone Number';
    website           @title : 'Website';
    status_code       @title : 'Status';
    status            @title : 'Status';
    bankName          @title : 'Bank Name';
    bankAccountNumber @title : 'Bank Account Number';
    bankRoutingNumber @title : 'Bank Routing Number';
    swiftCode         @title : 'SWIFT / BIC Code';
};

annotate db.Consultants with {
    employeeId        @title : 'Employee ID';
    firstName         @title : 'First Name';
    lastName          @title : 'Last Name';
    fullName          @title : 'Full Name';
    email             @title : 'Email Address';
    phoneCountryCode  @title : 'Country Code';
    phone             @title : 'Phone Number';
    dateOfBirth       @title : 'Date of Birth';
    designation       @title : 'Designation';
    dateOfJoining     @title : 'Date of Joining';
    billingType       @title : 'Billing Type';
    source_code       @title : 'Source';
    status_code       @title : 'Status';
    status            @title : 'Status';
    vendor            @title : 'Vendor';
    buyRate           @title : 'Buy Rate';
    sellRate          @title : 'Sell Rate';
    currency          @title : 'Currency';
    country           @title : 'Country';
    bankName          @title : 'Bank Name';
    bankAccountNumber @title : 'Bank Account Number';
    bankRoutingNumber @title : 'Bank Routing Number';
    swiftCode         @title : 'SWIFT / BIC Code';
};

annotate db.ProjectAssignments with {
    consultant     @title : 'Consultant';
    project        @title : 'Project';
    startDate      @title : 'Start Date';
    endDate        @title : 'End Date';
    customSellRate @title : 'Custom Sell Rate';
    customBuyRate  @title : 'Custom Buy Rate';
    currency       @title : 'Currency';
};

annotate db.Projects with {
    projectCode @title : 'Project Code';
    name        @title : 'Project Name';
    description @title : 'Description';
    customer    @title : 'Customer';
    startDate   @title : 'Start Date';
    endDate     @title : 'End Date';
    status_code @title : 'Status';
    status      @title : 'Status';
};

annotate db.CustomerContracts with {
    contractNumber @title : 'Contract Number';
    description    @title : 'Description';
    customer       @title : 'Customer';
    project        @title : 'Project';
    startDate      @title : 'Start Date';
    endDate        @title : 'End Date';
    totalValue     @title : 'Total Value';
    currency       @title : 'Currency';
    status_code    @title : 'Status';
    status         @title : 'Status';
};

annotate db.CustomerContractItems with {
    itemNumber   @title : 'Item Number';
    description  @title : 'Description';
    billingModel @title : 'Billing Model';
    targetValue  @title : 'Target Value';
    currency     @title : 'Currency';
};

annotate db.CustomerPOs with {
    poNumber            @title : 'PO Number';
    date                @title : 'PO Date';
    status_code         @title : 'Status';
    status              @title : 'Status';
    customerContract    @title : 'Customer Contract';
};

annotate db.CustomerPOItems with {
    itemNumber      @title : 'Item Number';
    allocatedAmount @title : 'Allocated Amount';
    currency        @title : 'Currency';
};

annotate db.VendorContracts with {
    contractNumber @title : 'Contract Number';
    description    @title : 'Description';
    vendor         @title : 'Vendor';
    project        @title : 'Project';
    startDate      @title : 'Start Date';
    endDate        @title : 'End Date';
    valueLimit     @title : 'Value Limit';
    currency       @title : 'Currency';
    status_code    @title : 'Status';
    status         @title : 'Status';
};

annotate db.VendorContractItems with {
    itemNumber   @title : 'Item Number';
    description  @title : 'Description';
    targetValue  @title : 'Target Value';
    currency     @title : 'Currency';
};

annotate db.VendorPOs with {
    poNumber          @title : 'PO Number';
    date              @title : 'PO Date';
    status_code       @title : 'Status';
    status            @title : 'Status';
    vendorContract    @title : 'Vendor Contract';
};

annotate db.VendorPOItems with {
    itemNumber            @title : 'Item Number';
    orderedAmount         @title : 'Ordered Amount';
    currency              @title : 'Currency';
    poType_code           @title : 'PO Type';
    poType                @title : 'PO Type';
};

annotate db.TimesheetHeaders with {
    timesheetNumber @title : 'Timesheet Number';
    consultant      @title : 'Consultant';
    billingType     @title : 'Billing Type';
    month           @title : 'Month';
    week            @title : 'Week';
    status_code     @title : 'Status';
    status          @title : 'Status';
};

annotate db.Timesheets with {
    date          @title : 'Date';
    startTime     @title : 'Start Time';
    endTime       @title : 'End Time';
    hoursWorked   @title : 'Hours Worked';
    description   @title : 'Description';
    taskDetails   @title : 'Task Details';
    status_code   @title : 'Status';
    type_code     @title : 'Type';
};

annotate db.CustomerInvoices with {
    invoiceNumber       @title : 'Invoice Number';
    billingPeriodStart  @title : 'Period Start';
    billingPeriodEnd    @title : 'Period End';
    totalAmount         @title : 'Total Amount';
    taxAmount           @title : 'Tax Amount';
    dueDate             @title : 'Due Date';
    status_code         @title : 'Status';
};

annotate db.CustomerInvoiceItems with {
    itemNumber              @title : 'Item Number';
    description             @title : 'Description';
    quantity                @title : 'Quantity (hrs)';
    rate                    @title : 'Rate';
    amount                  @title : 'Amount';
};

annotate db.VendorInvoices with {
    invoiceNumber     @title : 'Invoice Number';
    vendorInvoiceRef  @title : 'Vendor Invoice Ref';
    totalAmount       @title : 'Total Amount';
    taxAmount         @title : 'Tax Amount';
    receivedDate      @title : 'Received Date';
    dueDate           @title : 'Due Date';
    status_code       @title : 'Status';
};

annotate db.VendorInvoiceItems with {
    itemNumber      @title : 'Item Number';
    description     @title : 'Description';
    amount          @title : 'Amount';
};

annotate db.Users with {
    username           @title : 'Username';
    email              @title : 'Email Address';
    userType_code      @title : 'User Role';
    createdAt          @title : 'Created At';
    modifiedAt         @title : 'Modified At';
};

annotate AnalyticsService.AuditLogs with {
    entity           @title : 'Entity';
    objectID         @title : 'Object ID';
    attribute        @title : 'Field';
    valueChangedFrom @title : 'Previous Value';
    valueChangedTo   @title : 'New Value';
    modification     @title : 'Action';
    createdBy        @title : 'Changed By';
    createdAt        @title : 'Timestamp';
};

// Ensure managed association labels propagate to generated *_ID foreign keys in OData V2
annotate db.CustomerPOItems with {
    contractItem @title : 'Contract Item';
    po           @title : 'Purchase Order';
};

annotate db.VendorPOItems with {
    project            @title : 'Project';
    vendorContractItem @title : 'Vendor Contract Item';
    po                 @title : 'Vendor PO';
};

annotate db.Timesheets with {
    header     @title : 'Timesheet Header';
    consultant @title : 'Consultant';
    project    @title : 'Project';
    status     @title : 'Status';
    type       @title : 'Type';
};

annotate db.CustomerInvoices with {
    customer         @title : 'Customer';
    project          @title : 'Project';
    customerContract @title : 'Customer Contract';
    customerPO       @title : 'Customer PO';
    currency         @title : 'Currency';
};

annotate db.CustomerInvoiceItems with {
    project              @title : 'Project';
    customerContractItem @title : 'Contract Item';
    customerPOItem       @title : 'PO Item';
    invoice              @title : 'Customer Invoice';
};

annotate db.VendorInvoices with {
    vendor         @title : 'Vendor';
    vendorContract @title : 'Vendor Contract';
    vendorPO       @title : 'Vendor PO';
    currency       @title : 'Currency';
};

annotate db.VendorInvoiceItems with {
    vendorPOItem @title : 'Vendor PO Item';
    invoice      @title : 'Vendor Invoice';
};

annotate db.Users with {
    userType        @title : 'User Role';
    consultant      @title : 'Consultant';
    businessPartner @title : 'Business Partner';
};

// Built-in clickable links in SAPUI5 SmartField & SmartTable (mailto:, tel:, URL)
annotate db.BusinessPartners with {
    email   @Communication.IsEmailAddress;
    phone   @Communication.IsPhoneNumber;
    website @Core.IsURL;
};

annotate db.Consultants with {
    email @Communication.IsEmailAddress;
    phone @Communication.IsPhoneNumber;
};

annotate db.Users with {
    email @Communication.IsEmailAddress;
};

annotate db.BusinessPartners with {
    pan                 @title : 'PAN';
    tan                 @title : 'TAN';
    gstin               @title : 'GSTIN';
    gstRegistrationType @title : 'GST Registration Type';
    stateCode           @title : 'State Code';
    isUnionTerritory    @title : 'Union Territory';
    billingAddress      @title : 'Billing Address';
    isTdsApplicable     @title : 'TDS Applicable';
    defaultTdsSection   @title : 'Default TDS Section';
    tdsEntityType       @title : 'TDS Entity Type';
    tdsLowerCertNo      @title : 'Lower Deduction Cert #';
    tdsLowerCertRate    @title : 'Lower Cert Rate (%)';
    tdsLowerCertValidTo @title : 'Lower Cert Valid To';
};

annotate db.CustomerInvoices with {
    documentType           @title : 'Document Type';
    supplierStateCode      @title : 'Supplier State Code';
    placeOfSupplyStateCode @title : 'Place of Supply State';
    supplyType             @title : 'Supply Type';
    isReverseCharge        @title : 'Reverse Charge (RCM)';
    isTaxInclusive         @title : 'Tax Inclusive';
    subtotalAmount         @title : 'Subtotal';
    discountAmount         @title : 'Discount';
    taxableAmount          @title : 'Taxable Value';
    cgstAmount             @title : 'CGST';
    sgstAmount             @title : 'SGST';
    igstAmount             @title : 'IGST';
    utgstAmount            @title : 'UTGST';
    cessAmount             @title : 'Cess';
    roundOffAmount         @title : 'Round Off';
    paidAmount             @title : 'Paid Amount';
    outstandingAmount      @title : 'Outstanding';
    fiscalYear             @title : 'Fiscal Year';
    partyGstin             @title : 'Party GSTIN';
    partyPan               @title : 'Party PAN';
};

annotate db.VendorInvoices with {
    documentType           @title : 'Document Type';
    supplierStateCode      @title : 'Supplier State Code';
    placeOfSupplyStateCode @title : 'Place of Supply State';
    supplyType             @title : 'Supply Type';
    isReverseCharge        @title : 'Reverse Charge (RCM)';
    subtotalAmount         @title : 'Subtotal';
    taxableAmount          @title : 'Taxable Value';
    cgstAmount             @title : 'CGST';
    sgstAmount             @title : 'SGST';
    igstAmount             @title : 'IGST';
    tdsSection             @title : 'TDS Section';
    tdsRate                @title : 'TDS Rate (%)';
    tdsAmount              @title : 'TDS Deducted';
    netPayableAmount       @title : 'Net Payable';
    paidAmount             @title : 'Paid Amount';
    outstandingAmount      @title : 'Outstanding';
    fiscalYear             @title : 'Fiscal Year';
    partyGstin             @title : 'Party GSTIN';
    partyPan               @title : 'Party PAN';
};
