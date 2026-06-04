using { ContractService as service } from './contract-service';

// --- Consultants Annotations ---
annotate service.Consultants with @(
    UI.HeaderInfo : {
        TypeName       : 'Consultant',
        TypeNamePlural : 'Consultants',
        Title          : { Value : lastName },
        Description    : { Value : firstName }
    },
    UI.SelectionFields : [ employeeId, status_code ],
    UI.LineItem : [
        { Value : employeeId, Label : 'Employee ID' },
        { Value : firstName, Label : 'First Name' },
        { Value : lastName, Label : 'Last Name' },
        { Value : email, Label : 'Email' },
        { Value : designation, Label : 'Designation' },
        { Value : status_code, Label : 'Status' },
        { Value : buyRate, Label : 'Buy Rate' },
        { Value : sellRate, Label : 'Sell Rate' },
        { Value : currency_code, Label : 'Currency' }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.CollectionFacet',
            ID     : 'ConsultantDetails',
            Label  : 'Consultant Details',
            Facets : [
                {
                    $Type  : 'UI.ReferenceFacet',
                    Label  : 'Personal Info',
                    Target : '@UI.FieldGroup#Personal'
                },
                {
                    $Type  : 'UI.ReferenceFacet',
                    Label  : 'Employment Info',
                    Target : '@UI.FieldGroup#Employment'
                }
            ]
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Project Assignments',
            Target : 'assignments/@UI.LineItem'
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Timesheets',
            Target : 'timesheets/@UI.LineItem'
        }
    ],
    UI.FieldGroup #Personal : {
        Data : [
            { Value : firstName, Label : 'First Name' },
            { Value : lastName, Label : 'Last Name' },
            { Value : dateOfBirth, Label : 'Date of Birth' },
            { Value : email, Label : 'Email' },
            { Value : phone, Label : 'Phone' },
            { Value : country_code, Label : 'Country' }
        ]
    },
    UI.FieldGroup #Employment : {
        Data : [
            { Value : employeeId, Label : 'Employee ID' },
            { Value : designation, Label : 'Designation' },
            { Value : dateOfJoining, Label : 'Date of Joining' },
            { Value : status_code, Label : 'Status' },
            { Value : buyRate, Label : 'Buy Rate' },
            { Value : sellRate, Label : 'Sell Rate' },
            { Value : currency_code, Label : 'Currency' }
        ]
    }
);

// --- Projects Annotations ---
annotate service.Projects with @(
    UI.HeaderInfo : {
        TypeName       : 'Project',
        TypeNamePlural : 'Projects',
        Title          : { Value : name },
        Description    : { Value : description }
    },
    UI.LineItem : [
        { Value : name, Label : 'Project Name' },
        { Value : startDate, Label : 'Start Date' },
        { Value : endDate, Label : 'End Date' },
        { Value : status_code, Label : 'Status' }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Project Information',
            Target : '@UI.FieldGroup#ProjectInfo'
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Consultant Assignments',
            Target : 'assignments/@UI.LineItem'
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Contracts',
            Target : 'contracts/@UI.LineItem'
        }
    ],
    UI.FieldGroup #ProjectInfo : {
        Data : [
            { Value : name, Label : 'Name' },
            { Value : description, Label : 'Description' },
            { Value : startDate, Label : 'Start Date' },
            { Value : endDate, Label : 'End Date' },
            { Value : status_code, Label : 'Status' }
        ]
    }
);

// --- Project Assignments Annotations ---
annotate service.ProjectAssignments with @(
    UI.LineItem : [
        { Value : consultant_ID, Label : 'Consultant ID' },
        { Value : consultant.firstName, Label : 'First Name' },
        { Value : consultant.lastName, Label : 'Last Name' },
        { Value : startDate, Label : 'Start Date' },
        { Value : endDate, Label : 'End Date' },
        { Value : projectRate, Label : 'Project Rate' },
        { Value : currency_code, Label : 'Currency' }
    ]
);

