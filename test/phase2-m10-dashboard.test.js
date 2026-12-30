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

test('Phase 2 M10: Dashboard per-currency totals and error surfacing', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const { Users, BusinessPartners, CustomerContracts, CustomerInvoices } = cds.entities('contractmanagement');
        await INSERT.into(Users).entries({
            ID: cds.utils.uuid(), username: 'm10.admin', email: 'm10.admin@test.local',
            password: hashPassword('AdminPass!123'), userType_code: 'ADMIN', isApproved: true
        });

        const loginRes = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'm10.admin', password: 'AdminPass!123'
        });
        assert.equal(loginRes.status, 200, loginRes.text);
        const setCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
        const adminCookie = setCookies.map(c => c.split(';')[0]).join('; ');

        await t.test('includes non-base currencies in currencyBreakdown instead of dropping them', async () => {
            const custId = cds.utils.uuid();
            await INSERT.into(BusinessPartners).entries({
                ID: custId, bpNumber: 'BP-M10', name: 'M10 Multi-Currency Cust',
                roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
            });

            await INSERT.into(CustomerContracts).entries([
                {
                    ID: cds.utils.uuid(), contractNumber: 'CC-M10-INR', title: 'M10 INR Contract',
                    customer_ID: custId, status_code: 'ACTIVE', totalValue: 10000, currency_code: 'INR'
                },
                {
                    ID: cds.utils.uuid(), contractNumber: 'CC-M10-USD', title: 'M10 USD Contract',
                    customer_ID: custId, status_code: 'ACTIVE', totalValue: 2500, currency_code: 'USD'
                }
            ]);

            await INSERT.into(CustomerInvoices).entries([
                {
                    ID: cds.utils.uuid(), invoiceNumber: 'CINV-M10-USD',
                    customer_ID: custId, status_code: 'SENT',
                    invoiceDate: '2026-04-01', dueDate: '2026-04-30',
                    subtotal: 1200, taxAmount: 0, totalAmount: 1200, currency_code: 'USD'
                }
            ]);

            const res = await reqJson(baseUrl, 'GET', '/odata/v4/analytics/DashboardOverview', undefined, {
                Cookie: adminCookie
            });
            assert.equal(res.status, 200, res.text);
            const row = res.json.value[0];
            assert.ok(row.currencyBreakdown, 'DashboardOverview must include currencyBreakdown');
            const breakdown = JSON.parse(row.currencyBreakdown);
            assert.equal(Number(breakdown.customerContracts.USD), 2500, 'USD contract total must be preserved');
            assert.ok(Number(breakdown.customerContracts.INR) >= 10000, 'INR contract total must be preserved');
            assert.equal(Number(breakdown.customerInvoices.USD), 1200, 'USD invoice total must be preserved');
        });

        await t.test('surfaces DB errors instead of silently returning zeros', async () => {
            const origRun = cds.db.run.bind(cds.db);
            cds.db.run = async (query, ...rest) => {
                const target = query?.SELECT?.from?.ref?.[0];
                if (typeof target === 'string' && target.includes('CustomerContracts')) {
                    throw new Error('Simulated DB failure');
                }
                return origRun(query, ...rest);
            };
            try {
                const res = await reqJson(baseUrl, 'GET', '/odata/v4/analytics/DashboardOverview', undefined, {
                    Cookie: adminCookie
                });
                assert.ok(res.status >= 500, `Expected 5xx error when DB fails, got ${res.status}: ${res.text}`);
            } finally {
                cds.db.run = origRun;
            }
        });
    } finally {
        if (server && server.close) server.close();
    }
});
