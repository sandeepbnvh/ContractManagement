'use strict';

const { execSync } = require('node:child_process');

let raw;
try {
    raw = execSync('npm audit --omit=dev --json', { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
} catch (err) {
    raw = err.stdout || '';
}

const report = JSON.parse(raw);
const vulns = report.vulnerabilities || {};
const pkg = require('../package.json');
const cdsDkIsDevOnly = !pkg.dependencies?.['@sap/cds-dk'];

function isCdsDkNode(nodePath) {
    return nodePath === 'node_modules/@sap/cds-dk' || nodePath.startsWith('node_modules/@sap/cds-dk/');
}

function isOnlyDevCdsDk(name, seen = new Set()) {
    if (!cdsDkIsDevOnly || seen.has(name)) return false;
    const info = vulns[name];
    if (!info) return false;
    seen.add(name);

    const nodes = Array.isArray(info.nodes) ? info.nodes : [];
    if (nodes.length > 0 && nodes.every(isCdsDkNode)) {
        return true;
    }

    const via = Array.isArray(info.via) ? info.via : [];
    return via.length > 0 && via.every((v) => typeof v === 'string' && isOnlyDevCdsDk(v, seen));
}

const blocking = [];

for (const [name, info] of Object.entries(vulns)) {
    const sev = String(info.severity || '').toLowerCase();
    if (sev !== 'high' && sev !== 'critical') continue;

    // npm 11 reports bundled dependencies inside devDependency @sap/cds-dk (and peer edges to it) even with --omit=dev
    if (isOnlyDevCdsDk(name)) continue;

    blocking.push({ name, severity: sev, nodes: Array.isArray(info.nodes) ? info.nodes : [] });
}

if (blocking.length > 0) {
    console.error('Blocking high/critical runtime vulnerabilities found:');
    console.error(JSON.stringify(blocking, null, 2));
    process.exit(1);
}

console.log('Runtime audit passed: 0 blocking high/critical vulnerabilities.');
