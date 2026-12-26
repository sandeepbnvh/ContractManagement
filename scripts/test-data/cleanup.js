'use strict';

const fs = require('node:fs');
const {
    connectTestDb,
    loadManifest,
    MANIFEST_PATH,
    PREFIX
} = require('./lib/env-guard');

// Strict reverse-FK cleanup order. Deletes ONLY manifest-tracked IDs (and prefix-matched test rows).
// Never truncates tables and never touches existing non-test user data.
const REVERSE_DELETE_ORDER = [
    'Attachments',
    'Notes',
    'ContractExpiryReminders',
    'ContractVersions',
    'StatusHistory',
    'Payments',
    'Timesheets',
    'TimesheetHeaders',
    'VendorInvoiceItems',
    'VendorInvoices',
    'CustomerInvoiceItems',
    'CustomerInvoices',
    'VendorPOItems',
    'VendorPOs',
    'CustomerPOItems',
    'CustomerPOs',
    'VendorContractItems',
    'VendorContracts',
    'CustomerContractItems',
    'CustomerContracts',
    'ProjectAssignments',
    'Projects',
    'Users',
    'Consultants',
    'BusinessPartners',
    'ExchangeRates',
    'TdsSections',
    'TaxRules',
    'HsnSacCodes',
    'TaxCodes'
];

async function runCleanup() {
    const { entities } = await connectTestDb();
    const manifest = loadManifest();
    let totalDeleted = 0;

    for (const entityName of REVERSE_DELETE_ORDER) {
        const entity = entities[entityName];
        const ids = manifest.ids?.[entityName] || [];
        if (!entity || ids.length === 0) continue;

        // Self-FK entities: delete child rows (reversalOf_ID / originalInvoice_ID) before parents
        if (entityName === 'Payments') {
            totalDeleted += Number(await DELETE.from(entity).where({ ID: { in: ids }, reversalOf_ID: { '!=': null } }) || 0);
        }
        if (entityName === 'CustomerInvoices' || entityName === 'VendorInvoices') {
            totalDeleted += Number(await DELETE.from(entity).where({ ID: { in: ids }, originalInvoice_ID: { '!=': null } }) || 0);
        }

        // Extra safety check for Users: never delete non-TESTERP users
        if (entityName === 'Users') {
            totalDeleted += Number(
                await DELETE.from(entity).where({ ID: { in: ids }, username: { like: `${PREFIX}%` } }) || 0
            );
        } else {
            totalDeleted += Number(await DELETE.from(entity).where({ ID: { in: ids } }) || 0);
        }
    }

    if (fs.existsSync(MANIFEST_PATH)) {
        fs.unlinkSync(MANIFEST_PATH);
    }
    console.log(`[test-data:cleanup] Safely removed ${totalDeleted} ${PREFIX} records. Existing user data preserved.`);
}

if (require.main === module) {
    runCleanup()
        .then(() => process.exit(0))
        .catch((err) => {
            console.error('[test-data:cleanup] FAILED:', err);
            process.exit(1);
        });
}

module.exports = { runCleanup };
