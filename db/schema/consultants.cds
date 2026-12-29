namespace contractmanagement;

using { cuid, managed, Country, Currency } from '@sap/cds/common';
using {
    contractmanagement.UserTypes,
    contractmanagement.ConsultantStatuses
} from '../statuses';

using from './business-partners';
using from './projects';
using from './timesheets';
using from './attachments';


entity Users : cuid, managed {
    username           : String(100);
    password           : String(255) @Common : { Masked:true };
    email              : String(255);
    firstName          : String(100);
    lastName           : String(100);
    phoneCountryCode   : String(10) default '+91';
    phone              : String(30);
    companyName        : String(150);
    isApproved         : Boolean default false;
    isDisabled         : Boolean default false;
    passwordChangedAt  : Timestamp;
    inviteTokenHash    : String(64);
    inviteTokenExpires : Timestamp;
    inviteSentAt       : Timestamp;
    inviteAcceptedAt   : Timestamp;
    resetTokenHash     : String(64);
    resetTokenExpires  : Timestamp;
    userType_code      : String(20);
    userType           : Association to UserTypes on userType.code = userType_code;
    consultant         : Association to Consultants;
    businessPartner    : Association to contractmanagement.BusinessPartners; // For Vendor/Customer portal access

    @Core.MediaType: profilePicMimeType
    profilePic         : LargeBinary;
    @Core.IsMediaType: true
    profilePicMimeType : String(100);
    profilePicFileName : String(255);
}

@assert.unique: { employeeId: [ employeeId ] }
entity Consultants : cuid, managed {
    firstName          : String(100) @mandatory;
    lastName           : String(100) @mandatory;
    fullName           : String(201);
    email              : String(255) @mandatory;
    phoneCountryCode   : String(10) default '+91';
    phone              : String(30);
    dateOfBirth        : Date;
    employeeId         : String(50);
    billingType        : String(20) @mandatory; // 'HOURLY', 'WEEKLY', 'MONTHLY'
    designation        : String(100);
    dateOfJoining      : Date;
    source_code        : String(20) default 'INTERNAL'; // INTERNAL / EXTERNAL_VENDOR
    status_code        : String(20) default 'ACTIVE';
    status             : Association to ConsultantStatuses on status.code = status_code;
    vendor             : Association to contractmanagement.BusinessPartners; // Nullable; required when source = EXTERNAL_VENDOR
    buyRate            : Decimal(15, 2);
    sellRate           : Decimal(15, 2);
    currency           : Currency;
    country            : Country;

    // Bank Payment Information (GDPR Sensitive data)
    bankName           : String(150);
    bankAccountNumber  : String(50) @PersonalData.IsPotentiallySensitive;
    bankRoutingNumber  : String(50) @PersonalData.IsPotentiallySensitive;
    swiftCode          : String(20) @PersonalData.IsPotentiallySensitive;
    pan                : String(10) @PersonalData.IsPotentiallySensitive;

    assignments        : Composition of many ProjectAssignments on assignments.consultant = $self;
}

entity ProjectAssignments : cuid, managed {
    consultant         : Association to Consultants @mandatory;
    project            : Association to contractmanagement.Projects @mandatory;
    startDate          : Date @mandatory;
    endDate            : Date @mandatory;
    customSellRate     : Decimal(15, 2); // Rate charged to customer; overrides consultant baseline sellRate
    customBuyRate      : Decimal(15, 2); // Rate paid to vendor; overrides consultant baseline buyRate
    currency           : Currency;
}
