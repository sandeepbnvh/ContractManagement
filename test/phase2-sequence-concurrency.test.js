const { describe, it, before, after } = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const cds = require('@sap/cds');
process.env.JWT_SECRET = process.env.JWT_SECRET || 'test-only-jwt-secret-value-at-least-32-chars-long';
const { getNextSequenceValue } = require('../srv/handlers/sequence-helper');

describe('Phase 2.2: Unique sequence numbers under concurrency', () => {
    let db;

    before(async () => {
        process.chdir(path.resolve(__dirname, '..'));
        cds.env.requires.db = { kind: 'sqlite', credentials: { url: ':memory:' } };
        await cds.deploy(['db', 'srv']).to(cds.env.requires.db);
        await cds.connect.to('db');
        db = cds.entities('contractmanagement');
    });

    it('generates strictly unique values under concurrent getNextSequenceValue calls', async () => {
        const results = await Promise.all(
            Array.from({ length: 8 }, () =>
                getNextSequenceValue(db.Projects, 'projectCode', 'PRJ', { includeYear: true })
            )
        );
        const unique = new Set(results);
        assert.strictEqual(unique.size, results.length, `Expected 8 unique values, got: ${results.join(', ')}`);
    });

    it('enforces uniqueness at the database level on duplicate contractNumber', async () => {
        const bpId = cds.utils.uuid();
        await INSERT.into(db.BusinessPartners).entries({ ID: bpId, bpNumber: 'CUST9001', name: 'Test', roleType_code: 'CUSTOMER', status_code: 'ACTIVE' });
        await INSERT.into(db.CustomerContracts).entries({ ID: cds.utils.uuid(), contractNumber: 'CC2026DUP1', customer_ID: bpId, status_code: 'DRAFT' });
        await assert.rejects(
            async () => {
                await INSERT.into(db.CustomerContracts).entries({ ID: cds.utils.uuid(), contractNumber: 'CC2026DUP1', customer_ID: bpId, status_code: 'DRAFT' });
            },
            'Database must reject duplicate contractNumber'
        );
    });
});
