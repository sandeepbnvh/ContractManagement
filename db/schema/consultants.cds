namespace contractmanagement;

using { cuid, managed, Country, Currency } from '@sap/cds/common';
using { contractmanagement.UserTypes, contractmanagement.ConsultantStatuses } from '../statuses';

using from './projects';
using from './timesheets';
using from './attachments';


entity Users : cuid, managed {
    username       : String(100);
    password       : String(100);
    email          : String(255);
    userType_code  : String(20);
    userType       : Association to UserTypes on userType.code = userType_code;
    consultant     : Association to Consultants;
    
    @Core.MediaType: profilePicMimeType
    profilePic         : LargeBinary;
    @Core.IsMediaType: true
    profilePicMimeType : String(100);
    profilePicFileName : String(255);
}

entity Consultants : cuid, managed {
    firstName      : String(100) @mandatory;
    lastName       : String(100) @mandatory;
    fullName       : String(201);
    email          : String(255) @mandatory;
    phone          : String(20);
    dateOfBirth    : Date;
    employeeId     : String(50);
    billingType    : String(20) @mandatory; // 'HOURLY', 'WEEKLY', 'MONTHLY'
    designation    : String(100);
    dateOfJoining  : Date;
    status_code    : String(20) default 'ACTIVE';
    status         : Association to ConsultantStatuses on status.code = status_code;
    buyRate        : Decimal(15, 2);
    sellRate       : Decimal(15, 2);
    currency       : Currency;
    country        : Country;
    
    // Bank Payment Information (GDPR Sensitive data)
    bankName           : String(150);
    bankAccountNumber  : String(50) @PersonalData.IsPotentiallySensitive;
    bankRoutingNumber  : String(50) @PersonalData.IsPotentiallySensitive;
    swiftCode          : String(20) @PersonalData.IsPotentiallySensitive;

    assignments    : Composition of many ProjectAssignments on assignments.consultant = $self;
}

entity ProjectAssignments : cuid, managed {
    consultant     : Association to Consultants @mandatory;
    startDate      : Date @mandatory;
    endDate        : Date @mandatory;
    projectRate    : Decimal(15, 2) @mandatory;
    currency       : Currency;
}
