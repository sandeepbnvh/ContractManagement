using {
    MasterDataService,
    ContractingService,
    BillingService,
    AnalyticsService
} from './services';

// =============================================================================
// ANALYTICAL & AGGREGATION CDS ANNOTATIONS
// Enables OData $apply (groupby / aggregate), SmartChart, AnalyticalTable,
// and Fiori KPI/DataPoint bindings across Analytics, Contracting, Billing,
// and Master Data services.
// =============================================================================

// ─── 1. AnalyticsService.DashboardOverview ───────────────────────────────────
annotate AnalyticsService.DashboardOverview with @(
    UI.DataPoint #TotalCustomerValue : {
        Title       : 'Customer Contracts Value',
        Value       : totalCustomerValue,
        ValueFormat : { ScaleFactor : 1, NumberOfFractionalDigits : 2 }
    },
    UI.DataPoint #TotalVendorLimit : {
        Title       : 'Vendor Contracts Limit',
        Value       : totalVendorLimit,
        ValueFormat : { ScaleFactor : 1, NumberOfFractionalDigits : 2 }
    },
    UI.DataPoint #TotalCustomerInvoices : {
        Title       : 'AR Invoices Billed',
        Value       : totalCustomerInvoices,
        ValueFormat : { ScaleFactor : 1, NumberOfFractionalDigits : 2 }
    },
    UI.DataPoint #TotalVendorInvoices : {
        Title       : 'AP Liabilities',
        Value       : totalVendorInvoices,
        ValueFormat : { ScaleFactor : 1, NumberOfFractionalDigits : 2 }
    },
    UI.DataPoint #TotalTimesheetHours : {
        Title       : 'Logged Hours',
        Value       : totalTimesheetHours,
        ValueFormat : { ScaleFactor : 1, NumberOfFractionalDigits : 2 }
    },
    UI.Chart #CashFlowComparison : {
        Title               : 'Financial Cash Flow (AR vs AP)',
        ChartType           : #Column,
        Measures            : [ totalCustomerInvoices, totalVendorInvoices ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : totalCustomerInvoices, Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : totalVendorInvoices,   Role : #Axis1 }
        ]
    },
    UI.Chart #ContractLifecycle : {
        Title               : 'Contract Lifecycle Distribution',
        ChartType           : #Donut,
        Measures            : [ activeContractsCount, draftContractsCount, completedContractsCount ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : activeContractsCount,    Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : draftContractsCount,     Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : completedContractsCount, Role : #Axis1 }
        ]
    }
);

annotate AnalyticsService.DashboardOverview with {
    totalProjects           @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    activeProjects          @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    totalConsultants        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    totalCustomerValue      @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    totalVendorLimit        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    totalCustomerInvoices   @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    totalVendorInvoices     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    totalTimesheetHours     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    activeContractsCount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    draftContractsCount     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    completedContractsCount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

// ─── 2. ContractingService: CustomerContractsAnalytics & Items ───────────────
annotate ContractingService.CustomerContractsAnalytics with @(
    Analytics.query            : true,
    Aggregation.ApplySupported : {
        PropertyRestrictions   : true,
        Transformations        : [ 'aggregate', 'topcount', 'bottomcount', 'identity', 'concat', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, currency_code, customer_ID, project_ID, startDate, endDate ],
        AggregatableProperties : [
            { Property : totalValue }
        ]
    },
    UI.Chart : {
        Title               : 'Customer Contract Value by Status',
        ChartType           : #Column,
        Dimensions          : [ status_code ],
        DimensionAttributes : [
            { $Type : 'UI.ChartDimensionAttributeType', Dimension : status_code, Role : #Category }
        ],
        Measures            : [ totalValue ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : totalValue, Role : #Axis1 }
        ]
    }
);

annotate ContractingService.CustomerContractsAnalytics with {
    status_code @Analytics.Dimension: true;
    startDate   @Analytics.Dimension: true;
    endDate     @Analytics.Dimension: true;
    totalValue  @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

annotate ContractingService.CustomerContractItems with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ billingModel, currency_code, contract_ID ],
        AggregatableProperties : [
            { Property : targetValue }
        ]
    }
);

annotate ContractingService.CustomerContractItems with {
    billingModel @Analytics.Dimension: true;
    targetValue  @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

annotate ContractingService.CustomerPOItems with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ currency_code, contractItem_ID, po_ID ],
        AggregatableProperties : [
            { Property : allocatedAmount }
        ]
    }
);

