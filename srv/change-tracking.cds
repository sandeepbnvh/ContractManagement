using {
    MasterDataService,
    ContractingService
} from './services';

annotate ContractingService.CustomerContracts with @changelog: [contractNumber] {
    contractNumber @changelog;
    status         @changelog;
    totalValue     @changelog;
    startDate      @changelog;
    endDate        @changelog;
};

annotate ContractingService.VendorContracts with @changelog: [contractNumber] {
    contractNumber @changelog;
    status         @changelog;
    valueLimit     @changelog;
    startDate      @changelog;
    endDate        @changelog;
};

annotate MasterDataService.Consultants with @changelog: [fullName] {
    status            @changelog;
    buyRate           @changelog;
    sellRate          @changelog;
    bankAccountNumber @changelog;
};

annotate MasterDataService.BusinessPartners with @changelog: [name] {
    status            @changelog;
    taxId             @changelog;
    bankAccountNumber @changelog;
};
