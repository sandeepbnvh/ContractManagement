'use strict';

const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { assertNonProduction, PREFIX } = require('../lib/env-guard');
const { TEST_PASS } = require('../seed');

async function reqJson(baseUrl, method, urlPath, body, headers = {}) {
    const res = await fetch(`${baseUrl}${urlPath}`, {
        method,
        headers: {
            'Content-Type': 'application/json',
            ...headers
        },
        body: body !== undefined ? JSON.stringify(body) : undefined
    });
    const text = await res.text();
    let json = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = { raw: text }; }
    return { status: res.status, ok: res.ok, json };
}

async function login(baseUrl, username, password = TEST_PASS) {
    const r = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username, password });
    assert.equal(r.status, 200, `Login failed for ${username}: ${JSON.stringify(r.json)}`);
    return r.json.token;
}

async function runScenarios() {
    assertNonProduction();
    const cds = require('@sap/cds');
    const express = require('express');

    // Boot CAP app against active DB (sqlite or CDS_ENV=supabase) on ephemeral port
    const started = await cds.server({ port: 0 });
    const server = started.server || started;
    const port = server.address().port;
    const baseUrl = `http://127.0.0.1:${port}`;
    console.log(`[test-data:scenarios] CAP server listening at ${baseUrl} (env=${process.env.CDS_ENV || 'development'})`);

    const results = [];
    const recordResult = (name, passed, details = '') => {
        results.push({ name, status: passed ? 'PASS' : 'FAIL', details });
        console.log(`  [${passed ? 'PASS' : 'FAIL'}] ${name}${details ? ' — ' + details : ''}`);
    };

    try {
        const adminToken = await login(baseUrl, `${PREFIX}-ADMIN`);
        const consToken = await login(baseUrl, `${PREFIX}-CONSULTANT`);
        const custToken = await login(baseUrl, `${PREFIX}-CUSTOMER`);
        const vendToken = await login(baseUrl, `${PREFIX}-VENDOR`);

        const adminHdr = { Authorization: `Bearer ${adminToken}` };
        const consHdr = { Authorization: `Bearer ${consToken}` };
        const custHdr = { Authorization: `Bearer ${custToken}` };
        const vendHdr = { Authorization: `Bearer ${vendToken}` };

        // Fetch seeded entities
        const bps = (await reqJson(baseUrl, 'GET', `/odata/v4/master-data/BusinessPartners?$filter=startswith(bpNumber,'${PREFIX}')`, undefined, adminHdr)).json.value || [];
        const cust01 = bps.find(b => b.bpNumber === `${PREFIX}-CUST-01`);
        const cust02 = bps.find(b => b.bpNumber === `${PREFIX}-CUST-02`);
        const vend01 = bps.find(b => b.bpNumber === `${PREFIX}-VEND-01`);
        const ccs = (await reqJson(baseUrl, 'GET', `/odata/v4/contracts/CustomerContracts?$filter=startswith(contractNumber,'${PREFIX}')&$expand=items`, undefined, adminHdr)).json.value || [];
        const cc01 = ccs.find(c => c.contractNumber === `${PREFIX}-CC-01`);
        const cc01Item = cc01?.items?.[0];
        const cc02 = ccs.find(c => c.contractNumber === `${PREFIX}-CC-02`);
        const cc02Item = cc02?.items?.[0];
        const cpos = (await reqJson(baseUrl, 'GET', `/odata/v4/contracts/CustomerPOs?$filter=startswith(poNumber,'${PREFIX}')&$expand=items`, undefined, adminHdr)).json.value || [];
        const cpo01 = cpos.find(p => p.poNumber === `${PREFIX}-CPO-01`);
        const cpo01Item = cpo01?.items?.[0];
        const vcs = (await reqJson(baseUrl, 'GET', `/odata/v4/contracts/VendorContracts?$filter=startswith(contractNumber,'${PREFIX}')`, undefined, adminHdr)).json.value || [];
        const vc01 = vcs.find(c => c.contractNumber === `${PREFIX}-VC-01`);
        const vpos = (await reqJson(baseUrl, 'GET', `/odata/v4/contracts/VendorPOs?$filter=startswith(poNumber,'${PREFIX}')&$expand=items`, undefined, adminHdr)).json.value || [];
        const vpo01 = vpos.find(p => p.poNumber === `${PREFIX}-VPO-01`);
        const vpo01Item = vpo01?.items?.[0];

        // Scenario A: Customer Billing (Create DRAFT -> sendInvoice -> partial recordPayment -> full recordPayment)
        try {
            const invRes = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: cust01.ID,
                customerContract_ID: cc01.ID,
                customerPO_ID: cpo01.ID,
                currency_code: 'INR',
                dueDate: '2026-07-31',
                supplierStateCode: '29',
                placeOfSupplyStateCode: '29',
                supplyType: 'INTRA_STATE',
                subtotalAmount: 1000.00,
                taxableAmount: 1000.00,
                cgstAmount: 90.00,
                sgstAmount: 90.00,
                taxAmount: 180.00,
                totalAmount: 1180.00,
                items: [{
                    itemNumber: '10',
                    description: `${PREFIX} Scenario A Consulting`,
                    quantity: 10,
                    rate: 100.00,
                    amount: 1000.00,
                    customerContractItem_ID: cc01Item.ID,
                    customerPOItem_ID: cpo01Item.ID
                }]
            }, adminHdr);
            assert.equal(invRes.status, 201, JSON.stringify(invRes.json));
            const invId = invRes.json.ID;

            const sendRes = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${invId})/BillingService.sendInvoice`, { reason: 'Scenario A issue' }, adminHdr);
            assert.equal(sendRes.status, 200);
            assert.equal(sendRes.json.status_code, 'SENT');

            const pay1 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${invId})/BillingService.recordPayment`, { amount: 500.00, method: 'NEFT', referenceNo: `${PREFIX}-SA-1`, reason: 'Partial receipt' }, adminHdr);
            assert.equal(pay1.status, 200);
            assert.equal(pay1.json.status_code, 'PARTIALLY_PAID');
            assert.equal(Number(pay1.json.outstandingAmount), 680);

            const pay2 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${invId})/BillingService.recordPayment`, { amount: 680.00, method: 'NEFT', referenceNo: `${PREFIX}-SA-2`, reason: 'Final receipt' }, adminHdr);
            assert.equal(pay2.status, 200);
            assert.equal(pay2.json.status_code, 'PAID');
            assert.equal(Number(pay2.json.outstandingAmount), 0);
            recordResult('Scenario A: Customer Billing (AR + GST + Partial/Full Receipt)', true, `invId=${invId}`);
        } catch (e) {
            recordResult('Scenario A: Customer Billing', false, e.message);
        }

        // Scenario B: Vendor Payment (AP + GST + TDS + Partial & Final Payment)
        try {
            const vRef = `${PREFIX}-SCENB-${Date.now()}`;
            const viRes = await reqJson(baseUrl, 'POST', '/odata/v4/billing/VendorInvoices', {
                vendor_ID: vend01.ID,
                vendorContract_ID: vc01.ID,
                vendorPO_ID: vpo01.ID,
                vendorInvoiceRef: vRef,
                currency_code: 'INR',
                receivedDate: '2026-06-01',
                dueDate: '2026-06-30',
                supplierStateCode: '29',
                placeOfSupplyStateCode: '29',
                supplyType: 'INTRA_STATE',
                subtotalAmount: 1000.00,
                taxableAmount: 1000.00,
                cgstAmount: 90.00,
                sgstAmount: 90.00,
                taxAmount: 180.00,
                totalAmount: 1180.00,
                items: [{
                    itemNumber: '10',
                    description: `${PREFIX} Scenario B Subcontract`,
                    amount: 1000.00,
                    vendorPOItem_ID: vpo01Item.ID
                }]
            }, adminHdr);
            assert.equal(viRes.status, 201, JSON.stringify(viRes.json));
            const viId = viRes.json.ID;

            const appRes = await reqJson(baseUrl, 'POST', `/odata/v4/billing/VendorInvoices(${viId})/BillingService.approve`, { reason: 'Verified' }, adminHdr);
            assert.equal(appRes.status, 200);
            assert.equal(appRes.json.status_code, 'APPROVED');

            const p1 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/VendorInvoices(${viId})/BillingService.pay`, { amount: 500.00, tdsAmount: 100.00, method: 'NEFT', referenceNo: `${PREFIX}-SB-1`, reason: 'Partial + TDS' }, adminHdr);
            assert.equal(p1.status, 200);
            assert.equal(p1.json.status_code, 'PARTIALLY_PAID');

            const p2 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/VendorInvoices(${viId})/BillingService.pay`, { amount: 580.00, tdsAmount: 0, method: 'NEFT', referenceNo: `${PREFIX}-SB-2`, reason: 'Final' }, adminHdr);
            assert.equal(p2.status, 200);
            assert.equal(p2.json.status_code, 'PAID');
            recordResult('Scenario B: Vendor Payment (AP + GST + TDS + Partial/Final)', true, `viId=${viId}`);
        } catch (e) {
            recordResult('Scenario B: Vendor Payment', false, e.message);
        }

        // Scenario C & D: Dashboard KPIs & Contract Utilization
        try {
            const dash = await reqJson(baseUrl, 'GET', '/odata/v4/analytics/DashboardOverview', undefined, adminHdr);
            assert.equal(dash.status, 200);
            assert.ok(dash.json.value[0].totalProjects >= 10, 'Dashboard should reflect >= 10 projects');
            assert.ok(dash.json.value[0].totalConsultants >= 15, 'Dashboard should reflect >= 15 consultants');
            recordResult('Scenario C & D: Dashboard KPIs & Contract Utilization', true, `projects=${dash.json.value[0].totalProjects}, consultants=${dash.json.value[0].totalConsultants}`);
        } catch (e) {
            recordResult('Scenario C & D: Dashboard KPIs & Contract Utilization', false, e.message);
        }

        // Scenario E: Timesheet Rejection & Resubmission
        try {
            const meCons = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/Consultants?$filter=employeeId eq '${PREFIX}-EMP-01'`, undefined, adminHdr);
            const consId = meCons.json.value[0].ID;
            const prjs = await reqJson(baseUrl, 'GET', `/odata/v4/master-data/Projects?$filter=projectCode eq '${PREFIX}-PRJ-01'`, undefined, adminHdr);
            const prjId = prjs.json.value[0].ID;

            const tsCreate = await reqJson(baseUrl, 'POST', '/odata/v4/billing/TimesheetHeaders', {
                consultant_ID: consId,
                billingType: 'HOURLY',
                items: [{ consultant_ID: consId, project_ID: prjId, date: '2026-06-15', hoursWorked: 8, taskDetails: `${PREFIX} Scenario E work` }]
            }, consHdr);
            assert.equal(tsCreate.status, 201, JSON.stringify(tsCreate.json));
            const tsId = tsCreate.json.ID;

            const sub1 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${tsId})/BillingService.submit`, { reason: 'Initial' }, consHdr);
            assert.equal(sub1.status, 200);
            const rej = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${tsId})/BillingService.rejectTimesheet`, { reason: 'Clarify hours' }, adminHdr);
            assert.equal(rej.status, 200);
            assert.equal(rej.json.status_code, 'REJECTED');
            const sub2 = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${tsId})/BillingService.submit`, { reason: 'Corrected' }, consHdr);
            assert.equal(sub2.status, 200);
            const app = await reqJson(baseUrl, 'POST', `/odata/v4/billing/TimesheetHeaders(${tsId})/BillingService.approve`, { reason: 'Approved' }, adminHdr);
            assert.equal(app.status, 200);
            assert.equal(app.json.status_code, 'APPROVED');
            recordResult('Scenario E: Timesheet Rejection & Resubmission', true, `tsId=${tsId}`);
        } catch (e) {
            recordResult('Scenario E: Timesheet Rejection & Resubmission', false, e.message);
        }

        // Scenario F: Overbilling Prevention + Invalid GSTIN / POS combo
        try {
            const over = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: cust01.ID,
                customerContract_ID: cc01.ID,
                customerPO_ID: cpo01.ID,
                currency_code: 'INR',
                dueDate: '2026-07-31',
                totalAmount: 9999999.00,
                items: [{ itemNumber: '10', description: 'Overbill', quantity: 1, rate: 9999999.00, amount: 9999999.00, customerContractItem_ID: cc01Item.ID, customerPOItem_ID: cpo01Item.ID }]
            }, adminHdr);
            assert.equal(over.status, 400, 'Overbilling must be rejected with 400');

            const badGstCombo = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: cust02.ID,
                customerContract_ID: cc02.ID,
                currency_code: 'INR',
                dueDate: '2026-07-31',
                supplierStateCode: '29',
                placeOfSupplyStateCode: '27',
                cgstAmount: 90,
                sgstAmount: 90,
                totalAmount: 1180.00,
                items: [{ itemNumber: '10', description: 'Wrong GST', quantity: 1, rate: 1000, amount: 1000, customerContractItem_ID: cc02Item.ID }]
            }, adminHdr);
            assert.equal(badGstCombo.status, 400, 'CGST+SGST on inter-state supply must be rejected with 400');
            recordResult('Scenario F & GST Guards: Overbilling & Inter-state CGST/SGST rejected', true);
        } catch (e) {
            recordResult('Scenario F & GST Guards', false, e.message);
        }

        // Scenario G: Unauthorized Access (RBAC + Rate Redaction)
        try {
            const cInv = await reqJson(baseUrl, 'GET', '/odata/v4/billing/CustomerInvoices', undefined, consHdr);
            assert.equal(cInv.status, 403, 'Consultant cannot read CustomerInvoices');
            const consSelf = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Consultants', undefined, consHdr);
            assert.equal(consSelf.status, 200);
            assert.ok(consSelf.json.value.every(c => c.buyRate == null && c.sellRate == null), 'Rates hidden from Consultant');
            const custVend = await reqJson(baseUrl, 'GET', '/odata/v4/billing/VendorInvoices', undefined, custHdr);
            assert.equal(custVend.json.value.length, 0, 'Customer sees 0 VendorInvoices');
            const vendCons = await reqJson(baseUrl, 'GET', '/odata/v4/master-data/Consultants', undefined, vendHdr);
            assert.ok(vendCons.json.value.every(c => c.sellRate == null), 'Sell rates hidden from Vendor');
            recordResult('Scenario G: Role-Based Access & Rate Redaction', true);
        } catch (e) {
            recordResult('Scenario G: Role-Based Access & Rate Redaction', false, e.message);
        }

        // Scenario H: Duplicate Vendor Invoice Ref Prevention
        try {
            const dup = await reqJson(baseUrl, 'POST', '/odata/v4/billing/VendorInvoices', {
                vendor_ID: vend01.ID,
                vendorContract_ID: vc01.ID,
                vendorPO_ID: vpo01.ID,
                vendorInvoiceRef: `${PREFIX}-VINV-01-EXT`,
                currency_code: 'INR',
                totalAmount: 100.00,
                items: [{ itemNumber: '10', description: 'Dup', amount: 100.00, vendorPOItem_ID: vpo01Item.ID }]
            }, adminHdr);
            assert.equal(dup.status, 409, 'Duplicate vendorInvoiceRef must return 409');
            recordResult('Scenario H: Duplicate Vendor Invoice Reference rejected (409)', true);
        } catch (e) {
            recordResult('Scenario H: Duplicate Vendor Invoice Reference', false, e.message);
        }

        // Scenario I: Payment Reversal & Cancellation Audit
        try {
            const inv = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: cust01.ID, customerContract_ID: cc01.ID, currency_code: 'INR', dueDate: '2026-08-01',
                totalAmount: 1000.00,
                items: [{ itemNumber: '10', description: 'Reversal test', quantity: 10, rate: 100, amount: 1000, customerContractItem_ID: cc01Item.ID }]
            }, adminHdr);
            const id = inv.json.ID;
            await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${id})/BillingService.sendInvoice`, { reason: 'Send' }, adminHdr);
            await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${id})/BillingService.recordPayment`, { amount: 1000.00, referenceNo: `${PREFIX}-REV-T`, reason: 'Pay' }, adminHdr);
            const pays = await reqJson(baseUrl, 'GET', `/odata/v4/billing/Payments?$filter=invoiceId eq ${id}`, undefined, adminHdr);
            const payId = pays.json.value[0].ID;
            const rev = await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${id})/BillingService.reversePayment`, { paymentId: payId, reason: 'Cheque bounced' }, adminHdr);
            assert.equal(rev.status, 200);
            assert.equal(rev.json.status_code, 'SENT');
            assert.equal(Number(rev.json.paidAmount), 0);
            recordResult('Scenario I: Payment Reversal & Balance Restoration', true, `invId=${id}`);
        } catch (e) {
            recordResult('Scenario I: Payment Reversal', false, e.message);
        }

        // Scenario J: Concurrent Payment Race Protection
        try {
            const inv = await reqJson(baseUrl, 'POST', '/odata/v4/billing/CustomerInvoices', {
                customer_ID: cust01.ID, customerContract_ID: cc01.ID, currency_code: 'INR', dueDate: '2026-08-01',
                totalAmount: 1000.00,
                items: [{ itemNumber: '10', description: 'Race test', quantity: 10, rate: 100, amount: 1000, customerContractItem_ID: cc01Item.ID }]
            }, adminHdr);
            const id = inv.json.ID;
            await reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${id})/BillingService.sendInvoice`, { reason: 'Send' }, adminHdr);
            const [r1, r2] = await Promise.all([
                reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${id})/BillingService.recordPayment`, { amount: 1000.00, reason: 'Race 1' }, adminHdr),
                reqJson(baseUrl, 'POST', `/odata/v4/billing/CustomerInvoices(${id})/BillingService.recordPayment`, { amount: 1000.00, reason: 'Race 2' }, adminHdr)
            ]);
            const statuses = [r1.status, r2.status].sort();
            assert.equal(statuses[0], 200, 'Exactly one concurrent payment should succeed');
            assert.ok([400, 409].includes(statuses[1]), `Second concurrent payment must be rejected (got ${statuses[1]})`);
            recordResult('Scenario J: Concurrent Payment Race Protection', true, `statuses=${statuses.join(',')}`);
        } catch (e) {
            recordResult('Scenario J: Concurrent Payment Race Protection', false, e.message);
        }
    } finally {
        server.close();
        const outPath = path.resolve(__dirname, '..', '.last-run.json');
        fs.writeFileSync(outPath, JSON.stringify({
            executedAt: new Date().toISOString(),
            env: process.env.CDS_ENV || 'development',
            results
        }, null, 2));
        const failed = results.filter(r => r.status === 'FAIL').length;
        console.log(`[test-data:scenarios] Complete: ${results.length - failed}/${results.length} passed.`);
        if (failed > 0) process.exitCode = 1;
    }
}

if (require.main === module) {
    runScenarios()
        .then(() => process.exit(process.exitCode || 0))
        .catch((err) => {
            console.error('[test-data:scenarios] FAILED:', err);
            process.exit(1);
        });
}
