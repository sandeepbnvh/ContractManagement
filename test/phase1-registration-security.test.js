const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

async function reqJson(baseUrl, method, urlPath, body, headers = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...headers },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Phase 1.1: Registration approval, password policy & rate limiting', () => {
    let server;
    let baseUrl;
    let adminToken;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const { Users } = cds.entities('contractmanagement');
        await INSERT.into(Users).entries({
            ID: cds.utils.uuid(),
            username: 'p1_admin',
            password: hashPassword('StrongAdmin!2026'),
            email: 'p1_admin@example.com',
            userType_code: 'ADMIN',
            isApproved: true
        });
        const loginRes = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'p1_admin',
            password: 'StrongAdmin!2026'
        });
        assert.strictEqual(loginRes.status, 200);
        adminToken = loginRes.data.token;
    });

    after(() => {
        if (server) server.close();
    });

    it('rejects weak passwords on resetPassword (400) and confirms register is removed (404)', async () => {
        const regGone = await reqJson(baseUrl, 'POST', '/odata/v4/auth/register', {
            username: 'weak_cons',
            password: 'password123',
            email: 'weak_cons@example.com',
            userType: 'CONSULTANT',
            firstName: 'Weak',
            lastName: 'Pass'
        });
        assert.strictEqual(regGone.status, 404);

        const weakReset = await reqJson(baseUrl, 'POST', '/odata/v4/auth/resetPassword', {
            userId: cds.utils.uuid(),
            newPassword: 'short'
        }, { Authorization: `Bearer ${adminToken}` });
        assert.strictEqual(weakReset.status, 400);
    });

    it('blocks unapproved CONSULTANT from logging in until Admin approves', async () => {
        const { Users } = cds.entities('contractmanagement');
        const pendingId = cds.utils.uuid();
        await INSERT.into(Users).entries({
            ID: pendingId,
            username: 'pending_cons',
            password: hashPassword('StrongUser!2026'),
            email: 'pending_cons@example.com',
            userType_code: 'CONSULTANT',
            isApproved: false
        });

        const blockedLogin = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'pending_cons',
            password: 'StrongUser!2026'
        });
        assert.strictEqual(blockedLogin.status, 403);

        // Admin approves the account
        await UPDATE(Users).set({ isApproved: true }).where({ ID: pendingId });

        const okLogin = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'pending_cons',
            password: 'StrongUser!2026'
        });
        assert.strictEqual(okLogin.status, 200);
        assert.ok(okLogin.data.token);
    });

    it('rate-limits repeated login attempts (429)', async () => {
        let saw429 = false;
        for (let i = 0; i < 15; i++) {
            const r = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
                username: 'rl_user',
                password: 'WrongPassword!1'
            });
            if (r.status === 429) {
                saw429 = true;
                break;
            }
        }
        assert.strictEqual(saw429, true, 'Expected 429 Too Many Requests on repeated failed logins');
    });

    it('rate-limits repeated forgotPassword attempts (429)', async () => {
        let saw429 = false;
        for (let i = 0; i < 15; i++) {
            const r = await reqJson(baseUrl, 'POST', '/odata/v4/auth/forgotPassword', {
                email: `rl_fp_${i}@example.com`
            });
            if (r.status === 429) {
                saw429 = true;
                break;
            }
        }
        assert.strictEqual(saw429, true, 'Expected 429 Too Many Requests on repeated forgotPassword calls');
    });
});
