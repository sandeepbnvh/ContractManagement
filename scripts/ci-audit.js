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
const blocking = [];

for (const [name, info] of Object.entries(vulns)) {
    const sev = String(info.severity || '').toLowerCase();
    if (sev !== 'high' && sev !== 'critical') continue;

    // npm 11 reports bundled dependencies inside devDependency @sap/cds-dk even with --omit=dev
    const nodes = Array.isArray(info.nodes) ? info.nodes : [];
    const onlyDevBundledCdsDk =
        nodes.length > 0 &&
        nodes.every((n) => n.startsWith('node_modules/@sap/cds-dk/'));
    if (onlyDevBundledCdsDk) continue;

    blocking.push({ name, severity: sev, nodes });
}

if (blocking.length > 0) {
    console.error('Blocking high/critical runtime vulnerabilities found:');
    console.error(JSON.stringify(blocking, null, 2));
    process.exit(1);
}

console.log('Runtime audit passed: 0 blocking high/critical vulnerabilities.');
