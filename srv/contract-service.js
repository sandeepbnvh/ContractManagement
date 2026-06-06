const cds = require('@sap/cds');

const { registerAuthMiddleware } = require('./handlers/auth-helper');
const { registerSequenceHandlers } = require('./handlers/sequence-helper');
const { registerConsultantsHandlers } = require('./handlers/consultants-handler');
const { registerTimesheetsHandlers } = require('./handlers/timesheets-handler');
const { registerInvoicesHandlers } = require('./handlers/invoices-handler');
const { registerUsersHandlers } = require('./handlers/users-handler');
const { registerAttachmentsHandlers } = require('./handlers/attachments-handler');

module.exports = cds.service.impl(async function () {
    // 1. Auth middleware registration (must run first to populate req.user)
    registerAuthMiddleware(this);

    // 2. Auto-sequence numbering handlers
    registerSequenceHandlers(this);

    // 3. Domain-specific entities logic registration
    registerConsultantsHandlers(this);
    registerTimesheetsHandlers(this);
    registerInvoicesHandlers(this);
    registerUsersHandlers(this);
    registerAttachmentsHandlers(this);
});
