using { contractmanagement as service } from '../db/schema';
using { AnalyticsService } from './services';

// =============================================================================
// BUSINESS PARTNERS
// =============================================================================

annotate service.BusinessPartners with @(
    UI.HeaderInfo : {
        TypeName       : 'Business Partner',
        TypeNamePlural : 'Business Partners',
        Title          : { Value : name },
        Description    : { Value : bpNumber }
    },
    UI.SelectionFields : [ roleType_code, status_code ],
    UI.LineItem : [
        { Value : bpNumber,      Label : 'BP Number'   },
        { Value : name,          Label : 'Name'         },
        { Value : roleType_code, Label : 'Role'         },
        { Value : email,         Label : 'Email'        },
        { Value : phone,         Label : 'Phone'        },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.CollectionFacet',
            ID     : 'BPDetails',
            Label  : 'Business Partner Details',
            Facets : [
                { $Type : 'UI.ReferenceFacet', Label : 'General Info',  Target : '@UI.FieldGroup#BPGeneral'  },
                { $Type : 'UI.ReferenceFacet', Label : 'Banking',       Target : '@UI.FieldGroup#BPBanking'  }
            ]
        }
    ],
    UI.FieldGroup #BPGeneral : {
        Data : [
            { Value : bpNumber,      Label : 'BP Number'    },
            { Value : name,          Label : 'Name'          },
            { Value : legalName,     Label : 'Legal Name'    },
            { Value : roleType_code, Label : 'Role'          },
            { Value : taxId,         Label : 'Tax ID'        },
            { Value : email,         Label : 'Email'         },
            { Value : phone,         Label : 'Phone'         },
            { Value : website,       Label : 'Website'       },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
        ]
    },
    UI.FieldGroup #BPBanking : {
        Data : [
            { Value : bankName,          Label : 'Bank Name'          },
            { Value : bankAccountNumber, Label : 'Account Number'     },
            { Value : bankRoutingNumber, Label : 'Routing Number'     },
            { Value : swiftCode,         Label : 'SWIFT Code'         }
        ]
    }
);

annotate service.BusinessPartners with {
    ID       @UI.Hidden;
    bpNumber @readonly;
    roleType @Common.Text : roleType.name @Common.TextArrangement : #TextOnly
             @Common.ValueListWithFixedValues : true
             @Common.ValueList : {
                 CollectionPath : 'BusinessPartnerRoles',
                 Parameters     : [
                     { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : roleType_code, ValueListProperty : 'code' },
                     { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                 ]
             };
    status   @Common.Text : status.name @Common.TextArrangement : #TextOnly
             @Common.ValueListWithFixedValues : true
             @Common.ValueList : {
                 CollectionPath : 'BusinessPartnerStatuses',
                 Parameters     : [
                     { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                     { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                 ]
             };
    ID @Common.Text : name @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// CONSULTANTS
// =============================================================================

annotate service.Consultants with @(
    UI.HeaderInfo : {
        TypeName       : 'Consultant',
        TypeNamePlural : 'Consultants',
        Title          : { Value : lastName },
        Description    : { Value : firstName }
    },
    UI.SelectionFields : [ employeeId, status_code, source_code ],
    UI.LineItem : [
        { Value : employeeId,   Label : 'Employee ID'  },
        { Value : firstName,    Label : 'First Name'   },
        { Value : lastName,     Label : 'Last Name'    },
        { Value : email,        Label : 'Email'        },
        { Value : designation,  Label : 'Designation'  },
        { Value : source_code,  Label : 'Source'       },
        { Value : vendor.name,  Label : 'Vendor'       },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon },
        { Value : buyRate,      Label : 'Buy Rate'     },
        { Value : sellRate,     Label : 'Sell Rate'    },
        { Value : currency_code, Label : 'Currency'   }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.CollectionFacet',
            ID     : 'ConsultantDetails',
            Label  : 'Consultant Details',
            Facets : [
                { $Type : 'UI.ReferenceFacet', Label : 'Personal Info',    Target : '@UI.FieldGroup#Personal'    },
                { $Type : 'UI.ReferenceFacet', Label : 'Employment Info',  Target : '@UI.FieldGroup#Employment'  }
            ]
        },
        { $Type : 'UI.ReferenceFacet', Label : 'Project Assignments', Target : 'assignments/@UI.LineItem' },
        { $Type : 'UI.ReferenceFacet', Label : 'Timesheets',          Target : 'timesheets/@UI.LineItem'  }
    ],
    UI.FieldGroup #Personal : {
        Data : [
            { Value : firstName,    Label : 'First Name'     },
            { Value : lastName,     Label : 'Last Name'      },
            { Value : dateOfBirth,  Label : 'Date of Birth'  },
            { Value : email,        Label : 'Email'          },
            { Value : phone,        Label : 'Phone'          },
            { Value : country_code, Label : 'Country'        }
        ]
    },
    UI.FieldGroup #Employment : {
        Data : [
            { Value : employeeId,   Label : 'Employee ID'      },
            { Value : designation,  Label : 'Designation'      },
            { Value : dateOfJoining, Label : 'Date of Joining' },
            { Value : source_code,  Label : 'Source'           },
            { Value : vendor_ID,    Label : 'Vendor'           },
            { Value : billingType,  Label : 'Billing Type'     },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon },
            { Value : buyRate,      Label : 'Buy Rate'         },
            { Value : sellRate,     Label : 'Sell Rate'        },
            { Value : currency_code, Label : 'Currency'        }
        ]
    }
);

