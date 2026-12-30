'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');
const { getBusinessDate } = require('../srv/handlers/daily-jobs');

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

test('Phase 2 M11: expiry and overdue actions share daily-jobs logic using BUSINESS_TIMEZONE', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    const origTz = process.env.BUSINESS_TIMEZONE;
    try {
        const { Users, BusinessPartners, CustomerContracts, CustomerInvoices } = cds.entities('contractmanagement');
        await INSERT.into(Users).entries({
            ID: cds.utils.uuid(), username: 'm11.admin', email: 'm11.admin@test.local',
            password: hashPassword('AdminPass!123'), userType_code: 'ADMIN', isApproved: true
        });

        const loginRes = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'm11.admin', password: 'AdminPass!123'
        });
        assert.equal(loginRes.status, 200, loginRes.text);
        const setCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
        const adminCookie = setCookies.map(c => c.split(';')[0]).join('; ');
        const xsrfCookie = setCookies.find(c => c.startsWith('XSRF-TOKEN='));
        const xsrfToken = xsrfCookie ? decodeURIComponent(xsrfCookie.split(';')[0].split('=')[1]) : '';
        const authH = { Cookie: adminCookie, 'X-CSRF-Token': xsrfToken };

        const utcToday = new Date().toISOString().slice(0, 10);
        const tzWest = 'Etc/GMT+12';
        const tzEast = 'Pacific/Kiritimati';
        const tz = getBusinessDate(tzWest) !== utcToday ? tzWest : tzEast;
        const tzToday = getBusinessDate(tz);
        assert.notEqual(tzToday, utcToday, 'Selected timezone must differ from UTC date for this test');
        process.env.BUSINESS_TIMEZONE = tz;

        const custId = cds.utils.uuid();
        await INSERT.into(BusinessPartners).entries({
            ID: custId, bpNumber: 'BP-M11', name: 'M11 Timezone Cust',
            roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });

        const ccId = cds.utils.uuid();
        const invId = cds.utils.uuid();
        // If tzToday < utcToday (tzWest), date = tzToday (< utcToday, so UTC wrongly expires it; tzToday must NOT).
        // If tzToday > utcToday (tzEast), date = utcToday (< tzToday, so UTC fails to expire it; tzToday MUST).
        const boundaryDate = tzToday < utcToday ? tzToday : utcToday;
        const expectChanged = tzToday > utcToday;

        await INSERT.into(CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-M11-TZ', title: 'M11 TZ Contract',
            customer_ID: custId, status_code: 'ACTIVE', totalValue: 10000, currency_code: 'INR',
            startDate: '2025-01-01', endDate: boundaryDate
        });

        await INSERT.into(CustomerInvoices).entries({
            ID: invId, invoiceNumber: 'CINV-M11-TZ',
            customer_ID: custId, status_code: 'SENT',
            invoiceDate: '2025-01-01', dueDate: boundaryDate,
            subtotal: 1000, taxAmount: 0, totalAmount: 1000, currency_code: 'INR'
        });

        await t.test('expireOverdueContracts respects BUSINESS_TIMEZONE', async () => {
            const res = await reqJson(baseUrl, 'POST', '/odata/v4/contracts/expireOverdueContracts', {}, authH);
            assert.equal(res.status, 200, res.text);
            const row = await SELECT.one.from(CustomerContracts).columns('status_code').where({ ID: ccId });
            assert.equal(
                row.status_code,
                expectChanged ? 'EXPIRED' : 'ACTIVE',
                `Contract with endDate=${boundaryDate} in tz=${tz} (tzToday=${tzToday}) had wrong status`
            );
        });

        await t.test('markOverdueInvoices respects BUSINESS_TIMEZONE', async () => {
            const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/markOverdueInvoices', {}, authH);
            assert.equal(res.status, 200, res.text);
            const row = await SELECT.one.from(CustomerInvoices).columns('status_code').where({ ID: invId });
            assert.equal(
                row.status_code,
                expectChanged ? 'OVERDUE' : 'SENT',
                `Invoice with dueDate=${boundaryDate} in tz=${tz} (tzToday=${tzToday}) had wrong status`
            );
        });
    } finally {
        if (origTz === undefined) delete process.env.BUSINESS_TIMEZONE;
        else process.env.BUSINESS_TIMEZONE = origTz;
        if (server && server.close) server.close();
    }
});
