namespace contractmanagement;

using from './consultants';
using from './projects';
using from './timesheets';
using from './contracts';
using from './invoices';
using from './attachments';

extend entity contractmanagement.Consultants with {
    timesheets  : Association to many contractmanagement.Timesheets on timesheets.consultant = $self;
    notes       : Association to many contractmanagement.Notes on notes.refId = ID and notes.refType = 'Consultants';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Consultants';
};

extend entity contractmanagement.ProjectAssignments with {
    project     : Association to contractmanagement.Projects @mandatory;
};

extend entity contractmanagement.Projects with {
    assignments : Association to many contractmanagement.ProjectAssignments on assignments.project = $self;
    contracts   : Association to many contractmanagement.Contracts on contracts.project = $self;
    timesheets  : Association to many contractmanagement.Timesheets on timesheets.project = $self;
    invoices    : Association to many contractmanagement.Invoices on invoices.project = $self;
    notes       : Association to many contractmanagement.Notes on notes.refId = ID and notes.refType = 'Projects';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Projects';
};

extend entity contractmanagement.Timesheets with {
    consultant  : Association to contractmanagement.Consultants @mandatory;
    project     : Association to contractmanagement.Projects @mandatory;
    invoice     : Association to contractmanagement.Invoices;
    notes       : Association to many contractmanagement.Notes on notes.refId = ID and notes.refType = 'Timesheets';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Timesheets';
};

extend entity contractmanagement.TimesheetHeaders with {
    consultant  : Association to contractmanagement.Consultants @mandatory;
};

extend entity contractmanagement.Contracts with {
    project     : Association to contractmanagement.Projects @mandatory;
    invoices    : Association to many contractmanagement.Invoices on invoices.contract = $self;
    notes       : Association to many contractmanagement.Notes on notes.refId = ID and notes.refType = 'Contracts';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Contracts';
};

extend entity contractmanagement.PurchaseOrders with {
    notes       : Association to many contractmanagement.Notes on notes.refId = ID and notes.refType = 'PurchaseOrders';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'PurchaseOrders';
};

extend entity contractmanagement.Invoices with {
    contract    : Association to contractmanagement.Contracts @mandatory;
    project     : Association to contractmanagement.Projects @mandatory;
    timesheets  : Association to many contractmanagement.Timesheets on timesheets.invoice = $self;
    notes       : Association to many contractmanagement.Notes on notes.refId = ID and notes.refType = 'Invoices';
    attachments : Association to many contractmanagement.Attachments on attachments.refId = ID and attachments.refType = 'Invoices';
};