annotate service.Consultants with {
    ID         @UI.Hidden;
    employeeId @readonly;
    assignments @Common.InlineCreation: true;
    vendor @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendor_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name'  },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'bpNumber' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'ConsultantStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    billingType @(
        Common.ValueListWithFixedValues: true,
        Common.ValueList : {
            CollectionPath : 'TimesheetTypes',
            Parameters     : [
                { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : billingType, ValueListProperty : 'code' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
            ]
        }
    );
    ID @Common.Text : fullName @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// PROJECTS
// =============================================================================

annotate service.Projects with @(
    UI.HeaderInfo : {
        TypeName       : 'Project',
        TypeNamePlural : 'Projects',
        Title          : { Value : name },
        Description    : { Value : description }
    },
    UI.LineItem : [
        { Value : projectCode,    Label : 'Project Code' },
        { Value : name,           Label : 'Project Name' },
        { Value : customer.name,  Label : 'Customer'     },
        { Value : startDate,      Label : 'Start Date'   },
        { Value : endDate,        Label : 'End Date'     },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'Project Information',    Target : '@UI.FieldGroup#ProjectInfo' },
        { $Type : 'UI.ReferenceFacet', Label : 'Consultant Assignments', Target : 'assignments/@UI.LineItem'  },
        { $Type : 'UI.ReferenceFacet', Label : 'Customer Contracts',     Target : 'customerContracts/@UI.LineItem' },
        { $Type : 'UI.ReferenceFacet', Label : 'Vendor Contracts',       Target : 'vendorContracts/@UI.LineItem'   }
    ],
    UI.FieldGroup #ProjectInfo : {
        Data : [
            { Value : projectCode,   Label : 'Project Code' },
            { Value : name,          Label : 'Name'          },
            { Value : description,   Label : 'Description'   },
            { Value : customer_ID,   Label : 'Customer'      },
            { Value : startDate,     Label : 'Start Date'    },
            { Value : endDate,       Label : 'End Date'      },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
        ]
    }
);

annotate service.Projects with {
    ID          @UI.Hidden;
    projectCode @readonly;
    customer @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customer_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name'  },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'bpNumber' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'ProjectStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    ID @Common.Text : name @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// PROJECT ASSIGNMENTS
// =============================================================================

annotate service.ProjectAssignments with @(
    UI.LineItem : [
        { Value : project_ID,      Label : 'Project'         },
        { Value : consultant_ID,   Label : 'Consultant'      },
        { Value : startDate,       Label : 'Start Date'      },
        { Value : endDate,         Label : 'End Date'        },
        { Value : customSellRate,  Label : 'Sell Rate'       },
        { Value : customBuyRate,   Label : 'Buy Rate'        },
        { Value : currency_code,   Label : 'Currency'        }
    ]
);

annotate service.ProjectAssignments with {
    ID         @UI.Hidden;
    consultant @Common.ValueList : {
        CollectionPath : 'Consultants',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : consultant_ID, ValueListProperty : 'ID'        },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'employeeId' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'fullName'   }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
    project    @Common.Text : project.name @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// TIMESHEETS
// =============================================================================

annotate service.Timesheets with @(
    UI.HeaderInfo : {
        TypeName       : 'Timesheet Entry',
        TypeNamePlural : 'Timesheet Entries',
        Title          : { Value : date },
        Description    : { Value : description }
    },
    UI.LineItem : [
        { Value : date,        Label : 'Date'         },
        { Value : project_ID,  Label : 'Project'      },
        { Value : startTime,   Label : 'Start Time'   },
        { Value : endTime,     Label : 'End Time'     },
        { Value : hoursWorked, Label : 'Hours Worked' },
        { Value : taskDetails, Label : 'Task Details' },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'Timesheet Entry Details', Target : '@UI.FieldGroup#TimesheetDetails' }
    ],
    UI.FieldGroup #TimesheetDetails : {
        Data : [
            { Value : date,        Label : 'Date'         },
            { Value : consultant_ID, Label : 'Consultant' },
            { Value : project_ID,  Label : 'Project'      },
            { Value : startTime,   Label : 'Start Time'   },
            { Value : endTime,     Label : 'End Time'     },
            { Value : hoursWorked, Label : 'Hours Worked' },
            { Value : status_code, Label : 'Status',    ![@Common.FieldControl] : #ReadOnly },
            { Value : taskDetails, Label : 'Task Details' },
            { Value : description, Label : 'Description'  }
        ]
    }
);

annotate service.Timesheets with {
    ID           @UI.Hidden;
    status_code  @Common.FieldControl: #ReadOnly;
    taskDetails  @UI.MultiLineText: true;
    hoursWorked  @DefaultAggregation: #Sum;
    consultant @Common.ValueList : {
        CollectionPath  : 'Consultants',
        SearchSupported : true,
        Label           : 'Consultants',
        Parameters      : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : consultant_ID, ValueListProperty : 'ID'      },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'employeeId' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'fullName'   }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
    project    @Common.Text : project.name @Common.TextArrangement : #TextOnly;
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'TimesheetStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    type @Common.Text : type.name @Common.TextArrangement : #TextOnly
         @Common.ValueListWithFixedValues : true
         @Common.ValueList : {
             CollectionPath : 'TimesheetTypes',
             Parameters     : [
                 { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : type_code, ValueListProperty : 'code' },
                 { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
             ]
         };
};