annotate ContractingService.CustomerPOItems with {
    allocatedAmount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

// ─── 3. ContractingService: VendorContractsAnalytics & Items ─────────────────
annotate ContractingService.VendorContractsAnalytics with @(
    Analytics.query            : true,
    Aggregation.ApplySupported : {
        PropertyRestrictions   : true,
        Transformations        : [ 'aggregate', 'topcount', 'bottomcount', 'identity', 'concat', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, currency_code, vendor_ID, project_ID, startDate, endDate ],
        AggregatableProperties : [
            { Property : valueLimit }
        ]
    },
    UI.Chart : {
        Title               : 'Vendor Contract Limit by Status',
        ChartType           : #Column,
        Dimensions          : [ status_code ],
        DimensionAttributes : [
            { $Type : 'UI.ChartDimensionAttributeType', Dimension : status_code, Role : #Category }
        ],
        Measures            : [ valueLimit ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : valueLimit, Role : #Axis1 }
        ]
    }
);

annotate ContractingService.VendorContractsAnalytics with {
    status_code @Analytics.Dimension: true;
    startDate   @Analytics.Dimension: true;
    endDate     @Analytics.Dimension: true;
    valueLimit  @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

annotate ContractingService.VendorContractItems with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ currency_code, contract_ID ],
        AggregatableProperties : [
            { Property : targetValue }
        ]
    }
);

annotate ContractingService.VendorContractItems with {
    targetValue @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

annotate ContractingService.VendorPOItems with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ poType_code, currency_code, project_ID, vendorContractItem_ID, po_ID ],
        AggregatableProperties : [
            { Property : orderedAmount }
        ]
    }
);

annotate ContractingService.VendorPOItems with {
    poType_code   @Analytics.Dimension: true;
    orderedAmount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

// ─── 4. BillingService: CustomerInvoices & Items (AR & GST) ──────────────────
annotate BillingService.CustomerInvoices with @(
    Analytics.query            : true,
    Aggregation.ApplySupported : {
        PropertyRestrictions   : true,
        Transformations        : [ 'aggregate', 'topcount', 'bottomcount', 'identity', 'concat', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, documentType, supplyType, fiscalYear, currency_code, customer_ID, project_ID, dueDate ],
        AggregatableProperties : [
            { Property : totalAmount },
            { Property : subtotalAmount },
            { Property : taxableAmount },
            { Property : taxAmount },
            { Property : cgstAmount },
            { Property : sgstAmount },
            { Property : igstAmount },
            { Property : utgstAmount },
            { Property : cessAmount },
            { Property : paidAmount },
            { Property : outstandingAmount }
        ]
    },
    UI.Chart : {
        Title               : 'Customer Invoices (AR) by Status',
        ChartType           : #Column,
        Dimensions          : [ status_code ],
        DimensionAttributes : [
            { $Type : 'UI.ChartDimensionAttributeType', Dimension : status_code, Role : #Category }
        ],
        Measures            : [ totalAmount, paidAmount, outstandingAmount ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : totalAmount,       Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : paidAmount,        Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : outstandingAmount, Role : #Axis1 }
        ]
    }
);

annotate BillingService.CustomerInvoices with {
    status_code       @Analytics.Dimension: true;
    documentType      @Analytics.Dimension: true;
    supplyType        @Analytics.Dimension: true;
    fiscalYear        @Analytics.Dimension: true;
    dueDate           @Analytics.Dimension: true;
    totalAmount       @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    subtotalAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    taxableAmount     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    taxAmount         @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    cgstAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    sgstAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    igstAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    utgstAmount       @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    cessAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    paidAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    outstandingAmount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

annotate BillingService.CustomerInvoiceItems with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ hsnSacCode, taxCode, taxability, project_ID, invoice_ID ],
        AggregatableProperties : [
            { Property : quantity },
            { Property : taxableAmount },
            { Property : amount },
            { Property : cgstAmount },
            { Property : sgstAmount },
            { Property : igstAmount },
            { Property : lineTotal }
        ]
    }
);

