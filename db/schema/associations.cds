namespace contractmanagement;

using from './business-partners';
using from './consultants';
using from './projects';
using from './timesheets';
using from './contracts';
using from './invoices';
using from './attachments';

// ─── BusinessPartners ────────────────────────────────────────────────────────
extend entity contractmanagement.BusinessPartners with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'BusinessPartners';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'BusinessPartners';
};

// ─── Consultants ─────────────────────────────────────────────────────────────
extend entity contractmanagement.Consultants with {
    timesheets  : Association to many contractmanagement.Timesheets  on timesheets.consultant = $self;
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'Consultants';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Consultants';
};

// ─── Projects ────────────────────────────────────────────────────────────────
extend entity contractmanagement.Projects with {
    assignments       : Association to many contractmanagement.ProjectAssignments on assignments.project  = $self;
    customerContracts : Association to many contractmanagement.CustomerContracts  on customerContracts.project = $self;
    vendorContracts   : Association to many contractmanagement.VendorContracts    on vendorContracts.project   = $self;
    timesheets        : Association to many contractmanagement.Timesheets         on timesheets.project        = $self;
    customerInvoices  : Association to many contractmanagement.CustomerInvoices   on customerInvoices.project  = $self;
    notes             : Association to many contractmanagement.Notes              on notes.refId = ID       and notes.refType = 'Projects';
    attachments       : Association to many contractmanagement.Attachments        on attachments.refId = ID and attachments.refType = 'Projects';
};

// ─── Timesheets ──────────────────────────────────────────────────────────────
// (Forward FK associations are defined in timesheets.cds; only back-links remain here)
extend entity contractmanagement.Timesheets with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'Timesheets';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Timesheets';
};

// ─── CustomerContracts ───────────────────────────────────────────────────────
// (Forward FK: customer, project already in contracts.cds)
extend entity contractmanagement.CustomerContracts with {
    customerPOs : Composition of many contractmanagement.CustomerPOs on customerPOs.customerContract = $self;
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'CustomerContracts';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'CustomerContracts';
};

// ─── CustomerPOs ─────────────────────────────────────────────────────────────
// (Forward FK: customerContract already in contracts.cds)
extend entity contractmanagement.CustomerPOs with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'CustomerPOs';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'CustomerPOs';
};

// ─── VendorContracts ─────────────────────────────────────────────────────────
// (Forward FK: vendor, project already in contracts.cds)
extend entity contractmanagement.VendorContracts with {
    vendorPOs   : Composition of many contractmanagement.VendorPOs on vendorPOs.vendorContract = $self;
    notes       : Association to many contractmanagement.Notes     on notes.refId = ID       and notes.refType = 'VendorContracts';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'VendorContracts';
};

// ─── VendorPOs ───────────────────────────────────────────────────────────────
// (Forward FK: vendorContract already in contracts.cds)
extend entity contractmanagement.VendorPOs with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'VendorPOs';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'VendorPOs';
};

// ─── CustomerInvoices ────────────────────────────────────────────────────────
// (Forward FKs: customer, project, customerContract, customerPO already in invoices.cds)
extend entity contractmanagement.CustomerInvoices with {
    timesheets  : Association to many contractmanagement.Timesheets    on timesheets.customerInvoice = $self;
    notes       : Association to many contractmanagement.Notes         on notes.refId = ID       and notes.refType = 'CustomerInvoices';
    attachments : Association to many contractmanagement.Attachments   on attachments.refId = ID and attachments.refType = 'CustomerInvoices';
};

// ─── VendorInvoices ──────────────────────────────────────────────────────────
// (Forward FKs: vendor, vendorContract, vendorPO already in invoices.cds)
extend entity contractmanagement.VendorInvoices with {
    timesheets  : Association to many contractmanagement.Timesheets   on timesheets.vendorInvoice = $self;
    notes       : Association to many contractmanagement.Notes        on notes.refId = ID       and notes.refType = 'VendorInvoices';
    attachments : Association to many contractmanagement.Attachments  on attachments.refId = ID and attachments.refType = 'VendorInvoices';
};

// ─── CustomerContractItems ───────────────────────────────────────────────────
extend entity contractmanagement.CustomerContractItems with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'CustomerContractItems';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'CustomerContractItems';
};

// ─── CustomerPOItems ─────────────────────────────────────────────────────────
extend entity contractmanagement.CustomerPOItems with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'CustomerPOItems';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'CustomerPOItems';
};

// ─── VendorContractItems ─────────────────────────────────────────────────────
extend entity contractmanagement.VendorContractItems with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'VendorContractItems';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'VendorContractItems';
};

// ─── VendorPOItems ───────────────────────────────────────────────────────────
extend entity contractmanagement.VendorPOItems with {
    notes       : Association to many contractmanagement.Notes       on notes.refId = ID       and notes.refType = 'VendorPOItems';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'VendorPOItems';
};

// ─── CustomerInvoiceItems ────────────────────────────────────────────────────
extend entity contractmanagement.CustomerInvoiceItems with {
    timesheets  : Association to many contractmanagement.Timesheets    on timesheets.customerInvoiceItem = $self;
    notes       : Association to many contractmanagement.Notes         on notes.refId = ID       and notes.refType = 'CustomerInvoiceItems';
    attachments : Association to many contractmanagement.Attachments   on attachments.refId = ID and attachments.refType = 'CustomerInvoiceItems';
};

// ─── VendorInvoiceItems ──────────────────────────────────────────────────────
extend entity contractmanagement.VendorInvoiceItems with {
    timesheets  : Association to many contractmanagement.Timesheets   on timesheets.vendorInvoiceItem = $self;
    notes       : Association to many contractmanagement.Notes        on notes.refId = ID       and notes.refType = 'VendorInvoiceItems';
    attachments : Association to many contractmanagement.Attachments  on attachments.refId = ID and attachments.refType = 'VendorInvoiceItems';
};
