namespace contractmanagement;

using { sap.common.CodeList } from '@sap/cds/common';

entity ConsultantStatuses : CodeList {
    key code : String(20);
}

entity ProjectStatuses : CodeList {
    key code : String(20);
}

entity TimesheetStatuses : CodeList {
    key code : String(20);
}

entity InvoiceStatuses : CodeList {
    key code : String(20);
}

entity POTypes : CodeList {
    key code : String(20);
}

entity UserTypes : CodeList {
    key code : String(20);
}

entity TimesheetTypes : CodeList {
    key code : String(20);
}

entity ContractStatuses : CodeList {
    key code : String(20);
}

entity POStatuses : CodeList {
    key code : String(20);
}

entity BusinessPartnerStatuses : CodeList {
    key code : String(20);
}

entity BusinessPartnerRoles : CodeList {
    key code : String(20);
}

entity BillingModels : CodeList {
    key code : String(20);
}

