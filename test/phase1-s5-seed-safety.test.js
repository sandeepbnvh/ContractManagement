'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');

describe('Phase 1 S5: Seed script password removal, production guard, and explicit confirmation', () => {
    it('contains no hardcoded passwords in seed-fresh-supabase.js or seed-all-scenarios.js', () => {
        const fresh = fs.readFileSync(path.join(ROOT, 'scripts/seed-fresh-supabase.js'), 'utf8');
        const scenarios = fs.readFileSync(path.join(ROOT, 'scripts/seed-all-scenarios.js'), 'utf8');
        for (const forbidden of [
            'EnterpriseAdmin2026!',
            'Welcome@2026!',
            'ConsultantUser2026!',
            'PartnerUser2026!',
            'VendorUser2026!'
        ]) {
            assert.ok(!fresh.includes(forbidden), `seed-fresh-supabase.js must not contain '${forbidden}'`);
            assert.ok(!scenarios.includes(forbidden), `seed-all-scenarios.js must not contain '${forbidden}'`);
        }
    });

    it('seed-fresh-supabase.js refuses to run in production and without explicit confirmation', () => {
        const prodRun = spawnSync(process.execPath, ['scripts/seed-fresh-supabase.js', '--confirm-wipe'], {
            cwd: ROOT,
            env: { ...process.env, NODE_ENV: 'production', SEED_ADMIN_PASS: 'TempSeed!2026', SEED_USER_PASS: 'TempUser!2026' },
            encoding: 'utf8'
        });
        assert.notStrictEqual(prodRun.status, 0);
        assert.match(prodRun.stderr + prodRun.stdout, /production/i);

        const noConfirm = spawnSync(process.execPath, ['scripts/seed-fresh-supabase.js'], {
            cwd: ROOT,
            env: { ...process.env, NODE_ENV: 'development', CDS_ENV: 'development', SEED_ADMIN_PASS: 'TempSeed!2026', SEED_USER_PASS: 'TempUser!2026', CONFIRM_WIPE: '' },
            encoding: 'utf8'
        });
        assert.notStrictEqual(noConfirm.status, 0);
        assert.match(noConfirm.stderr + noConfirm.stdout, /confirm/i);
    });

    it('seed-all-scenarios.js refuses to run in production and without env passwords', () => {
        const prodRun = spawnSync(process.execPath, ['scripts/seed-all-scenarios.js'], {
            cwd: ROOT,
            env: { ...process.env, NODE_ENV: 'production', SEED_ADMIN_PASS: 'TempSeed!2026', SEED_USER_PASS: 'TempUser!2026' },
            encoding: 'utf8'
        });
        assert.notStrictEqual(prodRun.status, 0);
        assert.match(prodRun.stderr + prodRun.stdout, /production/i);

        const noPass = spawnSync(process.execPath, ['scripts/seed-all-scenarios.js'], {
            cwd: ROOT,
            env: { ...process.env, NODE_ENV: 'development', CDS_ENV: 'development', SEED_ADMIN_PASS: '', SEED_USER_PASS: '' },
            encoding: 'utf8'
        });
        assert.notStrictEqual(noPass.status, 0);
        assert.match(noPass.stderr + noPass.stdout, /SEED_ADMIN_PASS|password/i);
    });
});
