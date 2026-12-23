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

describe('Task 2: Login rate limit immune to spoofed X-Forwarded-For & per-username limit', () => {
    let server;
    let baseUrl;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'target_victim', password: hashPassword('StrongPass!2026'),
            email: 'tv@t.com', userType_code: 'ADMIN', isApproved: true
        });
    });

    after(() => { if (server) server.close(); });

    it('cannot bypass login rate limit by rotating X-Forwarded-For headers', async () => {
        let saw429 = false;
        for (let i = 0; i < 15; i++) {
            const r = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login',
                { username: 'target_victim', password: `WrongPass!${i}` },
                { 'X-Forwarded-For': `10.0.0.${i + 1}` }
            );
            if (r.status === 429) {
                saw429 = true;
                break;
            }
        }
        assert.strictEqual(saw429, true, 'Expected 429 even when X-Forwarded-For is spoofed on every request');
    });
});
