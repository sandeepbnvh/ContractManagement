'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');
const { sendExpiryRemindersJob, getBusinessDate } = require('../srv/handlers/daily-jobs');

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

test('Phase 2 M9 & M11 confirmed rules: Indian FY invoice numbering on issue + dual reminder recipients', async (t) => {
    process.chdir(path.resolve(__dirname, '..'));
    cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
    require('../srv/server');
    const server = await cds.server({ port: 0 });
    await cds.deploy(['db', 'srv']).to(cds.db);
    const baseUrl = `http://127.0.0.1:${server.address().port}`;

    try {
        const { Users, BusinessPartners, CustomerContracts, CustomerContractItems } = cds.entities('contractmanagement');
        await INSERT.into(Users).entries({
            ID: cds.utils.uuid(), username: 'm9m11.admin', email: 'internal.admin@test.local',
            password: hashPassword('AdminPass!123'), userType_code: 'ADMIN', isApproved: true
        });

        const loginRes = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', {
            username: 'm9m11.admin', password: 'AdminPass!123'
        });
        assert.equal(loginRes.status, 200, loginRes.text);
        const setCookies = loginRes.headers.getSetCookie ? loginRes.headers.getSetCookie() : [];
        const adminCookie = setCookies.map(c => c.split(';')[0]).join('; ');
        const xsrfCookie = setCookies.find(c => c.startsWith('XSRF-TOKEN='));
        const xsrfToken = xsrfCookie ? decodeURIComponent(xsrfCookie.split(';')[0].split('=')[1]) : '';
        const authH = { Cookie: adminCookie, 'X-CSRF-Token': xsrfToken };

        const custId = cds.utils.uuid();
        await INSERT.into(BusinessPartners).entries({
            ID: custId, bpNumber: 'BP-M9M11', name: 'M9 Customer',
            email: 'customer.contact@test.local',
            roleType_code: 'CUSTOMER', status_code: 'ACTIVE', gstRegistrationType: 'UNREGISTERED'
        });

        await t.test('M9: draft invoice has no number; sendInvoice assigns Indian FY number without draft gaps', async () => {
            const ccId = cds.utils.uuid();
            const ccItemId = cds.utils.uuid();
            await INSERT.into(CustomerContracts).entries({
                ID: ccId, contractNumber: 'CC-M9-01', title: 'M9 Contract',
                customer_ID: custId, status_code: 'ACTIVE', totalValue: 100000, currency_code: 'INR',
                startDate: '2026-04-01', endDate: '2027-03-31'
            });
            await INSERT.into(CustomerContractItems).entries({
                ID: ccItemId, contract_ID: ccId, itemNumber: '10',
                description: 'Consulting', billingModel: 'FIXED_FEE', targetValue: 100000, currency_code: 'INR'
            });

            const d1 = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: custId,
                customerContract_ID: ccId,
                billingPeriodEnd: '2026-04-15',
                dueDate: '2026-05-15',
                currency_code: 'INR',
                totalAmount: 1000,
                items: [{ customerContractItem_ID: ccItemId, description: 'Item 1', quantity: 1, rate: 1000 }]
            }, authH);
            assert.equal(d1.status, 201, d1.text);
            assert.equal(d1.json.invoiceNumber || null, null, 'Draft invoice must not consume an invoice number');

            // Create and delete a draft — must NOT leave a gap
            const dDraft = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: custId,
                customerContract_ID: ccId,
                billingPeriodEnd: '2026-04-16',
                dueDate: '2026-05-16',
                currency_code: 'INR',
                totalAmount: 500,
                items: [{ customerContractItem_ID: ccItemId, description: 'Abandoned Draft', quantity: 1, rate: 500 }]
            }, authH);
            assert.equal(dDraft.status, 201, dDraft.text);
            await reqJson(baseUrl, 'DELETE', `/odata/v4/billing/CustomerInvoices(${dDraft.json.ID})`, undefined, authH);

            // Issue first invoice
            const s1 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${d1.json.ID})/sendInvoice`, {}, authH);
            assert.equal(s1.status, 200, s1.text);
            assert.equal(s1.json.invoiceNumber, 'CINV26270001');

            // Create and issue second invoice -> must be CINV26270002 (no gap from deleted draft)
            const d2 = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: custId,
                customerContract_ID: ccId,
                billingPeriodEnd: '2026-04-20',
                dueDate: '2026-05-20',
                currency_code: 'INR',
                totalAmount: 2000,
                items: [{ customerContractItem_ID: ccItemId, description: 'Item 2', quantity: 1, rate: 2000 }]
            }, authH);
            assert.equal(d2.status, 201, d2.text);
            const s2 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${d2.json.ID})/sendInvoice`, {}, authH);
            assert.equal(s2.status, 200, s2.text);
            assert.equal(s2.json.invoiceNumber, 'CINV26270002');
        });

        await t.test('M11: contract expiry reminders email both internal Admins and customer/vendor contact', async () => {
            const today = getBusinessDate(process.env.BUSINESS_TIMEZONE || 'UTC');
            const endDt = new Date(`${today}T00:00:00Z`);
            endDt.setUTCDate(endDt.getUTCDate() + 5);
            const endDate = endDt.toISOString().slice(0, 10);

            await INSERT.into(CustomerContracts).entries({
                ID: cds.utils.uuid(),
                contractNumber: 'CC-M11-DUAL',
                title: 'Expiring Dual Notify Contract',
                customer_ID: custId,
                status_code: 'ACTIVE',
                totalValue: 50000,
                currency_code: 'INR',
                startDate: '2026-01-01',
                endDate
            });

            const sentToList = [];
            await sendExpiryRemindersJob({
                emailSender: async ({ to }) => { sentToList.push(to); }
            });

            const joined = sentToList.join(',');
            assert.ok(joined.includes('internal.admin@test.local'), `Expected internal admin email in recipients, got: ${joined}`);
            assert.ok(joined.includes('customer.contact@test.local'), `Expected customer email in recipients, got: ${joined}`);
        });
    } finally {
        if (server && server.close) server.close();
    }
});