// =============================================================================
// TIMESHEET HEADERS
// =============================================================================

annotate service.TimesheetHeaders with @(
    UI.HeaderInfo : {
        TypeName       : 'Timesheet Submission',
        TypeNamePlural : 'Timesheet Submissions',
        Title          : { Value : timesheetNumber },
        Description    : { Value : consultant.fullName }
    },
    UI.SelectionFields : [ consultant_ID, billingType, status_code ],
    UI.LineItem : [
        { Value : timesheetNumber, Label : 'Timesheet Number' },
        { Value : consultant_ID,   Label : 'Consultant'       },
        { Value : billingType,     Label : 'Billing Type'     },
        { Value : month,           Label : 'Month'            },
        { Value : week,            Label : 'Week'             },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        {
            $Type  : 'UI.CollectionFacet',
            ID     : 'TimesheetHeaderDetails',
            Label  : 'Timesheet Submission Details',
            Facets : [
                { $Type : 'UI.ReferenceFacet', Label : 'Header Information', Target : '@UI.FieldGroup#HeaderInfo' }
            ]
        },
        { $Type : 'UI.ReferenceFacet', Label : 'Timesheet Entries', Target : 'items/@UI.LineItem' }
    ],
    UI.FieldGroup #HeaderInfo : {
        Data : [
            { Value : timesheetNumber, Label : 'Timesheet Number' },
            { Value : consultant_ID,   Label : 'Consultant'       },
            { Value : billingType,     Label : 'Billing Type'     },
            { Value : month,           Label : 'Month'            },
            { Value : week,            Label : 'Week'             },
            { Value : status_code,     Label : 'Status', ![@Common.FieldControl] : #ReadOnly }
        ]
    }
);

annotate service.TimesheetHeaders with {
    ID             @UI.Hidden;
    timesheetNumber @readonly;
    items @Common.InlineCreation: true;
    consultant @Common.ValueList : {
        CollectionPath  : 'Consultants',
        SearchSupported : true,
        Label           : 'Consultants',
        Parameters      : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : consultant_ID, ValueListProperty : 'ID'      },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'employeeId' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'fullName'   }
        ]
    };
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
    ID         @Common.Text : timesheetNumber @Common.TextArrangement : #TextOnly;
    billingType @(
        Common.ValueListWithFixedValues: true,
        Common.ValueList : {
            CollectionPath : 'TimesheetTypes',
            Parameters     : [
                { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : billingType, ValueListProperty : 'code' },
                { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
            ]
        }
    );
};

annotate service.TimesheetHeaders with @(
    Common.SideEffects #ConsultantChanged : {
        SourceProperties : [ consultant_ID ],
        TargetProperties : [ billingType ]
    }
);

// =============================================================================
// CUSTOMER CONTRACTS
// =============================================================================

annotate service.CustomerContracts with @(
    UI.HeaderInfo : {
        TypeName       : 'Customer Contract',
        TypeNamePlural : 'Customer Contracts',
        Title          : { Value : contractNumber },
        Description    : { Value : description }
    },
    UI.SelectionFields : [ customer_ID, project_ID, status_code ],
    UI.LineItem : [
        { Value : contractNumber,   Label : 'Contract No.'  },
        { Value : customer.name,    Label : 'Customer'      },
        { Value : project.name,     Label : 'Project'       },
        { Value : startDate,        Label : 'Start Date'    },
        { Value : endDate,          Label : 'End Date'      },
        { Value : totalValue,       Label : 'Total Value'   },
        { Value : currency_code,    Label : 'Currency'      },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'Contract Information', Target : '@UI.FieldGroup#CustContractInfo' },
        { $Type : 'UI.ReferenceFacet', Label : 'Contract Items',       Target : 'items/@UI.LineItem'              },
        { $Type : 'UI.ReferenceFacet', Label : 'Customer POs',        Target : 'customerPOs/@UI.LineItem'        }
    ],
    UI.FieldGroup #CustContractInfo : {
        Data : [
            { Value : contractNumber, Label : 'Contract Number' },
            { Value : description,    Label : 'Description'     },
            { Value : customer_ID,    Label : 'Customer'        },
            { Value : project_ID,     Label : 'Project'         },
            { Value : startDate,      Label : 'Start Date'      },
            { Value : endDate,        Label : 'End Date'        },
            { Value : totalValue,     Label : 'Total Value'     },
            { Value : currency_code,  Label : 'Currency'        },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
        ]
    }
);

