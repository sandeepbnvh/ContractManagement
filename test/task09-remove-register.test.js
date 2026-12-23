const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';

describe('Task 9: Public registration removed (action and UI link)', () => {
    let server, baseUrl;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(() => { if (server) server.close(); });

    it('POST /odata/v4/auth/register no longer exists (404)', async () => {
        const res = await fetch(`${baseUrl}/odata/v4/auth/register`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 'x', password: 'StrongPassword!1', email: 'x@t.com', userType: 'CONSULTANT' })
        });
        assert.strictEqual(res.status, 404, 'Public register action must be removed');
    });

    it('Login view does not contain a link to public registration', () => {
        const loginView = fs.readFileSync(
            path.resolve(__dirname, '../app/contractmanagement_ui/webapp/view/Login.view.xml'),
            'utf8'
        );
        assert.ok(!/Registrationform|onNavigateToRegister|Create account/i.test(loginView),
            'Login view must not expose public registration link');
    });
});
