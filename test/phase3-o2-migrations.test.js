'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const cds = require('@sap/cds');

test('Phase 3 O2: versioned migration runner supports fresh install, idempotent re-run, and upgrade', async () => {
    const { runMigrations } = require('../scripts/migrate');

    // Create a fresh temporary SQLite DB with CDS schema deployed
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-o2-'));
    const dbPath = path.join(tmpDir, 'test.sqlite');
    const migDir = path.join(tmpDir, 'migrations');
    fs.mkdirSync(migDir);

    fs.writeFileSync(
        path.join(migDir, '001-init.sql'),
        'CREATE TABLE IF NOT EXISTS o2_sample (id TEXT PRIMARY KEY, name TEXT);\nINSERT INTO o2_sample (id, name) VALUES (\'1\', \'initial\');\n'
    );

    const sqliteDb = await cds.connect.to({ kind: 'sqlite', credentials: { url: dbPath } });
    try {
        // 1. Fresh install runs 001
        const r1 = await runMigrations({ db: sqliteDb, migrationsDir: migDir });
        assert.deepEqual(r1.applied, ['001-init.sql']);
        assert.deepEqual(r1.skipped, []);

        // 2. Re-run is idempotent
        const r2 = await runMigrations({ db: sqliteDb, migrationsDir: migDir });
        assert.deepEqual(r2.applied, []);
        assert.deepEqual(r2.skipped, ['001-init.sql']);

        // 3. Upgrade: add 002 migration and run again
        fs.writeFileSync(
            path.join(migDir, '002-add-col.sql'),
            'ALTER TABLE o2_sample ADD COLUMN status TEXT DEFAULT \'ACTIVE\';\n'
        );
        const r3 = await runMigrations({ db: sqliteDb, migrationsDir: migDir });
        assert.deepEqual(r3.applied, ['002-add-col.sql']);
        assert.deepEqual(r3.skipped, ['001-init.sql']);

        const rows = await sqliteDb.run('SELECT id, name, status FROM o2_sample');
        assert.equal(rows.length, 1);
        assert.equal(rows[0].status, 'ACTIVE');

        // 4. Tampering with an already-applied migration fails loudly
        fs.writeFileSync(path.join(migDir, '001-init.sql'), 'CREATE TABLE o2_tampered (id TEXT);');
        await assert.rejects(
            () => runMigrations({ db: sqliteDb, migrationsDir: migDir }),
            /checksum mismatch/i
        );
    } finally {
        await sqliteDb.disconnect();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    }
});
