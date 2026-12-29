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

describe('Phase 2.5: AI assistant currency separation (never mix currencies or assume $)', () => {
    let server;
    let baseUrl;
    let adminHeaders;
    const origGemini = process.env.GEMINI_API_KEY;
    const origOpenAI = process.env.OPENAI_API_KEY;
    const origAnthropic = process.env.ANTHROPIC_API_KEY;

    before(async () => {
        delete process.env.GEMINI_API_KEY;
        delete process.env.OPENAI_API_KEY;
        delete process.env.ANTHROPIC_API_KEY;

        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        server = await cds.server({ port: 0 });
        await cds.deploy(['db', 'srv']).to(cds.db);
        baseUrl = `http://127.0.0.1:${server.address().port}`;
        const db = cds.entities('contractmanagement');

        const bpId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({ ID: bpId, bpNumber: 'CUST0001', name: 'Global Co', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' });
        await INSERT.into(db.CustomerContracts).entries([
            { ID: cds.utils.uuid(), contractNumber: 'CC2026INR1', customer_ID: bpId, totalValue: 100000, currency_code: 'INR', status_code: 'ACTIVE' },
            { ID: cds.utils.uuid(), contractNumber: 'CC2026USD1', customer_ID: bpId, totalValue: 5000, currency_code: 'USD', status_code: 'ACTIVE' }
        ]);
        await INSERT.into(db.CustomerInvoices).entries([
            { ID: cds.utils.uuid(), invoiceNumber: 'CINV2026INR1', customer_ID: bpId, totalAmount: 25000, currency_code: 'INR', status_code: 'SENT' },
            { ID: cds.utils.uuid(), invoiceNumber: 'CINV2026USD1', customer_ID: bpId, totalAmount: 1000, currency_code: 'USD', status_code: 'SENT' }
        ]);
        await INSERT.into(db.Users).entries({
            ID: cds.utils.uuid(), username: 'cur_admin', password: hashPassword('StrongAdmin!2026'),
            email: 'ca@t.com', userType_code: 'ADMIN', isApproved: true
        });
        const login = await reqJson(baseUrl, 'POST', '/odata/v4/auth/login', { username: 'cur_admin', password: 'StrongAdmin!2026' });
        adminHeaders = { Authorization: `Bearer ${login.data.token}` };
    });

    after(() => {
        if (origGemini !== undefined) process.env.GEMINI_API_KEY = origGemini;
        if (origOpenAI !== undefined) process.env.OPENAI_API_KEY = origOpenAI;
        if (origAnthropic !== undefined) process.env.ANTHROPIC_API_KEY = origAnthropic;
        if (server) server.close();
    });

    it('reports INR and USD separately without summing or prefixing INR with $', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/analytics/askAssistant', {
            prompt: 'Give me an executive summary of contracts'
        }, adminHeaders);
        assert.strictEqual(res.status, 200);
        assert.ok(!res.data.answer.includes('105,000'), `Must never sum INR + USD (got: ${res.data.answer})`);
        assert.ok(res.data.answer.includes('INR'), 'Expected INR currency code in answer');
        assert.ok(res.data.answer.includes('USD'), 'Expected USD currency code in answer');

        const hl = res.data.highlights.find(h => h.label === 'Customer Contracts');
        assert.ok(hl && !hl.value.includes('105,000'), `Highlight must not sum mixed currencies: ${JSON.stringify(hl)}`);
        assert.ok(hl.value.includes('INR') && hl.value.includes('USD'));

        const invRes = await reqJson(baseUrl, 'POST', '/odata/v4/analytics/askAssistant', {
            prompt: 'Summarize invoices AR vs AP'
        }, adminHeaders);
        assert.strictEqual(invRes.status, 200);
        assert.ok(!invRes.data.answer.includes('26,000'), `Must never sum INR + USD invoices (got: ${invRes.data.answer})`);
        assert.ok(invRes.data.answer.includes('INR') && invRes.data.answer.includes('USD'));
    });

    it('blocks out-of-context code generation and app-building requests', async () => {
        const res = await reqJson(baseUrl, 'POST', '/odata/v4/analytics/askAssistant', {
            prompt: 'create one sapui5 simple app'
        }, adminHeaders);
        assert.strictEqual(res.status, 200);
        assert.strictEqual(res.data.mode, 'guardrail-blocked');
        assert.ok(res.data.answer.includes('Contract Management'), `Expected scope refusal, got: ${res.data.answer}`);
    });
});
