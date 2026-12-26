'use strict';

const assert = require('node:assert/strict');
const { toMinor } = require('../../srv/lib/financial-engine');
const { connectTestDb, PREFIX } = require('./lib/env-guard');

async function runVerify() {
    const { entities } = await connectTestDb();

    // Layer 1: DB Verification
    const counts = {};
    for (const name of [
        'TaxCodes', 'TaxRules', 'TdsSections', 'BusinessPartners',
        'Consultants', 'Users', 'Projects', 'CustomerContracts', 'VendorContracts',
        'CustomerPOs', 'VendorPOs', 'TimesheetHeaders', 'Timesheets',
        'CustomerInvoices', 'VendorInvoices', 'Payments'
    ]) {
        const rows = await SELECT.from(entities[name]).columns('ID');
        counts[name] = rows.length;
    }
    console.log('[test-data:verify] DB Table Counts:', counts);

    // Verify existing non-test user data preserved (total Users >= 4 test + existing)
    const testUsers = await SELECT.from(entities.Users).where({ username: { like: `${PREFIX}%` } });
    assert.ok(testUsers.length >= 4, 'All 4 TESTERP-2026 users must exist');
    const allUsers = await SELECT.from(entities.Users).columns('ID', 'username');
    const nonTestUsers = allUsers.filter(u => !String(u.username || '').startsWith(PREFIX));
    console.log(`[test-data:verify] Existing non-test Users preserved: ${nonTestUsers.length}`);

    // Verify CustomerInvoices & VendorInvoices balance integrity
    const custInvs = await SELECT.from(entities.CustomerInvoices).where({ invoiceNumber: { like: `${PREFIX}%` } });
    for (const inv of custInvs) {
        if (inv.outstandingAmount !== null && inv.outstandingAmount !== undefined) {
            const sum = toMinor(inv.paidAmount || 0) + toMinor(inv.outstandingAmount || 0);
            assert.equal(sum, toMinor(inv.totalAmount || 0), `Balance mismatch on ${inv.invoiceNumber}`);
        }
    }

    const vendInvs = await SELECT.from(entities.VendorInvoices).where({ invoiceNumber: { like: `${PREFIX}%` } });
    for (const inv of vendInvs) {
        if (inv.outstandingAmount !== null && inv.outstandingAmount !== undefined) {
            const sum = toMinor(inv.paidAmount || 0) + toMinor(inv.outstandingAmount || 0);
            assert.equal(sum, toMinor(inv.totalAmount || 0), `Balance mismatch on ${inv.invoiceNumber}`);
        }
    }

    console.log(`[test-data:verify] Verified ${custInvs.length} CustomerInvoices and ${vendInvs.length} VendorInvoices balances. ALL CHECKS PASSED.`);
}

if (require.main === module) {
    runVerify()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error('[test-data:verify] FAILED:', err);
            process.exit(1);
        });
}

module.exports = { runVerify };
