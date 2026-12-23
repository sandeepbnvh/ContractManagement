const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
process.env.APP_URL = 'https://app.example.com';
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

describe('Task 6: Admin inviteUser on Consultant / Business Partner', () => {
    let server, baseUrl, adminToken, consToken;
    let consId, bpId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        const pw = hashPassword('StrongPass!2026');
        consId = cds.utils.uuid();
        bpId = cds.utils.uuid();
        const cons2Id = cds.utils.uuid();

        await INSERT.into(db.Consultants).entries([
            { ID: consId, employeeId: 'EMP6001', firstName: 'Alice', lastName: 'Inv', fullName: 'EMP6001 - Alice Inv', email: 'alice.inv@t.com', billingType: 'HOURLY', status_code: 'ACTIVE' },
            { ID: cons2Id, employeeId: 'EMP6002', firstName: 'Bob', lastName: 'Caller', fullName: 'EMP6002 - Bob Caller', email: 'bob.caller@t.com', billingType: 'HOURLY', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP6001', name: 'Invite Partner Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', email: 'partner@t.com'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 'inv_admin', password: pw, email: 'a@t.com', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 'inv_cons', password: pw, email: 'bc@t.com', userType_code: 'CONSULTANT', consultant_ID: cons2Id, isApproved: true }
        ]);

        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'inv_admin', password: 'StrongPass!2026' })).data.token;
        consToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'inv_cons', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('rejects non-admin callers from calling inviteUser (403)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'CONSULTANT', recordId: consId, email: 'alice.inv@t.com'
        }, consToken);
        assert.strictEqual(res.status, 403);
    });

    it('creates a linked CONSULTANT user with server-set role and rejects duplicate invite (409)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'CONSULTANT', recordId: consId
        }, adminToken);
        assert.strictEqual(res.status, 200, `Unexpected: ${JSON.stringify(res.data)}`);
        assert.strictEqual(res.data.userType, 'CONSULTANT');
        assert.strictEqual(res.data.email, 'alice.inv@t.com');
        assert.ok(res.data.inviteLink && res.data.inviteLink.startsWith('https://app.example.com/'));

        const dup = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'CONSULTANT', recordId: consId
        }, adminToken);
        assert.strictEqual(dup.status, 409, 'Duplicate invite for same Consultant must return 409');
    });

    it('creates a linked PARTNER user with server-set role and rejects duplicate invite (409)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'PARTNER', recordId: bpId
        }, adminToken);
        assert.strictEqual(res.status, 200, `Unexpected: ${JSON.stringify(res.data)}`);
        assert.strictEqual(res.data.userType, 'PARTNER');
        assert.strictEqual(res.data.email, 'partner@t.com');

        const dup = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'PARTNER', recordId: bpId
        }, adminToken);
        assert.strictEqual(dup.status, 409, 'Duplicate invite for same BusinessPartner must return 409');
    });
});
