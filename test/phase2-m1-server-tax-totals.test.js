'use strict';

const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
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
    let data = null;
    try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    return { status: res.status, data };
}

describe('Phase 2 M1: Server-side line items, GST, TDS, totals reconciliation, and tax snapshots', () => {
    let server, baseUrl, adminH;
    let custBpId, vendBpId, ccId, cciId, vcId, vpoId, vpoiId;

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
        ccId = cds.utils.uuid();
        cciId = cds.utils.uuid();
        vcId = cds.utils.uuid();
        vpoId = cds.utils.uuid();
        vpoiId = cds.utils.uuid();

        await INSERT.into(db.BusinessPartners).entries([
            {
                ID: custBpId, bpNumber: 'CUST-M1', name: 'Cust M1 Pvt Ltd', legalName: 'Cust M1 Private Limited',
                roleType_code: 'CUSTOMER', status_code: 'ACTIVE',
                gstRegistrationType: 'REGULAR', gstin: '29AABCC1111A1Z5', pan: 'AABCC1111A',
                stateCode: '29', billingAddress: 'Bengaluru, Karnataka'
            },
            {
                ID: vendBpId, bpNumber: 'VEND-M1', name: 'Vend M1 LLP', legalName: 'Vend M1 Consulting LLP',
                roleType_code: 'VENDOR', status_code: 'ACTIVE',
                gstRegistrationType: 'REGULAR', gstin: '29AABCV2222B1Z6', pan: 'AABCV2222B',
                stateCode: '29', billingAddress: 'Mysuru, Karnataka',
                isTdsApplicable: true, defaultTdsSection: '194J', tdsEntityType: 'COMPANY'
            }
        ]);
        const taxCodeId = cds.utils.uuid();
        await INSERT.into(db.TaxCodes).entries({
            ID: taxCodeId, code: 'GST18', name: 'GST 18%', taxability: 'TAXABLE', isActive: true
        });
        await INSERT.into(db.TaxRules).entries({
            ID: cds.utils.uuid(), taxCode_ID: taxCodeId, supplyType: 'INTRA_STATE',
            cgstRate: 9, sgstRate: 9, igstRate: 0, utgstRate: 0, cessRate: 0,
            effectiveFrom: '2025-01-01', isActive: true
        });
        await INSERT.into(db.TdsSections).entries({
            ID: cds.utils.uuid(), sectionCode: '194J', description: 'Professional Services',
            entityType: 'COMPANY', rate: 10, noPanRate: 20,
            singleThreshold: 30000, annualThreshold: 30000,
            effectiveFrom: '2025-01-01', isActive: true
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC-M1', customer_ID: custBpId, totalValue: 500000, currency_code: 'INR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: cciId, contract_ID: ccId, itemNumber: '10', billingModel: 'TIME_MATERIAL', targetValue: 500000, currency_code: 'INR'
        });
        await INSERT.into(db.VendorContracts).entries({
            ID: vcId, contractNumber: 'VC-M1', vendor_ID: vendBpId, valueLimit: 500000, currency_code: 'INR', status_code: 'ACTIVE'
        });
        await INSERT.into(db.VendorPOs).entries({
            ID: vpoId, poNumber: 'VPO-M1', vendorContract_ID: vcId, date: '2026-04-01', status_code: 'APPROVED'
        });
        await INSERT.into(db.VendorPOItems).entries({
            ID: vpoiId, po_ID: vpoId, itemNumber: '10', poType_code: 'TIME_MATERIAL', orderedAmount: 500000, currency_code: 'INR'
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'm1_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'a@t.local', userType_code: 'ADMIN', isApproved: true
        });

        const lr = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'm1_admin', password: 'StrongAdmin!2026' });
        adminH = { Authorization: `Bearer ${lr.data.token}` };
    });

    after(() => {
        if (server) server.close();
    });

    it('M1: rejects tampered totalAmount on CustomerInvoices', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: custBpId,
            customerContract_ID: ccId,
            currency_code: 'INR',
            dueDate: '2026-05-01',
            supplierStateCode: '29',
            placeOfSupplyStateCode: '29',
            totalAmount: 1.00, // Tampered! Line item is 10,000 + 18% GST = 11,800
            items: [{
                itemNumber: '10',
                description: 'Consulting',
                taxCode: 'GST18',
                quantity: 10,
                rate: 1000,
                amount: 10000,
                customerContractItem_ID: cciId
            }]
        }, adminH);
        assert.strictEqual(res.status, 400, `Expected 400 for tampered totalAmount, got ${res.status}`);
    });

    it('M1: computes GST, line amounts, totals, taxSnapshotJson, and e-invoice payload on CustomerInvoices', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
            customer_ID: custBpId,
            customerContract_ID: ccId,
            currency_code: 'INR',
            dueDate: '2026-05-01',
            billingPeriodEnd: '2026-04-30',
            supplierStateCode: '29',
            placeOfSupplyStateCode: '29',
            totalAmount: 11800,
            items: [{
                itemNumber: '10',
                description: 'SAP Consulting',
                taxCode: 'GST18',
                quantity: 10,
                rate: 1000,
                customerContractItem_ID: cciId
            }]
        }, adminH);
        assert.strictEqual(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.data)}`);
        assert.strictEqual(Number(res.data.subtotalAmount), 10000);
        assert.strictEqual(Number(res.data.cgstAmount), 900);
        assert.strictEqual(Number(res.data.sgstAmount), 900);
        assert.strictEqual(Number(res.data.taxAmount), 1800);
        assert.strictEqual(Number(res.data.totalAmount), 11800);
        assert.strictEqual(Number(res.data.outstandingAmount), 11800);
        assert.strictEqual(res.data.partyLegalName, 'Cust M1 Private Limited');
        assert.strictEqual(res.data.partyGstin, '29AABCC1111A1Z5');
        assert.ok(res.data.taxSnapshotJson && res.data.taxSnapshotJson.includes('1800.00'), 'Expected taxSnapshotJson stored');

        const sendRes = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${res.data.ID})/BillingService.sendInvoice`, {}, adminH);
        assert.strictEqual(sendRes.status, 200);
        assert.ok(sendRes.data.qrPayload && sendRes.data.qrPayload.includes('Cust M1 Private Limited'), 'Expected e-invoice payload populated on sendInvoice');
    });

    it('M1: computes GST, TDS (194J 10%), netPayableAmount, and taxSnapshotJson on VendorInvoices', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/billing/VendorInvoices', {
            vendor_ID: vendBpId,
            vendorContract_ID: vcId,
            vendorPO_ID: vpoId,
            vendorInvoiceRef: 'VINV-M1-001',
            currency_code: 'INR',
            receivedDate: '2026-04-30',
            dueDate: '2026-05-30',
            supplierStateCode: '29',
            placeOfSupplyStateCode: '29',
            totalAmount: 59000,
            items: [{
                itemNumber: '10',
                description: 'Vendor Engineering',
                taxCode: 'GST18',
                quantity: 50,
                rate: 1000,
                vendorPOItem_ID: vpoiId
            }]
        }, adminH);
        assert.strictEqual(res.status, 201, `Expected 201, got ${res.status}: ${JSON.stringify(res.data)}`);
        assert.strictEqual(Number(res.data.subtotalAmount), 50000);
        assert.strictEqual(Number(res.data.taxAmount), 9000);
        assert.strictEqual(Number(res.data.totalAmount), 59000);
        assert.strictEqual(res.data.tdsSection, '194J');
        assert.strictEqual(Number(res.data.tdsRate), 10);
        assert.strictEqual(Number(res.data.tdsAmount), 5000);
        assert.strictEqual(Number(res.data.netPayableAmount), 54000);
        assert.ok(res.data.taxSnapshotJson && res.data.taxSnapshotJson.includes('194J'), 'Expected TDS in taxSnapshotJson');
    });
});
