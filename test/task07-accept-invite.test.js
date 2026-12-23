const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
process.env.APP_URL = 'https://app.example.com';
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

describe('Task 7: Single-use hashed invite token (48h expiry) & acceptInvite', () => {
    let server, baseUrl, adminToken, consId, cons2Id;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        consId = cds.utils.uuid();
        cons2Id = cds.utils.uuid();

        await INSERT.into(db.Consultants).entries([
            { ID: consId, employeeId: 'EMP7001', firstName: 'Cara', lastName: 'Tok', fullName: 'EMP7001 - Cara Tok', email: 'cara@t.com', billingType: 'HOURLY', status_code: 'ACTIVE' },
            { ID: cons2Id, employeeId: 'EMP7002', firstName: 'Dan', lastName: 'Exp', fullName: 'EMP7002 - Dan Exp', email: 'dan@t.com', billingType: 'HOURLY', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'tok_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'tok_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('stores token hashed, emails APP_URL link, accepts once, rejects reuse & weak password', async () => {
        clearOutbox();
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'CONSULTANT', recordId: consId
        }, adminToken);
        assert.strictEqual(inv.status, 200);
        const url = new URL(inv.data.inviteLink.replace('/#/', '/'));
        const rawToken = url.searchParams.get('token');
        assert.ok(rawToken && rawToken.length >= 20);

        const emails = getOutbox();
        assert.ok(emails.some(e => e.to === 'cara@t.com' && e.text.includes('https://app.example.com/')));

        const { Users } = cds.entities('contractmanagement');
        const row = await SELECT.one.from(Users).where({ ID: inv.data.userId });
        assert.ok(row.inviteTokenHash && row.inviteTokenHash.length === 64);
        assert.notStrictEqual(row.inviteTokenHash, rawToken, 'Raw token must NEVER be stored in DB');

        // Weak password rejected without consuming token
        const weak = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', {
            token: rawToken, newPassword: 'weak'
        });
        assert.strictEqual(weak.status, 400);

        // Valid accept succeeds
        const ok = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', {
            token: rawToken, newPassword: 'NewStrongPassword!9'
        });
        assert.strictEqual(ok.status, 200);

        // Login with newly set password works
        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: inv.data.username, password: 'NewStrongPassword!9'
        });
        assert.strictEqual(login.status, 200);

        // Reuse must fail
        const reuse = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', {
            token: rawToken, newPassword: 'AnotherStrongPassword!9'
        });
        assert.strictEqual(reuse.status, 400);
    });

    it('rejects expired invite token (>48h)', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', {
            entityType: 'CONSULTANT', recordId: cons2Id
        }, adminToken);
        const url = new URL(inv.data.inviteLink.replace('/#/', '/'));
        const rawToken = url.searchParams.get('token');

        const { Users } = cds.entities('contractmanagement');
        await UPDATE(Users).set({ inviteTokenExpires: new Date(Date.now() - 1000).toISOString() }).where({ ID: inv.data.userId });

        const res = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', {
            token: rawToken, newPassword: 'NewStrongPassword!9'
        });
        assert.strictEqual(res.status, 400);
    });
});
