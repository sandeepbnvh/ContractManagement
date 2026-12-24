const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';

describe('Pilot Task 6: Daily scheduled jobs (idempotent, timezone-aware, mark sent only after email succeeds)', () => {
    let server;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
    });

    after(() => { if (server) server.close(); });

    it('computes business date in configured time zone and runs idempotently', async () => {
        const { getBusinessDate, runDailyMaintenance } = require('../srv/handlers/daily-jobs');
        const db = cds.entities('contractmanagement');
        const bpId = cds.utils.uuid();
        const ccExpiredId = cds.utils.uuid();
        const ccRemindId = cds.utils.uuid();
        const invOverdueId = cds.utils.uuid();

        const todayIST = getBusinessDate('Asia/Kolkata');
        assert.match(todayIST, /^\d{4}-\d{2}-\d{2}$/);

        const d10 = new Date();
        d10.setUTCDate(d10.getUTCDate() + 5);
        const in5Days = d10.toISOString().slice(0, 10);

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP0601', name: 'Job Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'job@p.com'
        });
        await INSERT.into(db.CustomerContracts).entries([
            { ID: ccExpiredId, contractNumber: 'CC0601', description: 'Past', customer_ID: bpId, startDate: '2024-01-01', endDate: '2025-01-01', totalValue: 1000, currency_code: 'USD', status_code: 'ACTIVE' },
            { ID: ccRemindId,  contractNumber: 'CC0602', description: 'Soon', customer_ID: bpId, startDate: '2025-01-01', endDate: in5Days,      totalValue: 1000, currency_code: 'USD', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.CustomerInvoices).entries({
            ID: invOverdueId, invoiceNumber: 'CINV0601', customer_ID: bpId, customerContract_ID: ccRemindId,
            totalAmount: 500, currency_code: 'USD', dueDate: '2025-01-01', status_code: 'SENT'
        });

        // If email throws, reminder must NOT be recorded in DB
        const failRes = await runDailyMaintenance({
            timeZone: 'Asia/Kolkata',
            emailSender: async () => { throw new Error('SMTP down'); }
        });
        assert.strictEqual(failRes.expiredCount, 1);
        assert.strictEqual(failRes.overdueCount, 1);
        assert.strictEqual(failRes.reminderFailures, 1);
        const afterFail = await SELECT.from(db.ContractExpiryReminders).where({ contractId: ccRemindId });
        assert.strictEqual(afterFail.length, 0, 'Reminder MUST NOT be marked sent when email fails');

        // Succeeding run records the reminder
        const okRes = await runDailyMaintenance({
            timeZone: 'Asia/Kolkata',
            emailSender: async () => ({ sent: true })
        });
        assert.strictEqual(okRes.sentReminders, 1);
        assert.strictEqual(okRes.expiredCount, 0);
        assert.strictEqual(okRes.overdueCount, 0);

        // Running a third time is completely idempotent
        const third = await runDailyMaintenance({
            timeZone: 'Asia/Kolkata',
            emailSender: async () => ({ sent: true })
        });
        assert.strictEqual(third.sentReminders, 0);
    });
});
