'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

function parseSetCookies(res) {
    const raw = typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
    const map = {};
    for (const entry of raw) {
        const parts = entry.split(';').map(s => s.trim());
        const [nv, ...attrs] = parts;
        const eq = nv.indexOf('=');
        if (eq > 0) {
            const name = nv.slice(0, eq);
            const value = nv.slice(eq + 1);
            map[name] = { value, raw: entry, attrs: attrs.map(a => a.toLowerCase()) };
        }
    }
    return map;
}

describe('Phase 1 S3: HttpOnly/SameSite cookie, CSRF protection, and server-side logout', () => {
    let server;
    let baseUrl;
    let custBpId, vendBpId, consId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        require('../srv/server');
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;

        const db = cds.entities('contractmanagement');
        custBpId = cds.utils.uuid();
        vendBpId = cds.utils.uuid();
        consId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries([
            { ID: custBpId, bpNumber: 'CUST-S3', name: 'Cust S3', roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' },
            { ID: vendBpId, bpNumber: 'VEND-S3', name: 'Vend S3', roleType_code: 'VENDOR', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED' }
        ]);
        await INSERT.into(db.Consultants).entries({
            ID: consId, employeeId: 'EMP-S3', firstName: 'S3', lastName: 'Cons',
            email: 's3cons@test.local', billingType: 'HOURLY', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Users).entries([
            { ID: cds.utils.uuid(), username: 's3_admin', password: hashPassword('StrongAdmin!2026'), email: 'a@t.local', userType_code: 'ADMIN', isApproved: true },
            { ID: cds.utils.uuid(), username: 's3_cons', password: hashPassword('StrongCons!2026'), email: 'c@t.local', userType_code: 'CONSULTANT', consultant_ID: consId, isApproved: true },
            { ID: cds.utils.uuid(), username: 's3_cust', password: hashPassword('StrongCust!2026'), email: 'cu@t.local', userType_code: 'PARTNER', businessPartner_ID: custBpId, isApproved: true },
            { ID: cds.utils.uuid(), username: 's3_vend', password: hashPassword('StrongVend!2026'), email: 'v@t.local', userType_code: 'PARTNER', businessPartner_ID: vendBpId, isApproved: true }
        ]);
    });

    after(() => {
        if (server) server.close();
    });

    it('S3: login sets HttpOnly SameSite jwt_token cookie and XSRF-TOKEN cookie, enforces CSRF on cookie writes, and revokes token on logout', async () => {
        for (const [user, pass, getPath, refType, refId] of [
            ['s3_admin', 'StrongAdmin!2026', '/odata/v4/master-data/BusinessPartners', 'Consultant', consId],
            ['s3_cons', 'StrongCons!2026', '/odata/v4/master-data/Consultants', 'Consultant', consId],
            ['s3_cust', 'StrongCust!2026', '/odata/v4/master-data/BusinessPartners', 'BusinessPartner', custBpId],
            ['s3_vend', 'StrongVend!2026', '/odata/v4/master-data/BusinessPartners', 'BusinessPartner', vendBpId]
        ]) {
            const loginRes = await fetch(`${baseUrl}/odata/v4/auth/login`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: user, password: pass })
            });
            assert.strictEqual(loginRes.status, 200);
            const cookies = parseSetCookies(loginRes);
            assert.ok(cookies.jwt_token, `Expected Set-Cookie jwt_token for ${user}`);
            assert.ok(cookies.jwt_token.attrs.includes('httponly'), `jwt_token must be HttpOnly for ${user}`);
            assert.ok(cookies.jwt_token.attrs.some(a => a.startsWith('samesite=')), `jwt_token must set SameSite for ${user}`);
            assert.ok(cookies['XSRF-TOKEN'] && cookies['XSRF-TOKEN'].value, `Expected XSRF-TOKEN cookie for ${user}`);

            const cookieHeader = `jwt_token=${cookies.jwt_token.value}; XSRF-TOKEN=${cookies['XSRF-TOKEN'].value}`;

            // Cookie-authenticated GET works
            const getRes = await fetch(`${baseUrl}${getPath}`, {
                headers: { Cookie: cookieHeader }
            });
            assert.strictEqual(getRes.status, 200);

            // Cookie-authenticated POST without CSRF token is rejected with 403
            const noCsrf = await fetch(`${baseUrl}/odata/v4/collaboration/Notes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
                body: JSON.stringify({ refType, refId, content: 'no csrf' })
            });
            assert.strictEqual(noCsrf.status, 403, `Expected 403 without CSRF token for ${user}, got ${noCsrf.status}`);

            // Cookie-authenticated POST with mismatched CSRF token is rejected with 403
            const badCsrf = await fetch(`${baseUrl}/odata/v4/collaboration/Notes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Cookie: cookieHeader, 'X-CSRF-Token': 'wrong-token' },
                body: JSON.stringify({ refType, refId, content: 'bad csrf' })
            });
            assert.strictEqual(badCsrf.status, 403);

            // Cookie-authenticated POST with valid CSRF token succeeds
            const okCsrf = await fetch(`${baseUrl}/odata/v4/collaboration/Notes`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Cookie: cookieHeader, 'X-CSRF-Token': cookies['XSRF-TOKEN'].value },
                body: JSON.stringify({ refType, refId, content: 'valid csrf' })
            });
            assert.strictEqual(okCsrf.status, 201, `Expected 201 with valid CSRF for ${user}, got ${okCsrf.status}`);

            // Server-side logout revokes session and clears cookies
            const logoutRes = await fetch(`${baseUrl}/odata/v4/auth/logout`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Cookie: cookieHeader, 'X-CSRF-Token': cookies['XSRF-TOKEN'].value },
                body: '{}'
            });
            assert.strictEqual(logoutRes.status, 200, `Expected 200 on logout for ${user}, got ${logoutRes.status}`);
            const outCookies = parseSetCookies(logoutRes);
            assert.ok(outCookies.jwt_token && outCookies.jwt_token.value === '', 'Expected jwt_token cookie cleared');

            // Replaying old cookie after logout fails with 401
            const replayRes = await fetch(`${baseUrl}${getPath}`, {
                headers: { Cookie: cookieHeader }
            });
            assert.strictEqual(replayRes.status, 401, `Expected 401 after logout for ${user}, got ${replayRes.status}`);
        }
    });
});
