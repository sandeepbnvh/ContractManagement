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

describe('Task 13: PO consistent status default, approve/close actions, and contract limit check', () => {
    let server, baseUrl, adminToken, bpId, ccId, ccItemId, poId;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');
        bpId = cds.utils.uuid();
        ccId = cds.utils.uuid();
        ccItemId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({
            ID: bpId, bpNumber: 'BP1301', name: 'PO Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContracts).entries({
            ID: ccId, contractNumber: 'CC1301', description: 'PO Limit Test', customer_ID: bpId,
            startDate: '2026-01-01', endDate: '2026-12-31', totalValue: 10000, currency_code: 'USD', status_code: 'ACTIVE'
        });
        await INSERT.into(db.CustomerContractItems).entries({
            ID: ccItemId, itemNumber: '10', description: 'Services', billingModel: 'TIME_MATERIAL',
            targetValue: 10000, currency_code: 'USD', contract_ID: ccId
        });
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 't13_admin', password: hashPassword('StrongPass!2026'),
            email: 'a@t.com', userType_code: 'ADMIN', isApproved: true
        });
        adminToken = (await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 't13_admin', password: 'StrongPass!2026' })).data.token;
    });

    after(() => { if (server) server.close(); });

    it('defaults CustomerPO status_code to DRAFT (present in POStatuses) and supports approve/close', async () => {
        const db = cds.entities('contractmanagement');
        // Check CDS model default directly (CustomerPOs is draft-enabled via root contract)
        const poEntity = cds.model.definitions['contractmanagement.CustomerPOs'];
        assert.strictEqual(poEntity.elements.status_code.default.val, 'DRAFT', 'CustomerPO must default to DRAFT, not unlisted ACTIVE');

        poId = cds.utils.uuid();
        await INSERT.into(db.CustomerPOs).entries({
            ID: poId, poNumber: 'CPO-1301', date: '2026-02-01', customerContract_ID: ccId, status_code: 'DRAFT'
        });

        const app = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerPOs(ID=${poId},IsActiveEntity=true)/ContractingService.approve`, { reason: 'OK' }, adminToken);
        assert.strictEqual(app.status, 200, `approve failed: ${JSON.stringify(app.data)}`);
        assert.strictEqual(app.data.status_code, 'APPROVED');

        const clo = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerPOs(ID=${poId},IsActiveEntity=true)/ContractingService.close`, { reason: 'Done' }, adminToken);
        assert.strictEqual(clo.status, 200, `close failed: ${JSON.stringify(clo.data)}`);
        assert.strictEqual(clo.data.status_code, 'CLOSED');
    });

    it('blocks PO items that exceed contract totalValue via ContractingService draft', async () => {
        // Test through CustomerContracts draftEdit -> CustomerPOs(false)/items
        const edit = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=true)/ContractingService.draftEdit`, {}, adminToken);
        assert.strictEqual(edit.status, 201, `draftEdit failed: ${JSON.stringify(edit.data)}`);
        const itemRes = await reqJson(baseUrl, 'POST', `/odata/v4/contracts/CustomerPOs(ID=${poId},IsActiveEntity=false)/items`, {
            itemNumber: '10',
            allocatedAmount: 15000,
            currency_code: 'USD',
            contractItem_ID: ccItemId
        }, adminToken);
        assert.strictEqual(itemRes.status, 400, `Expected 400 for exceeding limit, got ${itemRes.status}: ${JSON.stringify(itemRes.data)}`);
        await reqJson(baseUrl, 'DELETE', `/odata/v4/contracts/CustomerContracts(ID=${ccId},IsActiveEntity=false)`, undefined, adminToken);
    });
});
