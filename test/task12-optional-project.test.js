const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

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

describe('Task 12: Project is optional on CustomerContracts', () => {
    let server, baseUrl, adminToken, bpId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        bpId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1201', name: 'Frame Cust Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't12_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't12_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('allows creating a CustomerContract without a project (master frame agreement)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/CustomerContracts', {
            description: 'Master Frame Agreement',
            customer_ID: bpId,
            startDate: '2026-01-01',
            endDate: '2026-12-31',
            totalValue: 200000,
            currency_code: 'USD',
            IsActiveEntity: true
        }, adminToken);
        assert.strictEqual(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.data)}`);
        assert.strictEqual(res.data.project_ID || null, null);
    });
});
