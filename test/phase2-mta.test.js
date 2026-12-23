const { describe, it } = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

describe('Phase 2.3: mta.yaml references only existing UI paths', () => {
    it('every cp -r app/... source path in mta.yaml exists on disk', () => {
        const root = path.resolve(__dirname, '..');
        const mta = fs.readFileSync(path.join(root, 'mta.yaml'), 'utf8');
        const matches = [...mta.matchAll(/cp\s+-r\s+(app\/[^\s]+)/g)].map(m => m[1]);
        assert.ok(matches.length > 0, 'Expected at least one app/ copy path in mta.yaml');
        for (const rel of matches) {
            assert.strictEqual(
                fs.existsSync(path.join(root, rel)),
                true,
                `Missing path referenced in mta.yaml: ${rel}`
            );
        }
    });
});
