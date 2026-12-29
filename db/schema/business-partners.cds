namespace contractmanagement;

using { cuid, managed } from '@sap/cds/common';
using {
    contractmanagement.BusinessPartnerStatuses,
    contractmanagement.BusinessPartnerRoles
} from '../statuses';

entity BusinessPartners : cuid, managed {
    bpNumber           : String(50);
    name               : String(255) @mandatory;
    legalName          : String(255);
    roleType_code      : String(20) @mandatory; // CUSTOMER / VENDOR / BOTH
    roleType           : Association to BusinessPartnerRoles on roleType.code = roleType_code;
    taxId              : String(50)  @PersonalData.IsPotentiallySensitive;
    email              : String(255);
    phoneCountryCode   : String(10) default '+91';
    phone              : String(50);
    website            : String(255);
    status_code        : String(20) default 'ACTIVE';
    status             : Association to BusinessPartnerStatuses on status.code = status_code;

    // Banking details – GDPR sensitive
    bankName            : String(150);
    bankAccountNumber   : String(50)  @PersonalData.IsPotentiallySensitive;
    bankRoutingNumber   : String(50)  @PersonalData.IsPotentiallySensitive;
    swiftCode           : String(20)  @PersonalData.IsPotentiallySensitive;

    // Indian GST / TDS metadata (optional for non-Indian partners)
    pan                 : String(10)  @PersonalData.IsPotentiallySensitive;
    tan                 : String(10)  @PersonalData.IsPotentiallySensitive;
    gstin               : String(15);
    gstRegistrationType : String(20); // REGULAR | COMPOSITION | UNREGISTERED | SEZ | OVERSEAS
    stateCode           : String(2);  // 2-digit GST state code (e.g. '29' Karnataka, '27' Maharashtra)
    isUnionTerritory    : Boolean default false;
    billingAddress      : String(500);
    isTdsApplicable     : Boolean default false;
    defaultTdsSection   : String(20);
    tdsEntityType       : String(20); // INDIVIDUAL | HUF | COMPANY | FIRM
    tdsLowerCertNo      : String(50);
    tdsLowerCertRate    : Decimal(7, 4);
    tdsLowerCertValidTo : Date;
}