// --- Timesheets Annotations ---
annotate service.Timesheets with @(
    UI.HeaderInfo : {
        TypeName       : 'Timesheet Entry',
        TypeNamePlural : 'Timesheet Entries',
        Title          : { Value : date },
        Description    : { Value : description }
    },
    UI.LineItem : [
        { Value : date, Label : 'Date' },
        { Value : consultant.lastName, Label : 'Consultant' },
        { Value : project.name, Label : 'Project' },
        { Value : hoursWorked, Label : 'Hours Worked' },
        { Value : status_code, Label : 'Status' },
        { Value : description, Label : 'Description' }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Timesheet Entry Details',
            Target : '@UI.FieldGroup#TimesheetDetails'
        }
    ],
    UI.FieldGroup #TimesheetDetails : {
        Data : [
            { Value : date, Label : 'Date' },
            { Value : consultant_ID, Label : 'Consultant' },
            { Value : project_ID, Label : 'Project' },
            { Value : hoursWorked, Label : 'Hours Worked' },
            { Value : status_code, Label : 'Status' },
            { Value : description, Label : 'Description' }
        ]
    }
);

// --- Contracts Annotations ---
annotate service.Contracts with @(
    UI.HeaderInfo : {
        TypeName       : 'Contract',
        TypeNamePlural : 'Contracts',
        Title          : { Value : contractNumber },
        Description    : { Value : description }
    },
    UI.LineItem : [
        { Value : contractNumber, Label : 'Contract Number' },
        { Value : project.name, Label : 'Project' },
        { Value : startDate, Label : 'Start Date' },
        { Value : endDate, Label : 'End Date' },
        { Value : value, Label : 'Total Value' },
        { Value : currency_code, Label : 'Currency' }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Contract Information',
            Target : '@UI.FieldGroup#ContractInfo'
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Purchase Orders',
            Target : 'purchaseOrders/@UI.LineItem'
        }
    ],
    UI.FieldGroup #ContractInfo : {
        Data : [
            { Value : contractNumber, Label : 'Contract Number' },
            { Value : description, Label : 'Description' },
            { Value : project_ID, Label : 'Project' },
            { Value : startDate, Label : 'Start Date' },
            { Value : endDate, Label : 'End Date' },
            { Value : value, Label : 'Contract Value' },
            { Value : currency_code, Label : 'Currency' }
        ]
    }
);

// --- Purchase Orders Annotations ---
annotate service.PurchaseOrders with @(
    UI.LineItem : [
        { Value : poNumber, Label : 'PO Number' },
        { Value : amount, Label : 'Amount' },
        { Value : currency_code, Label : 'Currency' },
        { Value : date, Label : 'PO Date' },
        { Value : poType_code, Label : 'PO Type' }
    ]
);

// --- Invoices Annotations ---
annotate service.Invoices with @(
    UI.HeaderInfo : {
        TypeName       : 'Invoice',
        TypeNamePlural : 'Invoices',
        Title          : { Value : invoiceNumber },
        Description    : { Value : status_code }
    },
    UI.SelectionFields : [ contract_ID, project_ID, status_code ],
    UI.LineItem : [
        { Value : invoiceNumber, Label : 'Invoice Number' },
        { Value : invoiceDate, Label : 'Invoice Date' },
        { Value : contract.contractNumber, Label : 'Contract Number' },
        { Value : project.name, Label : 'Project' },
        { Value : amount, Label : 'Amount' },
        { Value : currency_code, Label : 'Currency' },
        { Value : status_code, Label : 'Status' }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Invoice Details',
            Target : '@UI.FieldGroup#InvoiceDetails'
        },
        {
            $Type  : 'UI.ReferenceFacet',
            Label  : 'Associated Timesheets',
            Target : 'timesheets/@UI.LineItem'
        }
    ],
    UI.FieldGroup #InvoiceDetails : {
        Data : [
            { Value : invoiceNumber, Label : 'Invoice Number' },
            { Value : invoiceDate, Label : 'Invoice Date' },
            { Value : contract_ID, Label : 'Contract' },
            { Value : project_ID, Label : 'Project' },
            { Value : amount, Label : 'Total Amount' },
            { Value : currency_code, Label : 'Currency' },
            { Value : status_code, Label : 'Invoice Status' }
        ]
    }
);

