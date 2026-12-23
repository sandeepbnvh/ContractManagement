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

describe('Task 3: One-time create-admin command & legacy isApproved compatibility', () => {
    let server;
    let baseUrl;
    let createFirstAdmin;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        ({ createFirstAdmin } = require('../scripts/create-admin'));
    });

    after(() => { if (server) server.close(); });

    it('rejects creating admin without a password (no default password)', async () => {
        await assert.rejects(
            () => createFirstAdmin({ username: 'boot_admin', email: 'a@t.com', password: '' }),
            /password/i
        );
    });

    it('rejects weak password for first admin', async () => {
        await assert.rejects(
            () => createFirstAdmin({ username: 'boot_admin', email: 'a@t.com', password: 'weak' }),
            /10 characters|uppercase|lowercase|digit|special/i
        );
    });

    it('creates the first approved admin with hashed password and refuses a second run', async () => {
        const res = await createFirstAdmin({
            username: 'boot_admin',
            email: 'boot@t.com',
            password: 'StrongBootPassword!2026'
        });
        assert.strictEqual(res.username, 'boot_admin');
        assert.strictEqual(res.userType_code, 'ADMIN');
        assert.strictEqual(res.isApproved, true);

        const { Users } = cds.entities('contractmanagement');
        const row = await SELECT.one.from(Users).where({ username: 'boot_admin' });
        assert.ok(row.password.startsWith('scrypt$'), 'Password must be hashed');

        // Login succeeds
        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'boot_admin',
            password: 'StrongBootPassword!2026'
        });
        assert.strictEqual(login.status, 200);
        assert.strictEqual(login.data.userType, 'ADMIN');

        // Second run must be refused
        await assert.rejects(
            () => createFirstAdmin({
                username: 'second_admin',
                email: 'boot2@t.com',
                password: 'StrongBootPassword!2026'
            }),
            /already exists/i
        );
    });

    it('does not lock out legacy users whose isApproved is null', async () => {
        const { Users } = cds.entities('contractmanagement');
        await INSERT.into(Users).entries({
            ID: cds.utils.uuid(),
            username: 'legacy_user',
            password: hashPassword('LegacyPass!2026'),
            email: 'legacy@t.com',
            userType_code: 'ADMIN',
            isApproved: null
        });
        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'legacy_user',
            password: 'LegacyPass!2026'
        });
        assert.strictEqual(login.status, 200, 'Legacy user with isApproved=null must still log in');
    });
});
