'use strict';

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cds = require('@sap/cds');

// Load local .env automatically (Node 22+ built-in) without failing if absent
try {
    if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile();
    }
} catch {
    // No .env file present
}

// Configure PostgreSQL (e.g., Supabase / Render Postgres) from DATABASE_URL
if (process.env.DATABASE_URL) {
    const pgUrl = new URL(process.env.DATABASE_URL.trim());
    const pgConf = {
        kind: 'postgres',
        credentials: {
            host: pgUrl.hostname,
            port: Number(pgUrl.port || 5432),
            database: pgUrl.pathname.replace(/^\//, '') || 'postgres',
            user: decodeURIComponent(pgUrl.username),
            password: decodeURIComponent(pgUrl.password),
            ssl: process.env.PG_SSL === 'false' ? false : { rejectUnauthorized: false }
        },
        pool: {
            acquireTimeoutMillis: 15000,
            min: 0,
            max: 10
        }
    };
    cds.env.requires.postgres = pgConf;
    cds.env.requires.db = pgConf;

    // On non-BTP hosts (like Render) with no XSUAA binding, keep custom JWT auth
    if (!process.env.VCAP_SERVICES) {
        cds.env.requires.auth = {
            kind: 'custom',
            impl: 'srv/custom-auth.js'
        };
    }
}

// Serve Contract Management UI statically at / (minified dist/ in production if built,
// otherwise webapp/). Keep /contractmanagementui mounted for existing bookmarks.
cds.on('bootstrap', (app) => {
    const uiDist = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'dist');
    const uiSrc = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp');
    const uiDir = (process.env.NODE_ENV === 'production' && fs.existsSync(uiDist)) ? uiDist : uiSrc;
    app.use('/', express.static(uiDir));
});

module.exports = cds.server;
