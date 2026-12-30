'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

describe('Phase 1 S4: Admin resetPassword revokes existing sessions via passwordChangedAt', () => {
    let server;
    let baseUrl;
    let adminToken;
    const users = [];

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        const custBpId = cds.utils.uuid();
        const vendBpId = cds.utils.uuid();
        const consId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries([
            { ID: custBpId, bpNumber: 'CUST-S4', name: 'Cust S4', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendBpId, bpNumber: 'VEND-S4', name: 'Vend S4', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-S4', firstName: 'S4', lastName: 'Cons',
            email: 's4cons@test.local', billingType: 'HOURLY', status_code: 'ACTIVE'
        });

        const adminId = cds.utils.uuid();
        const consUserId = cds.utils.uuid();
        const custUserId = cds.utils.uuid();
        const vendUserId = cds.utils.uuid();

        await INSERT.into(db.Users).entries([
            { ID: adminId, username: 's4_admin', password: hashPassword('StrongAdmin!2026'), email: 'a@t.local', userType_code: 'ADMIN', isApproved: true },
            { ID: consUserId, username: 's4_cons', password: hashPassword('StrongCons!2026'), email: 'c@t.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: custUserId, username: 's4_cust', password: hashPassword('StrongCust!2026'), email: 'cu@t.local', userType_code: 'PARTNER', businessPartner_ID: custBpId, isApproved: true },
            { ID: vendUserId, username: 's4_vend', password: hashPassword('StrongVend!2026'), email: 'v@t.local', userType_code: 'PARTNER', businessPartner_ID: vendBpId, isApproved: true }
        ]);

        users.push(
            { id: consUserId, username: 's4_cons', oldPass: 'StrongCons!2026', newPass: 'NewConsPass!2026', checkPath: '/odata/v4/master-data/Consultants' },
            { id: custUserId, username: 's4_cust', oldPass: 'StrongCust!2026', newPass: 'NewCustPass!2026', checkPath: '/odata/v4/master-data/BusinessPartners' },
            { id: vendUserId, username: 's4_vend', oldPass: 'StrongVend!2026', newPass: 'NewVendPass!2026', checkPath: '/odata/v4/master-data/BusinessPartners' }
        );

        const loginRes = await fetch(`${baseUrl}/odata/v4/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ username: 's4_admin', password: 'StrongAdmin!2026' })
        });
        adminToken = (await loginRes.json()).token;
    });

    after(() => {
        if (server) server.close();
    });

    it('S4: invalidates prior JWTs immediately when Admin calls resetPassword', async () => {
        for (const u of users) {
            const loginRes = await fetch(`${baseUrl}/odata/v4/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: u.username, password: u.oldPass })
            });
            assert.strictEqual(loginRes.status, 200);
            const oldToken = (await loginRes.json()).token;

            const beforeReset = await fetch(`${baseUrl}${u.checkPath}`, {
                headers: { Authorization: `Bearer ${oldToken}` }
            });
            assert.strictEqual(beforeReset.status, 200);

            const resetRes = await fetch(`${baseUrl}/odata/v4/auth/resetPassword`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
                body: JSON.stringify({ userId: u.id, newPassword: u.newPass })
            });
            assert.strictEqual(resetRes.status, 200);

            const afterReset = await fetch(`${baseUrl}${u.checkPath}`, {
                headers: { Authorization: `Bearer ${oldToken}` }
            });
            assert.strictEqual(afterReset.status, 401, `Old token for ${u.username} must be rejected after resetPassword, got ${afterReset.status}`);

            // New login with new password works
            const newLoginRes = await fetch(`${baseUrl}/odata/v4/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: u.username, password: u.newPass })
            });
            assert.strictEqual(newLoginRes.status, 200);
            const newToken = (await newLoginRes.json()).token;
            const withNewToken = await fetch(`${baseUrl}${u.checkPath}`, {
                headers: { Authorization: `Bearer ${newToken}` }
            });
            assert.strictEqual(withNewToken.status, 200);
        }
    });
});
