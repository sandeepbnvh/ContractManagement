'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('Phase 3 O5: structured logging, alert helper, and tested backup/restore drill', async (t) => {
    await t.test('logger exports logInfo and sendAlert with secret redaction', async () => {
        const { logInfo, sendAlert, redactSecrets } = require('../srv/handlers/logger');
        assert.equal(typeof logInfo, 'function');
        assert.equal(typeof sendAlert, 'function');
        const cleaned = redactSecrets({ token: 'abc', nested: { password: 'xyz', ok: 'yes' } });
        assert.equal(cleaned.token, '[REDACTED]');
        assert.equal(cleaned.nested.password, '[REDACTED]');
        assert.equal(cleaned.nested.ok, 'yes');
        // sendAlert with no ALERT_WEBHOOK_URL returns gracefully
        const res = await sendAlert('test.ctx', new Error('test err'), { password: 'secret' });
        assert.equal(res.sent, false);
    });

    await t.test('backup-sqlite-drill.sh creates checksummed backup and restores exact row counts', () => {
        const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'cm-o5-'));
        try {
            const srcDb = path.join(tmpDir, 'source.sqlite');
            const dstDb = path.join(tmpDir, 'restored.sqlite');
            const backupDir = path.join(tmpDir, 'backups');

            execFileSync('sqlite3', [
                srcDb,
                'CREATE TABLE items (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO items VALUES (1, \'Contract A\'), (2, \'Contract B\');'
            ]);

            const drillScript = path.resolve(__dirname, '../scripts/backup-sqlite-drill.sh');
            const out = execFileSync('bash', [drillScript, srcDb, backupDir, dstDb], { encoding: 'utf8' });
            assert.match(out, /Restore drill verified/i);

            const count = execFileSync('sqlite3', [dstDb, 'SELECT COUNT(*) FROM items;'], { encoding: 'utf8' }).trim();
            assert.equal(count, '2');
        } finally {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });
});