annotate BillingService.CustomerInvoiceItems with {
    hsnSacCode    @Analytics.Dimension: true;
    taxCode       @Analytics.Dimension: true;
    taxability    @Analytics.Dimension: true;
    quantity      @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    taxableAmount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    amount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    cgstAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    sgstAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    igstAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    lineTotal     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

// ─── 5. BillingService: VendorInvoices & Items (AP, GST & TDS) ───────────────
annotate BillingService.VendorInvoices with @(
    Analytics.query            : true,
    Aggregation.ApplySupported : {
        PropertyRestrictions   : true,
        Transformations        : [ 'aggregate', 'topcount', 'bottomcount', 'identity', 'concat', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, documentType, supplyType, tdsSection, fiscalYear, currency_code, vendor_ID, dueDate ],
        AggregatableProperties : [
            { Property : totalAmount },
            { Property : subtotalAmount },
            { Property : taxableAmount },
            { Property : taxAmount },
            { Property : cgstAmount },
            { Property : sgstAmount },
            { Property : igstAmount },
            { Property : tdsAmount },
            { Property : netPayableAmount },
            { Property : paidAmount },
            { Property : outstandingAmount }
        ]
    },
    UI.Chart : {
        Title               : 'Vendor Invoices (AP) by Status',
        ChartType           : #Column,
        Dimensions          : [ status_code ],
        DimensionAttributes : [
            { $Type : 'UI.ChartDimensionAttributeType', Dimension : status_code, Role : #Category }
        ],
        Measures            : [ totalAmount, tdsAmount, netPayableAmount, outstandingAmount ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : totalAmount,       Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : tdsAmount,         Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : netPayableAmount,  Role : #Axis1 },
            { $Type : 'UI.ChartMeasureAttributeType', Measure : outstandingAmount, Role : #Axis1 }
        ]
    }
);

annotate BillingService.VendorInvoices with {
    status_code       @Analytics.Dimension: true;
    documentType      @Analytics.Dimension: true;
    supplyType        @Analytics.Dimension: true;
    tdsSection        @Analytics.Dimension: true;
    fiscalYear        @Analytics.Dimension: true;
    dueDate           @Analytics.Dimension: true;
    totalAmount       @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    subtotalAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    taxableAmount     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    taxAmount         @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    cgstAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    sgstAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    igstAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    tdsAmount         @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    netPayableAmount  @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    paidAmount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    outstandingAmount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

annotate BillingService.VendorInvoiceItems with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ hsnSacCode, taxCode, taxability, invoice_ID ],
        AggregatableProperties : [
            { Property : quantity },
            { Property : taxableAmount },
            { Property : amount },
            { Property : cgstAmount },
            { Property : sgstAmount },
            { Property : igstAmount },
            { Property : lineTotal }
        ]
    }
);

annotate BillingService.VendorInvoiceItems with {
    hsnSacCode    @Analytics.Dimension: true;
    taxCode       @Analytics.Dimension: true;
    taxability    @Analytics.Dimension: true;
    quantity      @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    taxableAmount @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    amount        @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    cgstAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    sgstAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    igstAmount    @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    lineTotal     @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

// ─── 6. BillingService: Timesheets & Payments ────────────────────────────────
annotate BillingService.Timesheets with @(
    Analytics.query            : true,
    Aggregation.ApplySupported : {
        PropertyRestrictions   : true,
        Transformations        : [ 'aggregate', 'topcount', 'bottomcount', 'identity', 'concat', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, type_code, consultant_ID, project_ID, date ],
        AggregatableProperties : [
            { Property : hoursWorked }
        ]
    },
    UI.Chart : {
        Title               : 'Logged Hours by Status',
        ChartType           : #Bar,
        Dimensions          : [ status_code ],
        DimensionAttributes : [
            { $Type : 'UI.ChartDimensionAttributeType', Dimension : status_code, Role : #Category }
        ],
        Measures            : [ hoursWorked ],
        MeasureAttributes   : [
            { $Type : 'UI.ChartMeasureAttributeType', Measure : hoursWorked, Role : #Axis1 }
        ]
    }
);

annotate BillingService.Timesheets with {
    status_code @Analytics.Dimension: true;
    type_code   @Analytics.Dimension: true;
    date        @Analytics.Dimension: true;
    hoursWorked @Analytics.Measure: true @Aggregation.default: #SUM;
};

annotate BillingService.Payments with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby' ],
        GroupableProperties    : [ invoiceType, method, status, currency_code, paymentDate ],
        AggregatableProperties : [
            { Property : amount },
            { Property : tdsAmount },
            { Property : netAmount }
        ]
    }
);

annotate BillingService.Payments with {
    invoiceType @Analytics.Dimension: true;
    method      @Analytics.Dimension: true;
    status      @Analytics.Dimension: true;
    paymentDate @Analytics.Dimension: true;
    amount      @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    tdsAmount   @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
    netAmount   @Analytics.Measure: true @Aggregation.default: #SUM @DefaultAggregation: #SUM;
};

// ─── 7. MasterDataService: Projects & Consultants ────────────────────────────
annotate MasterDataService.Projects with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, customer_ID, startDate, endDate ]
    }
);

annotate MasterDataService.Projects with {
    status_code @Analytics.Dimension: true;
    startDate   @Analytics.Dimension: true;
    endDate     @Analytics.Dimension: true;
};

annotate MasterDataService.Consultants with @(
    Aggregation.ApplySupported : {
        Transformations        : [ 'aggregate', 'groupby', 'filter', 'top', 'skip', 'orderby', 'search' ],
        GroupableProperties    : [ status_code, source_code, billingType, currency_code, vendor_ID ],
        AggregatableProperties : [
            { Property : buyRate },
            { Property : sellRate }
        ]
    }
);

annotate MasterDataService.Consultants with {
    status_code @Analytics.Dimension: true;
    source_code @Analytics.Dimension: true;
    billingType @Analytics.Dimension: true;
    buyRate     @Analytics.Measure: true @Aggregation.default: #AVG @DefaultAggregation: #AVG;
    sellRate    @Analytics.Measure: true @Aggregation.default: #AVG @DefaultAggregation: #AVG;
};
