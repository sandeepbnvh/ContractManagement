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

describe('Task 8: resendInvite, revokeInvite, disableUser (immediate revocation), forgotPassword', () => {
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
            { ID: consId, employeeId: 'EMP8001', firstName: 'Eve', lastName: 'Res', fullName: 'EMP8001 - Eve Res', email: 'eve@t.com', billingType: 'HOURLY', status_code: 'ACTIVE' },
            { ID: cons2Id, employeeId: 'EMP8002', firstName: 'Frank', lastName: 'Dis', fullName: 'EMP8002 - Frank Dis', email: 'frank@t.com', billingType: 'HOURLY', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 't8_admin', password: hashPassword('StrongPass!2026'), email: 'a@t.com', userType_code: 'ADMIN', isApproved: true }
        ]);
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't8_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('resendInvite invalidates old token; revokeInvite invalidates current token', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', { entityType: 'CONSULTANT', recordId: consId }, adminToken);
        const oldToken = new URL(inv.data.inviteLink.replace('/#/', '/')).searchParams.get('token');

        const resent = await reqJson(baseUrl, 'POST', '/odata/v4/auth/resendInvite', { userId: inv.data.userId }, adminToken);
        assert.strictEqual(resent.status, 200);
        const newToken = new URL(resent.data.inviteLink.replace('/#/', '/')).searchParams.get('token');
        assert.notStrictEqual(newToken, oldToken);

        const oldAttempt = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: oldToken, newPassword: 'StrongPassword!99' });
        assert.strictEqual(oldAttempt.status, 400);

        const revoked = await reqJson(baseUrl, 'POST', '/odata/v4/auth/revokeInvite', { userId: inv.data.userId }, adminToken);
        assert.strictEqual(revoked.status, 200);

        const revokedAttempt = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: newToken, newPassword: 'StrongPassword!99' });
        assert.strictEqual(revokedAttempt.status, 400);
    });

    it('disableUser immediately revokes an active JWT and blocks login', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', { entityType: 'CONSULTANT', recordId: cons2Id }, adminToken);
        const tok = new URL(inv.data.inviteLink.replace('/#/', '/')).searchParams.get('token');
        await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: tok, newPassword: 'StrongPassword!99' });

        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: inv.data.username, password: 'StrongPassword!99' });
        assert.strictEqual(login.status, 200);
        const activeJwt = login.data.token;

        // Sanity check: active JWT works before disabling
        const beforeDisable = await reqJson(baseUrl, 'GET', '/odata/v4/auth/Users', undefined, activeJwt);
        assert.strictEqual(beforeDisable.status, 200);

        // Admin disables user
        const dis = await reqJson(baseUrl, 'POST', '/odata/v4/auth/disableUser', { userId: inv.data.userId, disabled: true }, adminToken);
        assert.strictEqual(dis.status, 200);

        // Existing JWT is IMMEDIATELY rejected (401)
        const afterDisable = await reqJson(baseUrl, 'GET', '/odata/v4/auth/Users', undefined, activeJwt);
        assert.strictEqual(afterDisable.status, 401, 'Disabled user JWT must be revoked immediately');

        // Login is blocked (403)
        const loginAfter = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: inv.data.username, password: 'StrongPassword!99' });
        assert.strictEqual(loginAfter.status, 403);
    });

    it('forgotPassword returns identical message for existing vs non-existing email and allows reset', async () => {
        clearOutbox();
        const existing = await reqJson(baseUrl, 'POST', '/odata/v4/auth/forgotPassword', { email: 'a@t.com' });
        const missing = await reqJson(baseUrl, 'POST', '/odata/v4/auth/forgotPassword', { email: 'nobody@t.com' });
        assert.strictEqual(existing.status, 200);
        assert.strictEqual(missing.status, 200);
        assert.strictEqual(existing.data.value, missing.data.value, 'Response must not reveal whether account exists');

        const sent = getOutbox().find(e => e.to === 'a@t.com' && e.template === 'password-reset');
        assert.ok(sent, 'Reset email must be queued for existing account');
        const match = sent.text.match(/token=([^\s&]+)/);
        assert.ok(match, 'Reset email must contain token link');
        const resetToken = decodeURIComponent(match[1]);

        const complete = await reqJson(baseUrl, 'POST', '/odata/v4/auth/completePasswordReset', {
            token: resetToken, newPassword: 'ResetStrongPass!2027'
        });
        assert.strictEqual(complete.status, 200);

        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't8_admin', password: 'ResetStrongPass!2027' });
        assert.strictEqual(login.status, 200);
    });
});
