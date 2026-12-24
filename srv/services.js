const cds = require('@sap/cds');

const { registerSequenceHandlers }         = require('./handlers/sequence-helper');
const { registerBusinessPartnersHandlers } = require('./handlers/business-partners-handler');
const { registerConsultantsHandlers, registerProjectScoping } = require('./handlers/consultants-handler');
const { registerTimesheetsHandlers }       = require('./handlers/timesheets-handler');
const { registerInvoicesHandlers }         = require('./handlers/invoices-handler');
const { registerUsersHandlers }            = require('./handlers/users-handler');
const { registerAttachmentsHandlers }      = require('./handlers/attachments-handler');
const { registerDashboardHandlers }        = require('./handlers/dashboard-handler');
const { registerAiAssistantHandlers }      = require('./handlers/ai-assistant-handler');
const { registerStatusCriticalityHandlers } = require('./handlers/status-criticality-handler');
const { registerAuditLogHandlers }          = require('./handlers/audit-log-handler');
const { registerStatusPatchGuard }          = require('./handlers/workflow-helper');
const { registerContractsHandlers }         = require('./handlers/contracts-handler');
const { registerProjectsHandlers }          = require('./handlers/projects-handler');
const { registerAuthHandlers }              = require('./handlers/auth-handler');

module.exports = cds.service.impl(async function () {
    const name = this.name;

    if (name === 'AuthService') {
        registerAuthHandlers(this);
        registerUsersHandlers(this);
        registerConsultantsHandlers(this);
    } else if (name === 'MasterDataService') {
        registerStatusPatchGuard(this);
        registerProjectsHandlers(this);
        registerSequenceHandlers(this);
        registerBusinessPartnersHandlers(this);
        registerConsultantsHandlers(this);
        registerStatusCriticalityHandlers(this);
        registerAuditLogHandlers(this);
    } else if (name === 'ContractingService') {
        registerStatusPatchGuard(this);
        registerProjectScoping(this);
        registerContractsHandlers(this);
        registerSequenceHandlers(this);
        registerInvoicesHandlers(this);
        registerStatusCriticalityHandlers(this);
        registerAuditLogHandlers(this);
    } else if (name === 'BillingService') {
        registerStatusPatchGuard(this);
        registerProjectScoping(this);
        registerSequenceHandlers(this);
        registerTimesheetsHandlers(this);
        registerInvoicesHandlers(this);
        registerStatusCriticalityHandlers(this);
        registerAuditLogHandlers(this);
    } else if (name === 'AnalyticsService') {
        registerDashboardHandlers(this);
        registerAiAssistantHandlers(this);
    } else if (name === 'CollaborationService') {
        registerAttachmentsHandlers(this);
    }
});
