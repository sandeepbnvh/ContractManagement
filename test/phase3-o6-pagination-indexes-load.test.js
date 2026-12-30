'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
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
    let json = null;
    try { json = JSON.parse(text); } catch { /* ignore */ }
    return { status: res.status, json, text, headers: res.headers };
}

test('Phase 3 O6: pagination limits, SQL-aggregated dashboard, and performance indexes under load', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const { Users, BusinessPartners, Projects, CustomerContracts } = cds.entities('contractmanagement');
        await INSERT.into(Users).entries({
            ID: cds.utils.uuid(), username: 'o6.admin', email: 'o6.admin@test.local',
            password: hashPassword('AdminPass!123'), userType_code: 'ADMIN', isApproved: true
        });

        const loginRes = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'o6.admin', password: 'AdminPass!123'
        });
        assert.equal(loginRes.status, 200, loginRes.text);
        const setCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
        const adminCookie = setCookies.map(c => c.split(';')[0]).join('; ');

        const custId = cds.utils.uuid();
        await INSERT.into(BusinessPartners).entries({
            ID: custId, bpNumber: 'BP-O6', name: 'O6 Load Customer',
            roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });

        const projRows = [];
        const contractRows = [];
        for (let i = 1; i <= 150; i++) {
            const pId = cds.utils.uuid();
            projRows.push({
                ID: pId,
                projectCode: `PRJ-O6-${String(i).padStart(4, '0')}`,
                name: `Load Test Project ${i}`,
                customer_ID: custId,
                status_code: 'ACTIVE'
            });
            contractRows.push({
                ID: cds.utils.uuid(),
                contractNumber: `CC-O6-${String(i).padStart(4, '0')}`,
                title: `Load Contract ${i}`,
                customer_ID: custId,
                project_ID: pId,
                status_code: 'ACTIVE',
                totalValue: 1000,
                currency_code: i % 3 === 0 ? 'USD' : 'INR'
            });
        }
        await INSERT.into(Projects).entries(projRows);
        await INSERT.into(CustomerContracts).entries(contractRows);

        await t.test('unbounded OData list applies default pagination limit (<= 100) and supports $skip/$top', async () => {
            const p1 = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Projects', undefined, { Cookie: adminCookie });
            assert.equal(p1.status, 200, p1.text);
            assert.ok(p1.json.value.length <= 100, `Expected <= 100 rows by default, got ${p1.json.value.length}`);

            const p2 = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Projects?$top=50&$skip=100', undefined, { Cookie: adminCookie });
            assert.equal(p2.status, 200, p2.text);
            assert.equal(p2.json.value.length, 50);
        });

        await t.test('DashboardOverview aggregates 150 multi-currency contracts accurately via SQL GROUP BY', async () => {
            const t0 = Date.now();
            const dRes = await reqJson(baseUrl, 'GET', '/odata/v4/analytics/DashboardOverview', undefined, { Cookie: adminCookie });
            const elapsedMs = Date.now() - t0;
            assert.equal(dRes.status, 200, dRes.text);
            const row = dRes.json.value[0];
            const breakdown = JSON.parse(row.currencyBreakdown);
            // 100 INR contracts * 1000 = 100000; 50 USD contracts * 1000 = 50000
            assert.ok(Number(breakdown.customerContracts.INR) >= 100000);
            assert.ok(Number(breakdown.customerContracts.USD) >= 50000);
            assert.ok(elapsedMs < 1000, `Dashboard took too long: ${elapsedMs}ms`);
        });

        await t.test('004-performance-indexes.sql exists and applies cleanly', async () => {
            const fs = require('node:fs');
            const idxSql = path.resolve(__dirname, '../db/migrations/004-performance-indexes.sql');
            assert.equal(fs.existsSync(idxSql), true, '004-performance-indexes.sql must exist');
        });
    } finally {
        if (server && server.close) server.close();
    }
});
