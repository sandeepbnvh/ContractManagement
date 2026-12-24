const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';

describe('Pilot Task 12: Health check endpoint', () => {
    let server, baseUrl;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        const customServer = require('../srv/server');
        server = await customServer({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
    });

    after(() => { if (server) server.close(); });

    it('GET /healthz returns 200 with status ok and db connected (no secrets exposed)', async () => {
        const res = await fetch(`${baseUrl}/healthz`);
        assert.strictEqual(res.status, 200);
        const body = await res.json();
        assert.strictEqual(body.status, 'ok');
        assert.strictEqual(body.db, 'ok');
        const txt = JSON.stringify(body);
        assert.ok(!txt.includes('JWT_SECRET') && !txt.includes('password'), 'Must not leak secrets');
    });
});
