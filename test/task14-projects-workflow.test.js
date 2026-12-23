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

describe('Task 14: Projects PLANNING default & start/hold/complete actions', () => {
    let server, baseUrl, adminToken, bpId, projId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        bpId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1401', name: 'Proj Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't14_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't14_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('defaults Projects.status_code to PLANNING and transitions via start -> hold -> start -> complete', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/master-data/Projects', {
            projectCode: 'PRJ1401',
            name: 'Workflow Project',
            customer_ID: bpId,
            startDate: '2026-01-01',
            endDate: '2026-12-31',
            IsActiveEntity: true
        }, adminToken);
        assert.strictEqual(res.status, 201);
        assert.strictEqual(res.data.status_code, 'PLANNING', 'Default must be PLANNING, not PLANNED');
        projId = res.data.ID;

        const started = await reqJson(baseUrl, 'POST', `/odata/v4/master-data/Projects(ID=${projId},IsActiveEntity=true)/MasterDataService.start`, { reason: 'Kickoff' }, adminToken);
        assert.strictEqual(started.status, 200);
        assert.strictEqual(started.data.status_code, 'ACTIVE');

        const held = await reqJson(baseUrl, 'POST', `/odata/v4/master-data/Projects(ID=${projId},IsActiveEntity=true)/MasterDataService.hold`, { reason: 'Budget pause' }, adminToken);
        assert.strictEqual(held.status, 200);
        assert.strictEqual(held.data.status_code, 'ON_HOLD');

        const resumed = await reqJson(baseUrl, 'POST', `/odata/v4/master-data/Projects(ID=${projId},IsActiveEntity=true)/MasterDataService.start`, { reason: 'Resume' }, adminToken);
        assert.strictEqual(resumed.status, 200);
        assert.strictEqual(resumed.data.status_code, 'ACTIVE');

        const done = await reqJson(baseUrl, 'POST', `/odata/v4/master-data/Projects(ID=${projId},IsActiveEntity=true)/MasterDataService.complete`, { reason: 'Delivered' }, adminToken);
        assert.strictEqual(done.status, 200);
        assert.strictEqual(done.data.status_code, 'COMPLETED');
    });
});
