using {
    MasterDataService,
    ContractingService,
    BillingService
} from './services';

annotate ContractingService.CustomerContracts with @changelog: [contractNumber] {
    contractNumber @changelog;
    status_code    @changelog;
    totalValue     @changelog;
    startDate      @changelog;
    endDate        @changelog;
};

annotate ContractingService.VendorContracts with @changelog: [contractNumber] {
    contractNumber @changelog;
    status_code    @changelog;
    valueLimit     @changelog;
    startDate      @changelog;
    endDate        @changelog;
};

annotate ContractingService.CustomerPOs with @changelog: [poNumber] {
    poNumber    @changelog;
    status_code @changelog;
    date        @changelog;
};

annotate ContractingService.VendorPOs with @changelog: [poNumber] {
    poNumber    @changelog;
    status_code @changelog;
    date        @changelog;
};

annotate MasterDataService.Projects with @changelog: [projectCode] {
    projectCode @changelog;
    name        @changelog;
    status_code @changelog;
    startDate   @changelog;
    endDate     @changelog;
};

annotate MasterDataService.Consultants with @changelog: [fullName] {
    status_code @changelog;
    buyRate     @changelog;
    sellRate    @changelog;
    designation @changelog;
};

annotate MasterDataService.BusinessPartners with @changelog: [name] {
    name          @changelog;
    roleType_code @changelog;
    status_code   @changelog;
};

annotate BillingService.TimesheetHeaders with @changelog: [timesheetNumber] {
    timesheetNumber @changelog;
    status_code     @changelog;
    billingType     @changelog;
};

annotate BillingService.CustomerInvoices with @changelog: [invoiceNumber] {
    invoiceNumber @changelog;
    status_code   @changelog;
    totalAmount   @changelog;
    dueDate       @changelog;
};

annotate BillingService.VendorInvoices with @changelog: [invoiceNumber] {
    invoiceNumber @changelog;
    status_code   @changelog;
    totalAmount   @changelog;
    dueDate       @changelog;
};
