using ContractService as service from '../../srv/contract-service';
annotate service.Users with @(
    UI.FieldGroup #GeneratedGroup : {
        $Type : 'UI.FieldGroupType',
        Data : [
            {
                $Type : 'UI.DataField',
                Label : 'username',
                Value : username,
            },
            {
                $Type : 'UI.DataField',
                Label : 'password',
                Value : password,
            },
            {
                $Type : 'UI.DataField',
                Label : 'email',
                Value : email,
            },
            {
                $Type : 'UI.DataField',
                Label : 'userType_code',
                Value : userType_code,
            },
            {
                $Type : 'UI.DataField',
                Label : 'profilePic',
                Value : profilePic,
            },
            {
                $Type : 'UI.DataField',
                Label : 'profilePicMimeType',
                Value : profilePicMimeType,
            },
            {
                $Type : 'UI.DataField',
                Label : 'profilePicFileName',
                Value : profilePicFileName,
            },
        ],
    },
    UI.Facets : [
        {
            $Type : 'UI.ReferenceFacet',
            ID : 'GeneratedFacet1',
            Label : 'General Information',
            Target : '@UI.FieldGroup#GeneratedGroup',
        },
    ],
    UI.LineItem : [
        {
            $Type : 'UI.DataField',
            Label : 'username',
            Value : username,
        },
        {
            $Type : 'UI.DataField',
            Label : 'password',
            Value : password,
        },
        {
            $Type : 'UI.DataField',
            Label : 'email',
            Value : email,
        },
        {
            $Type : 'UI.DataField',
            Label : 'userType_code',
            Value : userType_code,
        },
        {
            $Type : 'UI.DataField',
            Label : 'profilePic',
            Value : profilePic,
        },
    ],
);

annotate service.Users with {
    consultant @Common.ValueList : {
        $Type : 'Common.ValueListType',
        CollectionPath : 'Consultants',
        Parameters : [
            {
                $Type : 'Common.ValueListParameterInOut',
                LocalDataProperty : consultant_ID,
                ValueListProperty : 'ID',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'firstName',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'lastName',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'fullName',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'email',
            },
        ],
    }
};

annotate service.Users with {
    businessPartner @Common.ValueList : {
        $Type : 'Common.ValueListType',
        CollectionPath : 'BusinessPartners',
        Parameters : [
            {
                $Type : 'Common.ValueListParameterInOut',
                LocalDataProperty : businessPartner_ID,
                ValueListProperty : 'ID',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'bpNumber',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'name',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'legalName',
            },
            {
                $Type : 'Common.ValueListParameterDisplayOnly',
                ValueListProperty : 'roleType_code',
            },
        ],
    }
};

annotate service.Users with {
    profilePic @(
        UI.IsImageURL : true,
        Common.MediaType : profilePicMimeType,
        Common.FileName : profilePicFileName,
    );
};








