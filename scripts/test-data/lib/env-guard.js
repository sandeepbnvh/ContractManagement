'use strict';

const fs = require('node:fs');
const path = require('node:path');

// Load .env before requiring @sap/cds
try {
    if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile();
    }
} catch {
    // ignore missing .env
}

const cds = require('@sap/cds');

const MANIFEST_PATH = path.resolve(__dirname, '..', '.manifest.json');
const PREFIX = 'TESTERP-2026';

function assertNonProduction() {
    if (process.env.NODE_ENV === 'production' || process.env.CDS_ENV === 'production') {
        throw new Error('SAFETY ABORT: test-data scripts must NEVER run in production.');
    }
}

async function connectTestDb() {
    assertNonProduction();
    const csn = await cds.load(['db', 'srv']);
    cds.model = csn;
    const db = await cds.connect.to('db');
    const kind = db.kind || cds.env.requires?.db?.kind || 'unknown';
    const host = cds.env.requires?.db?.credentials?.host || cds.env.requires?.db?.credentials?.url || 'local';
    console.log(`[test-data] Connected DB: kind=${kind}, env=${process.env.CDS_ENV || 'development'}, target=${host}`);
    return { db, kind, entities: cds.reflect(csn).entities('contractmanagement') };
}

function loadManifest() {
    if (!fs.existsSync(MANIFEST_PATH)) {
        return { prefix: PREFIX, createdAt: new Date().toISOString(), ids: {} };
    }
    return JSON.parse(fs.readFileSync(MANIFEST_PATH, 'utf8'));
}

function saveManifest(manifest) {
    manifest.updatedAt = new Date().toISOString();
    fs.writeFileSync(MANIFEST_PATH, JSON.stringify(manifest, null, 2));
}

function trackId(manifest, entityName, id) {
    if (!id) return;
    if (!manifest.ids[entityName]) manifest.ids[entityName] = [];
    if (!manifest.ids[entityName].includes(id)) manifest.ids[entityName].push(id);
}

module.exports = {
    PREFIX,
    MANIFEST_PATH,
    assertNonProduction,
    connectTestDb,
    loadManifest,
    saveManifest,
    trackId
};
