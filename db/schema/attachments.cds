namespace contractmanagement;

using { cuid, managed } from '@sap/cds/common';

entity Notes : cuid, managed {
    refId       : UUID;
    refType     : String(100);
    title       : String(255);
    content     : String(5000);
    author      : String(100);
}

entity Attachments : cuid, managed {
    refId       : UUID;
    refType     : String(100);
    @Core.MediaType: mimeType
    content     : LargeBinary;
    @Core.IsMediaType: true
    mimeType    : String(100);
    fileName    : String(255);
    size        : Integer;
    uploadedBy  : String(100);
    uploadedOn  : DateTime;
}