annotate service.CustomerContracts with {
    ID             @UI.Hidden;
    contractNumber @readonly;
    customer @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customer_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name'  },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'bpNumber' }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'ContractStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    ID @Common.Text : contractNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// CUSTOMER CONTRACT ITEMS
// =============================================================================

annotate service.CustomerContractItems with @(
    UI.LineItem : [
        { Value : itemNumber,   Label : 'Item Number' },
        { Value : description,  Label : 'Description' },
        { Value : billingModel, Label : 'Billing Model' },
        { Value : targetValue,  Label : 'Target Value' },
        { Value : currency_code, Label : 'Currency' }
    ]
);

annotate service.CustomerContractItems with {
    ID @UI.Hidden;
    billingModel @Common.ValueListWithFixedValues : true
                 @Common.ValueList : {
                     CollectionPath : 'TimesheetTypes',
                     Parameters     : [
                         { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : billingModel, ValueListProperty : 'code' },
                         { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                     ]
                 };
};

// =============================================================================
// CUSTOMER POs
// =============================================================================

annotate service.CustomerPOs with @(
    UI.LineItem : [
        { Value : poNumber,    Label : 'PO Number'    },
        { Value : date,        Label : 'PO Date'      },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'PO Items', Target : 'items/@UI.LineItem' }
    ]
);

annotate service.CustomerPOs with {
    ID @UI.Hidden;
    customerContract @Common.ValueList : {
        CollectionPath : 'CustomerContracts',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customerContract_ID, ValueListProperty : 'ID'             },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'contractNumber' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'POStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
};

// =============================================================================
// CUSTOMER PO ITEMS
// =============================================================================

annotate service.CustomerPOItems with @(
    UI.LineItem : [
        { Value : itemNumber,      Label : 'Item Number' },
        { Value : allocatedAmount, Label : 'Allocated Amount' },
        { Value : currency_code,   Label : 'Currency' },
        { Value : contractItem_ID, Label : 'Contract Item' }
    ]
);

annotate service.CustomerPOItems with {
    ID @UI.Hidden;
    contractItem @Common.ValueList : {
        CollectionPath : 'CustomerContractItems',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : contractItem_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'itemNumber' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'description' }
        ]
    };
    contractItem @Common.Text : contractItem.itemNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// VENDOR CONTRACTS
// =============================================================================

annotate service.VendorContracts with @(
    UI.HeaderInfo : {
        TypeName       : 'Vendor Contract',
        TypeNamePlural : 'Vendor Contracts',
        Title          : { Value : contractNumber },
        Description    : { Value : description }
    },
    UI.SelectionFields : [ vendor_ID, project_ID, status_code ],
    UI.LineItem : [
        { Value : contractNumber,  Label : 'Contract No.' },
        { Value : vendor.name,     Label : 'Vendor'       },
        { Value : project.name,    Label : 'Project'      },
        { Value : startDate,       Label : 'Start Date'   },
        { Value : endDate,         Label : 'End Date'     },
        { Value : valueLimit,      Label : 'Value Limit'  },
        { Value : currency_code,   Label : 'Currency'     },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'Contract Information', Target : '@UI.FieldGroup#VendContractInfo' },
        { $Type : 'UI.ReferenceFacet', Label : 'Contract Items',       Target : 'items/@UI.LineItem'              },
        { $Type : 'UI.ReferenceFacet', Label : 'Vendor POs',          Target : 'vendorPOs/@UI.LineItem'          }
    ],
    UI.FieldGroup #VendContractInfo : {
        Data : [
            { Value : contractNumber, Label : 'Contract Number' },
            { Value : description,    Label : 'Description'     },
            { Value : vendor_ID,      Label : 'Vendor'          },
            { Value : project_ID,     Label : 'Project'         },
            { Value : startDate,      Label : 'Start Date'      },
            { Value : endDate,        Label : 'End Date'        },
            { Value : valueLimit,     Label : 'Value Limit'     },
            { Value : currency_code,  Label : 'Currency'        },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
        ]
    }
);

annotate service.VendorContracts with {
    ID             @UI.Hidden;
    contractNumber @readonly;
    vendor @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendor_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name'  },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'bpNumber' }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'ContractStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    ID @Common.Text : contractNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// VENDOR CONTRACT ITEMS
// =============================================================================

annotate service.VendorContractItems with @(
    UI.LineItem : [
        { Value : itemNumber,  Label : 'Item Number' },
        { Value : description, Label : 'Description' },
        { Value : targetValue, Label : 'Target Value' },
        { Value : currency_code, Label : 'Currency' }
    ]
);

// =============================================================================
// VENDOR POs
// =============================================================================

annotate service.VendorPOs with @(
    UI.LineItem : [
        { Value : poNumber,    Label : 'PO Number' },
        { Value : date,        Label : 'PO Date'   },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'PO Items', Target : 'items/@UI.LineItem' }
    ]
);

annotate service.VendorPOs with {
    ID       @UI.Hidden;
    poNumber @readonly;
    vendorContract @Common.ValueList : {
        CollectionPath : 'VendorContracts',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendorContract_ID, ValueListProperty : 'ID'            },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'contractNumber' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'POStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
};

// =============================================================================
// VENDOR PO ITEMS
// =============================================================================

annotate service.VendorPOItems with @(
    UI.LineItem : [
        { Value : itemNumber,         Label : 'Item Number' },
        { Value : orderedAmount,      Label : 'Ordered Amount' },
        { Value : currency_code,      Label : 'Currency' },
        { Value : poType_code,        Label : 'PO Type' },
        { Value : project_ID,         Label : 'Project' },
        { Value : vendorContractItem_ID, Label : 'Contract Item' }
    ]
);

annotate service.VendorPOItems with {
    ID @UI.Hidden;
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    project @Common.Text : project.name @Common.TextArrangement : #TextOnly;

    vendorContractItem @Common.ValueList : {
        CollectionPath : 'VendorContractItems',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendorContractItem_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'itemNumber' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'description' }
        ]
    };
    vendorContractItem @Common.Text : vendorContractItem.itemNumber @Common.TextArrangement : #TextOnly;

    poType @Common.Text : poType.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'POTypes',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : poType_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
};

// =============================================================================
// CUSTOMER INVOICES
// =============================================================================

