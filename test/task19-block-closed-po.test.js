const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { hashPassword } = require('../srv/handlers/auth-helper');

async function reqJson(baseUrl, method, urlPath, body, token) {
    const headers = { 'Content-Type': 'application/json' };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers,
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Task 19: Block invoices against CLOSED POs', () => {
    let server, baseUrl, adminToken, custId, vendId, projId, ccId, ccItemId, closedCpoId, vcId, vciId, closedVpoId, vpoiId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        custId = cds.utils.uuid(); vendId = cds.utils.uuid(); projId = cds.utils.uuid();
        ccId = cds.utils.uuid(); ccItemId = cds.utils.uuid(); closedCpoId = cds.utils.uuid();
        vcId = cds.utils.uuid(); vciId = cds.utils.uuid(); closedVpoId = cds.utils.uuid(); vpoiId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            { ID: custId, bpNumber: 'BP1901', name: 'Cust Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' },
            { ID: vendId, bpNumber: 'BP1902', name: 'Vend Co', roleType_code: 'VENDOR', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1901', name: 'PO Close Proj', customer_ID: custId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC1901', description: 'CC', customer_ID: custId, project_ID: projId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 50000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: ccItemId, itemNumber: '10', description: 'CCI', billingModel: 'TIME_MATERIAL',
            targetValue: 50000, currency_code: 'USD', contract_ID: ccId
        });
        await INSERT.into(db.CustomerPOs).entries({
            ID: closedCpoId, poNumber: 'CPO1901', date: '2026-01-10', customerContract_ID: ccId, status_code: 'CLOSED'
        });
        await INSERT.into(db.VendorContracts).entries({
            ID: vcId, contractNumber: 'VC1901', description: 'VC', vendor_ID: vendId,
            startDate: '2026-01-01', endDate: '2026-12-31', valueLimit: 50000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.VendorContractItems).entries({
            ID: vciId, itemNumber: '10', description: 'VCI', targetValue: 50000, currency_code: 'USD', contract_ID: vcId
        });
        await INSERT.into(db.VendorPOs).entries({
            ID: closedVpoId, poNumber: 'VPO1901', date: '2026-01-10', vendorContract_ID: vcId, status_code: 'CLOSED'
        });
        await INSERT.into(db.VendorPOItems).entries({
            ID: vpoiId, itemNumber: '10', orderedAmount: 50000, currency_code: 'USD', poType_code: 'STANDARD',
            project_ID: projId, vendorContractItem_ID: vciId, po_ID: closedVpoId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't19_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't19_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('blocks CustomerInvoice against CLOSED CustomerPO (400)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: custId, project_ID: projId, customerContract_ID: ccId, customerPO_ID: closedCpoId,
            totalAmount: 1000, currency_code: 'USD', dueDate: '2026-06-01', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Line', quantity: 10, rate: 100, amount: 1000, project_ID: projId, customerContractItem_ID: ccItemId }]
        }, adminToken);
        assert.strictEqual(res.status, 400);
        assert.match(res.data?.error?.message || '', /CLOSED/i);
    });

    it('blocks VendorInvoice against CLOSED VendorPO (400)', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/VendorInvoices', {
            vendorInvoiceRef: 'CLOSED-REF-1',
            vendor_ID: vendId, vendorContract_ID: vcId, vendorPO_ID: closedVpoId,
            totalAmount: 1000, currency_code: 'USD', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Line', amount: 1000, vendorPOItem_ID: vpoiId }]
        }, adminToken);
        assert.strictEqual(res.status, 400);
        assert.match(res.data?.error?.message || '', /CLOSED/i);
    });
});