// ==========================================
// VALUE HELPS (Common.ValueList Annotations)
// ==========================================

annotate service.ProjectAssignments with {
    consultant @Common.ValueList : {
        CollectionPath : 'Consultants',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : consultant_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'firstName' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'lastName' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'employeeId' }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : project_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.Timesheets with {
    consultant @Common.ValueList : {
        CollectionPath : 'Consultants',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : consultant_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'firstName' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'lastName' }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : project_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.Contracts with {
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : project_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.PurchaseOrders with {
    contract @Common.ValueList : {
        CollectionPath : 'Contracts',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : contract_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'contractNumber' }
        ]
    };
};

annotate service.Invoices with {
    contract @Common.ValueList : {
        CollectionPath : 'Contracts',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : contract_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'contractNumber' }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : project_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

// ==========================================
// TEXT ARRANGEMENTS (Hide UUIDs in Fiori UI)
// ==========================================

annotate service.Consultants with {
    ID @Common.Text : fullName @Common.TextArrangement : #TextFirst;
};

annotate service.Projects with {
    ID @Common.Text : name @Common.TextArrangement : #TextFirst;
};

annotate service.Contracts with {
    ID @Common.Text : contractNumber @Common.TextArrangement : #TextFirst;
};

annotate service.Invoices with {
    ID @Common.Text : invoiceNumber @Common.TextArrangement : #TextFirst;
};

annotate service.ProjectAssignments with {
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextFirst;
    project    @Common.Text : project.name @Common.TextArrangement : #TextFirst;
};

annotate service.Timesheets with {
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextFirst;
    project    @Common.Text : project.name @Common.TextArrangement : #TextFirst;
};

annotate service.PurchaseOrders with {
    contract @Common.Text : contract.contractNumber @Common.TextArrangement : #TextFirst;
};

// ==================================================
// STATUS TEXTS & DROPDOWNS (ValueListFixedValues)
// ==================================================

annotate service.Consultants with {
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.Consultants with {
    status @Common.ValueList : {
        CollectionPath : 'ConsultantStatuses',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : status_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.Projects with {
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.Projects with {
    status @Common.ValueList : {
        CollectionPath : 'ProjectStatuses',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : status_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.Timesheets with {
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.Timesheets with {
    status @Common.ValueList : {
        CollectionPath : 'TimesheetStatuses',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : status_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.Invoices with {
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.Invoices with {
    status @Common.ValueList : {
        CollectionPath : 'InvoiceStatuses',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : status_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.PurchaseOrders with {
    poType @Common.Text : poType.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.PurchaseOrders with {
    poType @Common.ValueList : {
        CollectionPath : 'POTypes',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : poType_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

// ==================================================
// HIDE TECHNICAL UUID KEYS
// ==================================================

annotate service.Consultants with {
    ID @UI.Hidden;
};

annotate service.Projects with {
    ID @UI.Hidden;
};

annotate service.ProjectAssignments with {
    ID @UI.Hidden;
};

annotate service.Timesheets with {
    ID @UI.Hidden;
};

annotate service.Contracts with {
    ID @UI.Hidden;
};

annotate service.PurchaseOrders with {
    ID @UI.Hidden;
};

annotate service.Invoices with {
    ID @UI.Hidden;
};

// ==================================================
// TIMESHEET TYPE VALUELISTS & DROPDOWNS
// ==================================================

annotate service.Timesheets with {
    type @Common.Text : type.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.Timesheets with {
    type @Common.ValueList : {
        CollectionPath : 'TimesheetTypes',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : type_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.Contracts with {
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.Contracts with {
    status @Common.ValueList : {
        CollectionPath : 'ContractStatuses',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : status_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

annotate service.PurchaseOrders with {
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly @Common.ValueListWithFixedValues : true;
};
annotate service.PurchaseOrders with {
    status @Common.ValueList : {
        CollectionPath : 'POStatuses',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut', LocalDataProperty : status_code, ValueListProperty : 'code' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};