annotate service.CustomerInvoices with @(
    UI.HeaderInfo : {
        TypeName       : 'Customer Invoice',
        TypeNamePlural : 'Customer Invoices',
        Title          : { Value : invoiceNumber },
        Description    : { Value : status_code }
    },
    UI.SelectionFields : [ customer_ID, project_ID, customerContract_ID, status_code ],
    UI.LineItem : [
        { Value : invoiceNumber,       Label : 'Invoice No.'    },
        { Value : customer.name,       Label : 'Customer'       },
        { Value : project.name,        Label : 'Project'        },
        { Value : customerContract.contractNumber, Label : 'Contract' },
        { Value : billingPeriodStart,  Label : 'Period Start'   },
        { Value : billingPeriodEnd,    Label : 'Period End'     },
        { Value : totalAmount,         Label : 'Total Amount'   },
        { Value : currency_code,       Label : 'Currency'       },
        { Value : dueDate,             Label : 'Due Date'       },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'Invoice Details',       Target : '@UI.FieldGroup#CustInvDetails' },
        { $Type : 'UI.ReferenceFacet', Label : 'Invoice Items',         Target : 'items/@UI.LineItem'            },
        { $Type : 'UI.ReferenceFacet', Label : 'Associated Timesheets', Target : 'timesheets/@UI.LineItem'       }
    ],
    UI.FieldGroup #CustInvDetails : {
        Data : [
            { Value : invoiceNumber,       Label : 'Invoice Number'  },
            { Value : customer_ID,         Label : 'Customer'        },
            { Value : project_ID,          Label : 'Project'         },
            { Value : customerContract_ID, Label : 'Contract'        },
            { Value : customerPO_ID,       Label : 'Customer PO'     },
            { Value : billingPeriodStart,  Label : 'Period Start'    },
            { Value : billingPeriodEnd,    Label : 'Period End'      },
            { Value : totalAmount,         Label : 'Total Amount'    },
            { Value : taxAmount,           Label : 'Tax Amount'      },
            { Value : currency_code,       Label : 'Currency'        },
            { Value : dueDate,             Label : 'Due Date'        },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
        ]
    }
);

annotate service.CustomerInvoices with {
    ID             @UI.Hidden;
    invoiceNumber  @readonly;
    customer @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customer_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    customerContract @Common.ValueList : {
        CollectionPath : 'CustomerContracts',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customerContract_ID, ValueListProperty : 'ID'             },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'contractNumber' }
        ]
    };
    customerPO @Common.ValueList : {
        CollectionPath : 'CustomerPOs',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customerPO_ID, ValueListProperty : 'ID'       },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'poNumber' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'InvoiceStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    ID @Common.Text : invoiceNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// VENDOR INVOICES
// =============================================================================

annotate service.VendorInvoices with @(
    UI.HeaderInfo : {
        TypeName       : 'Vendor Invoice',
        TypeNamePlural : 'Vendor Invoices',
        Title          : { Value : invoiceNumber },
        Description    : { Value : status_code }
    },
    UI.SelectionFields : [ vendor_ID, vendorContract_ID, status_code ],
    UI.LineItem : [
        { Value : invoiceNumber,     Label : 'Invoice No. (Internal)' },
        { Value : vendorInvoiceRef,  Label : 'Vendor Ref'             },
        { Value : vendor.name,       Label : 'Vendor'                 },
        { Value : vendorContract.contractNumber, Label : 'Contract'   },
        { Value : vendorPO.poNumber, Label : 'Vendor PO'              },
        { Value : totalAmount,       Label : 'Total Amount'           },
        { Value : currency_code,     Label : 'Currency'               },
        { Value : dueDate,           Label : 'Due Date'               },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'Invoice Details',       Target : '@UI.FieldGroup#VendInvDetails' },
        { $Type : 'UI.ReferenceFacet', Label : 'Invoice Items',         Target : 'items/@UI.LineItem'            },
        { $Type : 'UI.ReferenceFacet', Label : 'Associated Timesheets', Target : 'timesheets/@UI.LineItem'       }
    ],
    UI.FieldGroup #VendInvDetails : {
        Data : [
            { Value : invoiceNumber,    Label : 'Invoice Number (Internal)' },
            { Value : vendorInvoiceRef, Label : 'Vendor Reference'          },
            { Value : vendor_ID,        Label : 'Vendor'                    },
            { Value : vendorContract_ID, Label : 'Vendor Contract'          },
            { Value : vendorPO_ID,      Label : 'Vendor PO'                 },
            { Value : totalAmount,      Label : 'Total Amount'              },
            { Value : taxAmount,        Label : 'Tax Amount'                },
            { Value : currency_code,    Label : 'Currency'                  },
            { Value : receivedDate,     Label : 'Received Date'             },
            { Value : dueDate,          Label : 'Due Date'                  },
            { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
        ]
    }
);

