const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
process.env.APP_URL = 'https://pilot.example.com';
const { hashPassword } = require('../srv/handlers/auth-helper');

async function reqJson(baseUrl, method, urlPath, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method, headers, body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Pilot Task 1: Set Password & Reset Password screens and expired/used link messages', () => {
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
            { ID: consId, employeeId: 'EMP0101', firstName: 'Amy', lastName: 'Set', fullName: 'EMP0101 - Amy Set', email: 'amy@p.com', billingType: 'HOURLY', status_code: 'ACTIVE' },
            { ID: cons2Id, employeeId: 'EMP0102', firstName: 'Ben', lastName: 'Exp', fullName: 'EMP0102 - Ben Exp', email: 'ben@p.com', billingType: 'HOURLY', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'p1_admin', password: hashPassword('StrongPass!2026'),
            email: 'admin@p.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'p1_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('has SetPassword and ResetPassword views, controllers, and unauthenticated routes matching emailed links', () => {
        const uiRoot = path.resolve(__dirname, '../app/contractmanagement_ui/webapp');
        assert.ok(fs.existsSync(path.join(uiRoot, 'view/SetPassword.view.xml')), 'SetPassword.view.xml must exist');
        assert.ok(fs.existsSync(path.join(uiRoot, 'controller/SetPassword.controller.js')), 'SetPassword.controller.js must exist');
        assert.ok(fs.existsSync(path.join(uiRoot, 'view/ResetPassword.view.xml')), 'ResetPassword.view.xml must exist');
        assert.ok(fs.existsSync(path.join(uiRoot, 'controller/ResetPassword.controller.js')), 'ResetPassword.controller.js must exist');

        const manifest = JSON.parse(fs.readFileSync(path.join(uiRoot, 'manifest.json'), 'utf8'));
        const routes = manifest['sap.ui5'].routing.routes;
        assert.ok(routes.some(r => r.name === 'SetPassword' && r.pattern.startsWith('set-password')), 'SetPassword route must match /#/set-password?token=...');
        assert.ok(routes.some(r => r.name === 'ResetPassword' && r.pattern.startsWith('reset-password')), 'ResetPassword route must match /#/reset-password?token=...');

        const appCtrl = fs.readFileSync(path.join(uiRoot, 'controller/App.controller.js'), 'utf8');
        assert.ok(appCtrl.includes('"SetPassword"') && appCtrl.includes('"ResetPassword"'), 'App.controller must allow unauthenticated access to SetPassword/ResetPassword');
    });

    it('returns distinct expired vs already-used/invalid messages for invite links', async () => {
        const inv = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', { entityType: 'CONSULTANT', recordId: consId }, adminToken);
        const tok = new URL(inv.data.inviteLink.replace('/#/', '/')).searchParams.get('token');

        // Use once -> succeeds
        const ok = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: tok, newPassword: 'ValidPassword!123' });
        assert.strictEqual(ok.status, 200);

        // Reuse -> clearly states invalid or already used
        const reused = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: tok, newPassword: 'ValidPassword!456' });
        assert.strictEqual(reused.status, 400);
        assert.match(reused.data?.error?.message || '', /already been used|invalid/i);

        // Expired link -> clearly states expired
        const inv2 = await reqJson(baseUrl, 'POST', '/odata/v4/auth/inviteUser', { entityType: 'CONSULTANT', recordId: cons2Id }, adminToken);
        const tok2 = new URL(inv2.data.inviteLink.replace('/#/', '/')).searchParams.get('token');
        const { Users } = cds.entities('contractmanagement');
        await UPDATE(Users).set({ inviteTokenExpires: new Date(Date.now() - 60000).toISOString() }).where({ ID: inv2.data.userId });

        const exp = await reqJson(baseUrl, 'POST', '/odata/v4/auth/acceptInvite', { token: tok2, newPassword: 'ValidPassword!456' });
        assert.strictEqual(exp.status, 400);
        assert.match(exp.data?.error?.message || '', /expired/i);
    });
});
