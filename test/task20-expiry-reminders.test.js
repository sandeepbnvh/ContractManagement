const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');
const { getOutbox, clearOutbox } = require('../srv/handlers/email-helper');

async function reqJson(baseUrl, method, urlPath, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

function addDays(n) {
    const d = new Date();
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
}

describe('Task 20: Contract expiry email reminders (60, 30, 7 days, sent once each)', () => {
    let server, baseUrl, adminToken;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        const bpId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP2001', name: 'Rem Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'rem@t.com'
        });
        await INSERT.into(db.CustomerContracts).entries([
            { ID: cds.utils.uuid(), contractNumber: 'CC2060', description: '60d', customer_ID: bpId, startDate: '2025-01-01', endDate: addDays(59), totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE' },
            { ID: cds.utils.uuid(), contractNumber: 'CC2030', description: '30d', customer_ID: bpId, startDate: '2025-01-01', endDate: addDays(29), totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE' },
            { ID: cds.utils.uuid(), contractNumber: 'CC2007', description: '7d',  customer_ID: bpId, startDate: '2025-01-01', endDate: addDays(6),  totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't20_admin', password: hashPassword('StrongPass!2026'),
            email: 'admin20@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't20_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('sends 60/30/7 day reminders once each and skips duplicates on second run', async () => {
        clearOutbox();
        const run1 = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/sendExpiryReminders', {}, adminToken);
        assert.strictEqual(run1.status, 200);
        assert.ok(run1.data.sentCount >= 3, `Expected at least 3 reminders sent, got ${run1.data.sentCount}`);

        const sentEmails = getOutbox().filter(e => e.template === 'contract-expiry-reminder');
        assert.ok(sentEmails.length >= 3);

        // Second run must NOT re-send the same reminders
        clearOutbox();
        const run2 = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/sendExpiryReminders', {}, adminToken);
        assert.strictEqual(run2.status, 200);
        assert.strictEqual(run2.data.sentCount, 0, 'Duplicate reminders must not be re-sent');
    });
});