annotate service.VendorInvoices with {
    ID            @UI.Hidden;
    invoiceNumber @readonly;
    vendor @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendor_ID, ValueListProperty : 'ID'   },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    vendorContract @Common.ValueList : {
        CollectionPath : 'VendorContracts',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendorContract_ID, ValueListProperty : 'ID'            },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'contractNumber' }
        ]
    };
    vendorPO @Common.ValueList : {
        CollectionPath : 'VendorPOs',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendorPO_ID, ValueListProperty : 'ID'      },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'poNumber' }
        ]
    };
    status @Common.Text : status.name @Common.TextArrangement : #TextOnly
           @Common.ValueListWithFixedValues : true
           @Common.ValueList : {
               CollectionPath : 'InvoiceStatuses',
               Parameters     : [
                   { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                   { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
               ]
           };
    ID @Common.Text : invoiceNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// CUSTOMER INVOICE ITEMS
// =============================================================================

annotate service.CustomerInvoiceItems with @(
    UI.LineItem : [
        { Value : itemNumber,           Label : 'Item Number' },
        { Value : description,          Label : 'Description' },
        { Value : quantity,             Label : 'Quantity (Hours)' },
        { Value : rate,                 Label : 'Rate' },
        { Value : amount,               Label : 'Amount' },
        { Value : project_ID,           Label : 'Project' },
        { Value : customerContractItem_ID, Label : 'Contract Item' },
        { Value : customerPOItem_ID,    Label : 'PO Item' }
    ]
);

annotate service.CustomerInvoiceItems with {
    ID @UI.Hidden;
    project @Common.ValueList : {
        CollectionPath : 'Projects',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : project_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
    project @Common.Text : project.name @Common.TextArrangement : #TextOnly;

    customerContractItem @Common.ValueList : {
        CollectionPath : 'CustomerContractItems',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customerContractItem_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'itemNumber' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'description' }
        ]
    };
    customerContractItem @Common.Text : customerContractItem.itemNumber @Common.TextArrangement : #TextOnly;

    customerPOItem @Common.ValueList : {
        CollectionPath : 'CustomerPOItems',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : customerPOItem_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'itemNumber' }
        ]
    };
    customerPOItem @Common.Text : customerPOItem.itemNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// VENDOR INVOICE ITEMS
// =============================================================================

annotate service.VendorInvoiceItems with @(
    UI.LineItem : [
        { Value : itemNumber,      Label : 'Item Number' },
        { Value : description,     Label : 'Description' },
        { Value : amount,          Label : 'Amount' },
        { Value : vendorPOItem_ID, Label : 'Vendor PO Item' }
    ]
);

annotate service.VendorInvoiceItems with {
    ID @UI.Hidden;
    vendorPOItem @Common.ValueList : {
        CollectionPath : 'VendorPOItems',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : vendorPOItem_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'itemNumber' }
        ]
    };
    vendorPOItem @Common.Text : vendorPOItem.itemNumber @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// USERS
// =============================================================================

annotate service.Users with @(
    UI.HeaderInfo : {
        TypeName       : 'User',
        TypeNamePlural : 'Users',
        Title          : { Value : username },
        Description    : { Value : email }
    },
    UI.SelectionFields : [ username, userType_code, email ],
    UI.LineItem : [
        { Value : username,          Label : 'Username'       },
        { Value : email,             Label : 'Email'          },
        { Value : userType_code,     Label : 'User Role'      },
        { Value : consultant.fullName, Label : 'Consultant'   },
        { Value : businessPartner.name, Label : 'Business Partner' }
    ],
    UI.Facets : [
        { $Type : 'UI.ReferenceFacet', Label : 'User Details', Target : '@UI.FieldGroup#UserDetails' }
    ],
    UI.FieldGroup #UserDetails : {
        Data : [
            { Value : username,           Label : 'Username'         },
            { Value : email,              Label : 'Email'            },
            { Value : userType_code,      Label : 'User Role'        },
            { Value : consultant_ID,      Label : 'Consultant'       },
            { Value : businessPartner_ID, Label : 'Business Partner' }
        ]
    }
);

annotate service.Users with {
    ID @UI.Hidden;
    userType @Common.Text : userType.name @Common.TextArrangement : #TextOnly
             @Common.ValueListWithFixedValues : true
             @Common.ValueList : {
                 CollectionPath : 'UserTypes',
                 Parameters     : [
                     { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : userType_code, ValueListProperty : 'code' },
                     { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                 ]
             };
    consultant @Common.ValueList : {
        CollectionPath : 'Consultants',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : consultant_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'fullName' }
        ]
    };
    businessPartner @Common.ValueList : {
        CollectionPath : 'BusinessPartners',
        Parameters     : [
            { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : businessPartner_ID, ValueListProperty : 'ID' },
            { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
        ]
    };
};

// =============================================================================
// DASHBOARD OVERVIEW
// =============================================================================

annotate AnalyticsService.DashboardOverview with @(
    UI.HeaderInfo : {
        TypeName       : 'Business Overview',
        TypeNamePlural : 'Business Overview',
        Title          : { Value : 'Executive Overview & Analytics' }
    },
    UI.LineItem : [
        { Value : totalProjects,         Label : 'Total Projects' },
        { Value : activeProjects,        Label : 'Active Projects' },
        { Value : totalConsultants,      Label : 'Total Consultants' },
        { Value : totalCustomerValue,    Label : 'Customer Contracts Total Value ($)' },
        { Value : totalVendorLimit,      Label : 'Vendor Contracts Total Limit ($)' },
        { Value : totalCustomerInvoices, Label : 'AR Invoices Billed ($)' },
        { Value : totalVendorInvoices,   Label : 'AP Liabilities ($)' },
        { Value : totalTimesheetHours,   Label : 'Logged Hours' }
    ]
);

// =============================================================================
// AUDIT LOGS (CHANGE TRACKING)
// =============================================================================

annotate AnalyticsService.AuditLogs with @(
    UI.SelectionFields : [ entity, attribute, modification, createdBy ],
    UI.LineItem : [
        { Value : entity,           Label : 'Entity'     },
        { Value : objectID,         Label : 'Object ID'  },
        { Value : attribute,        Label : 'Field'      },
        { Value : valueChangedFrom, Label : 'From'       },
        { Value : valueChangedTo,   Label : 'To'         },
        { Value : modification,     Label : 'Action'     },
        { Value : createdBy,        Label : 'Changed By' },
        { Value : createdAt,        Label : 'Timestamp'  }
    ]
);

