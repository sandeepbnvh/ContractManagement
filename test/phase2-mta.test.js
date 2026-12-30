const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

describe('Phase 3 O3: Render + PostgreSQL + Custom Auth platform alignment', () => {
    const root = path.resolve(__dirname, '..');

    it('removes unsupported HANA/XSUAA/MTA/approuter files and dependencies', () => {
        assert.equal(fs.existsSync(path.join(root, 'mta.yaml')), false, 'mta.yaml must be removed');
        assert.equal(fs.existsSync(path.join(root, 'xs-security.json')), false, 'xs-security.json must be removed');
        assert.equal(fs.existsSync(path.join(root, 'app', 'router')), false, 'app/router must be removed');

        const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
        assert.equal(pkg.dependencies['@cap-js/hana'], undefined, '@cap-js/hana must be removed');
        assert.equal(pkg.dependencies['@sap/xssec'], undefined, '@sap/xssec must be removed');
        assert.ok(!pkg.workspaces.includes('app/router'), 'app/router workspace must be removed');
    });

    it('provides render.yaml configured for PostgreSQL, migrations, UI build, and /healthz', () => {
        const renderPath = path.join(root, 'render.yaml');
        assert.equal(fs.existsSync(renderPath), true, 'render.yaml must exist');
        const render = fs.readFileSync(renderPath, 'utf8');
        assert.match(render, /healthCheckPath:\s*\/healthz/);
        assert.match(render, /npm run migrate && npm start/);
        assert.match(render, /npm run build:ui/);
        assert.match(render, /PG_SSL_CA_PATH/);
    });
});
