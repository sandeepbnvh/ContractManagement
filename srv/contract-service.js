const cds = require('@sap/cds');

const { registerSequenceHandlers }        = require('./handlers/sequence-helper');
const { registerBusinessPartnersHandlers } = require('./handlers/business-partners-handler');
const { registerConsultantsHandlers }     = require('./handlers/consultants-handler');
const { registerTimesheetsHandlers }      = require('./handlers/timesheets-handler');
const { registerInvoicesHandlers }        = require('./handlers/invoices-handler');
const { registerUsersHandlers }           = require('./handlers/users-handler');
const { registerAttachmentsHandlers }     = require('./handlers/attachments-handler');
const { registerDashboardHandlers }       = require('./handlers/dashboard-handler');

module.exports = cds.service.impl(async function () {
    // 1. Auto-sequence number generation
    registerSequenceHandlers(this);

    // 3. Domain-specific entity logic
    registerBusinessPartnersHandlers(this);
    registerConsultantsHandlers(this);
    registerTimesheetsHandlers(this);
    registerInvoicesHandlers(this);
    registerUsersHandlers(this);
    registerAttachmentsHandlers(this);
    registerDashboardHandlers(this);
});