// =============================================================================
// UNMANAGED CODE-LIST VALUE HELPS (directly on *_code properties for OData V2 SmartField)
// =============================================================================

annotate service.BusinessPartners with {
    roleType_code @Common.Text : roleType.name @Common.TextArrangement : #TextOnly
                  @Common.ValueListWithFixedValues : true
                  @Common.ValueList : {
                      CollectionPath : 'BusinessPartnerRoles',
                      Parameters : [
                          { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : roleType_code, ValueListProperty : 'code' },
                          { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                      ]
                  };
    status_code   @Common.Text : status.name @Common.TextArrangement : #TextOnly
                  @Common.ValueListWithFixedValues : true
                  @Common.ValueList : {
                      CollectionPath : 'BusinessPartnerStatuses',
                      Parameters : [
                          { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                          { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                      ]
                  };
};

annotate service.Consultants with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'ConsultantStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.Projects with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'ProjectStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.CustomerContracts with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'ContractStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.VendorContracts with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'ContractStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.CustomerPOs with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'POStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.VendorPOs with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'POStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.VendorPOItems with {
    poType_code @Common.Text : poType.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'POTypes',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : poType_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.TimesheetHeaders with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'TimesheetStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.Timesheets with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'TimesheetStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
    type_code   @Common.Text : type.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'TimesheetTypes',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : type_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.CustomerInvoices with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'InvoiceStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.VendorInvoices with {
    status_code @Common.Text : status.name @Common.TextArrangement : #TextOnly
                @Common.ValueListWithFixedValues : true
                @Common.ValueList : {
                    CollectionPath : 'InvoiceStatuses',
                    Parameters : [
                        { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : status_code, ValueListProperty : 'code' },
                        { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                    ]
                };
};

annotate service.Users with {
    userType_code @Common.Text : userType.name @Common.TextArrangement : #TextOnly
                  @Common.ValueListWithFixedValues : true
                  @Common.ValueList : {
                      CollectionPath : 'UserTypes',
                      Parameters : [
                          { $Type : 'Common.ValueListParameterInOut',     LocalDataProperty : userType_code, ValueListProperty : 'code' },
                          { $Type : 'Common.ValueListParameterDisplayOnly', ValueListProperty : 'name' }
                      ]
                  };
};

// =============================================================================
// UUID FOREIGN KEY TEXT & TEXT-ARRANGEMENT (#TextOnly — never show raw UUIDs)
// =============================================================================

annotate service.BusinessPartners with {
    ID @Common.Text : name @Common.TextArrangement : #TextOnly;
};

annotate service.Consultants with {
    ID     @Common.Text : fullName @Common.TextArrangement : #TextOnly;
    vendor @Common.Text : vendor.name @Common.TextArrangement : #TextOnly;
};

annotate service.Projects with {
    ID       @Common.Text : name @Common.TextArrangement : #TextOnly;
    customer @Common.Text : customer.name @Common.TextArrangement : #TextOnly;
};

annotate service.ProjectAssignments with {
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
    project    @Common.Text : project.name @Common.TextArrangement : #TextOnly;
};

annotate service.CustomerContracts with {
    ID       @Common.Text : contractNumber @Common.TextArrangement : #TextOnly;
    customer @Common.Text : customer.name @Common.TextArrangement : #TextOnly;
    project  @Common.Text : project.name @Common.TextArrangement : #TextOnly;
};

annotate service.CustomerContractItems with {
    ID @Common.Text : itemNumber @Common.TextArrangement : #TextOnly;
};

annotate service.CustomerPOs with {
    ID               @Common.Text : poNumber @Common.TextArrangement : #TextOnly;
    customerContract @Common.Text : customerContract.contractNumber @Common.TextArrangement : #TextOnly;
};

annotate service.CustomerPOItems with {
    ID           @Common.Text : itemNumber @Common.TextArrangement : #TextOnly;
    contractItem @Common.Text : contractItem.itemNumber @Common.TextArrangement : #TextOnly;
};

annotate service.VendorContracts with {
    ID      @Common.Text : contractNumber @Common.TextArrangement : #TextOnly;
    vendor  @Common.Text : vendor.name @Common.TextArrangement : #TextOnly;
    project @Common.Text : project.name @Common.TextArrangement : #TextOnly;
};

annotate service.VendorContractItems with {
    ID @Common.Text : itemNumber @Common.TextArrangement : #TextOnly;
};

annotate service.VendorPOs with {
    ID             @Common.Text : poNumber @Common.TextArrangement : #TextOnly;
    vendorContract @Common.Text : vendorContract.contractNumber @Common.TextArrangement : #TextOnly;
};

annotate service.VendorPOItems with {
    ID                 @Common.Text : itemNumber @Common.TextArrangement : #TextOnly;
    project            @Common.Text : project.name @Common.TextArrangement : #TextOnly;
    vendorContractItem @Common.Text : vendorContractItem.itemNumber @Common.TextArrangement : #TextOnly;
};

annotate service.TimesheetHeaders with {
    ID         @Common.Text : timesheetNumber @Common.TextArrangement : #TextOnly;
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
};

annotate service.Timesheets with {
    consultant @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
    project    @Common.Text : project.name @Common.TextArrangement : #TextOnly;
};

annotate service.CustomerInvoices with {
    ID               @Common.Text : invoiceNumber @Common.TextArrangement : #TextOnly;
    customer         @Common.Text : customer.name @Common.TextArrangement : #TextOnly;
    project          @Common.Text : project.name @Common.TextArrangement : #TextOnly;
    customerContract @Common.Text : customerContract.contractNumber @Common.TextArrangement : #TextOnly;
    customerPO       @Common.Text : customerPO.poNumber @Common.TextArrangement : #TextOnly;
};

annotate service.CustomerInvoiceItems with {
    project              @Common.Text : project.name @Common.TextArrangement : #TextOnly;
    customerContractItem @Common.Text : customerContractItem.itemNumber @Common.TextArrangement : #TextOnly;
    customerPOItem       @Common.Text : customerPOItem.itemNumber @Common.TextArrangement : #TextOnly;
};

annotate service.VendorInvoices with {
    ID             @Common.Text : invoiceNumber @Common.TextArrangement : #TextOnly;
    vendor         @Common.Text : vendor.name @Common.TextArrangement : #TextOnly;
    vendorContract @Common.Text : vendorContract.contractNumber @Common.TextArrangement : #TextOnly;
    vendorPO       @Common.Text : vendorPO.poNumber @Common.TextArrangement : #TextOnly;
};

annotate service.VendorInvoiceItems with {
    vendorPOItem @Common.Text : vendorPOItem.itemNumber @Common.TextArrangement : #TextOnly;
};

annotate service.Users with {
    consultant      @Common.Text : consultant.fullName @Common.TextArrangement : #TextOnly;
    businessPartner @Common.Text : businessPartner.name @Common.TextArrangement : #TextOnly;
};

// =============================================================================
// VALUE-HELP PROJECTION ANNOTATIONS (only fields present in @readonly projections)
// =============================================================================

using { AuthService, MasterDataService, ContractingService, BillingService } from './services';

annotate AuthService.Consultants with @(
    UI.SelectionFields : [ employeeId, fullName, status_code ],
    UI.LineItem : [
        { Value : employeeId,  Label : 'Employee ID' },
        { Value : fullName,    Label : 'Full Name'   },
        { Value : email,       Label : 'Email'       },
        { Value : designation, Label : 'Designation' },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate BillingService.Consultants with @(
    UI.SelectionFields : [ employeeId, fullName, status_code ],
    UI.LineItem : [
        { Value : employeeId,  Label : 'Employee ID' },
        { Value : fullName,    Label : 'Full Name'   },
        { Value : email,       Label : 'Email'       },
        { Value : designation, Label : 'Designation' },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate AuthService.BusinessPartners with @(
    UI.SelectionFields : [ bpNumber, name, roleType_code, status_code ],
    UI.LineItem : [
        { Value : bpNumber,      Label : 'BP Number'  },
        { Value : name,          Label : 'Name'       },
        { Value : legalName,     Label : 'Legal Name' },
        { Value : roleType_code, Label : 'Role'       },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate ContractingService.BusinessPartners with @(
    UI.SelectionFields : [ bpNumber, name, roleType_code, status_code ],
    UI.LineItem : [
        { Value : bpNumber,      Label : 'BP Number'  },
        { Value : name,          Label : 'Name'       },
        { Value : legalName,     Label : 'Legal Name' },
        { Value : roleType_code, Label : 'Role'       },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate BillingService.BusinessPartners with @(
    UI.SelectionFields : [ bpNumber, name, roleType_code, status_code ],
    UI.LineItem : [
        { Value : bpNumber,      Label : 'BP Number'  },
        { Value : name,          Label : 'Name'       },
        { Value : legalName,     Label : 'Legal Name' },
        { Value : roleType_code, Label : 'Role'       },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate ContractingService.Projects with @(
    UI.SelectionFields : [ projectCode, name, status_code ],
    UI.LineItem : [
        { Value : projectCode, Label : 'Project Code' },
        { Value : name,        Label : 'Project Name' },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate BillingService.Projects with @(
    UI.SelectionFields : [ projectCode, name, status_code ],
    UI.LineItem : [
        { Value : projectCode, Label : 'Project Code' },
        { Value : name,        Label : 'Project Name' },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate MasterDataService.CustomerContracts with @(
    UI.SelectionFields : [ contractNumber, description, status_code ],
    UI.LineItem : [
        { Value : contractNumber, Label : 'Contract Number' },
        { Value : description,    Label : 'Description'     },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate BillingService.CustomerContracts with @(
    UI.SelectionFields : [ contractNumber, description, status_code ],
    UI.LineItem : [
        { Value : contractNumber, Label : 'Contract Number' },
        { Value : description,    Label : 'Description'     },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate MasterDataService.VendorContracts with @(
    UI.SelectionFields : [ contractNumber, description, status_code ],
    UI.LineItem : [
        { Value : contractNumber, Label : 'Contract Number' },
        { Value : description,    Label : 'Description'     },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);

annotate BillingService.VendorContracts with @(
    UI.SelectionFields : [ contractNumber, description, status_code ],
    UI.LineItem : [
        { Value : contractNumber, Label : 'Contract Number' },
        { Value : description,    Label : 'Description'     },
        { Value : status_code, Label : 'Status', Criticality : statusCriticality, CriticalityRepresentation : #WithIcon }
    ]
);
