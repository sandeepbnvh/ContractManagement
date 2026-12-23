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

describe('Task 18: Vendor invoice approve, pay, duplicate vendorInvoiceRef rejection', () => {
    let server, baseUrl, adminToken, vendorId, vcId, vpoId, vpoiId, viId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        vendorId = cds.utils.uuid();
        const projId = cds.utils.uuid();
        vcId = cds.utils.uuid();
        const vciId = cds.utils.uuid();
        vpoId = cds.utils.uuid();
        vpoiId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries({
            ID: vendorId, bpNumber: 'BP1801', name: 'Vend Co', roleType_code: 'VENDOR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.Projects).entries({
            ID: projId, projectCode: 'PRJ1801', name: 'Vend Proj', customer_ID: vendorId,
            startDate: '2026-01-01', endDate: '2026-12-31', status_code: 'ACTIVE'
        });
        await INSERT.into(db.VendorContracts).entries({
            ID: vcId, contractNumber: 'VC1801', description: 'VC', vendor_ID: vendorId,
            startDate: '2026-01-01', endDate: '2026-12-31', valueLimit: 50000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.VendorContractItems).entries({
            ID: vciId, itemNumber: '10', description: 'VCI', targetValue: 50000, currency_code: 'USD', contract_ID: vcId
        });
        await INSERT.into(db.VendorPOs).entries({
            ID: vpoId, poNumber: 'VPO1801', date: '2026-01-15', vendorContract_ID: vcId, status_code: 'APPROVED'
        });
        await INSERT.into(db.VendorPOItems).entries({
            ID: vpoiId, itemNumber: '10', orderedAmount: 50000, currency_code: 'USD', poType_code: 'STANDARD',
            project_ID: projId, vendorContractItem_ID: vciId, po_ID: vpoId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't18_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't18_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('rejects duplicate vendorInvoiceRef from the same vendor and supports approve -> pay', async () => {
        const inv1 = await reqJson(baseUrl, 'POST', '/odata/v4/billing/VendorInvoices', {
            vendorInvoiceRef: 'VEND-REF-999',
            vendor_ID: vendorId, vendorContract_ID: vcId, vendorPO_ID: vpoId,
            totalAmount: 2000, currency_code: 'USD', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Line 1', amount: 2000, vendorPOItem_ID: vpoiId }]
        }, adminToken);
        assert.strictEqual(inv1.status, 201, `inv1 failed: ${JSON.stringify(inv1.data)}`);
        viId = inv1.data.ID;

        const dup = await reqJson(baseUrl, 'POST', '/odata/v4/billing/VendorInvoices', {
            vendorInvoiceRef: 'VEND-REF-999',
            vendor_ID: vendorId, vendorContract_ID: vcId, vendorPO_ID: vpoId,
            totalAmount: 1000, currency_code: 'USD', IsActiveEntity: true,
            items: [{ itemNumber: '10', description: 'Dup line', amount: 1000, vendorPOItem_ID: vpoiId }]
        }, adminToken);
        assert.strictEqual(dup.status, 409, `Duplicate vendorInvoiceRef must be rejected with 409, got ${dup.status}`);

        const app = await reqJson(baseUrl, 'POST', `/odata/v4/billing/VendorInvoices(ID=${viId},IsActiveEntity=true)/BillingService.approve`, { reason: 'Matched to PO' }, adminToken);
        assert.strictEqual(app.status, 200);
        assert.strictEqual(app.data.status_code, 'APPROVED');

        const paid = await reqJson(baseUrl, 'POST', `/odata/v4/billing/VendorInvoices(ID=${viId},IsActiveEntity=true)/BillingService.pay`, { reason: 'ACH sent' }, adminToken);
        assert.strictEqual(paid.status, 200);
        assert.strictEqual(paid.data.status_code, 'PAID');
        assert.strictEqual(Number(paid.data.paidAmount), 2000);
    });
});
