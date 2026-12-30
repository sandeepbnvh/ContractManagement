'use strict';

const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');

describe('Phase 1 S6: PostgreSQL TLS certificate verification', () => {
    it('enforces rejectUnauthorized: true in package.json [supabase] and [production] profiles', () => {
        const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
        assert.strictEqual(pkg.cds['[supabase]'].requires.db.credentials.ssl.rejectUnauthorized, true);
        assert.strictEqual(pkg.cds['[production]'].requires.db.credentials.ssl.rejectUnauthorized, true);
    });

    it('does not hardcode rejectUnauthorized: false in scripts/seed-fresh-supabase.js', () => {
        const seedSrc = fs.readFileSync(path.join(ROOT, 'scripts/seed-fresh-supabase.js'), 'utf8');
        assert.ok(!/rejectUnauthorized\s*:\s*false/.test(seedSrc), 'seed-fresh-supabase.js must not disable TLS verification');
    });
});
