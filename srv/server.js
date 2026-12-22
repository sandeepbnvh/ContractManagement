'use strict';

const dns = require('node:dns');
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

// Configure MongoDB Atlas from MONGODB_URI (e.g., on Render / cloud hosts without .cdsrc-private.json)
if (process.env.MONGODB_URI) {
    const mongoConf = {
        kind: 'anubhav-mongo',
        impl: '@anubhav-cap-js/mongo',
        url: process.env.MONGODB_URI.trim(),
        dbName: process.env.MONGODB_DB_NAME || 'contractmanagement',
        autoDeploy: process.env.MONGODB_AUTO_DEPLOY === 'true',
        dnsServers: ['8.8.8.8', '1.1.1.1']
    };
    cds.env.requires['anubhav-mongo'] = mongoConf;
    cds.env.requires.db = mongoConf;

    // On non-BTP hosts (like Render) with no XSUAA binding, keep custom JWT auth
    if (!process.env.VCAP_SERVICES) {
        cds.env.requires.auth = {
            kind: 'custom',
            impl: 'srv/custom-auth.js'
        };
    }
}

// Ensure custom DNS servers (e.g. for MongoDB Atlas mongodb+srv:// queryTxt timeouts)
// are active before the database service connects.
const mongoDns = cds.env.requires?.['anubhav-mongo']?.dnsServers;
if (Array.isArray(mongoDns) && mongoDns.length) {
    dns.setServers(mongoDns);
}

// Serve Contract Management UI statically (minified dist/ in production if built,
// otherwise webapp/) and redirect bare root URL (/) directly to the UI app
cds.on('bootstrap', (app) => {
    const uiDist = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'dist');
    const uiSrc = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp');
    const uiDir = (process.env.NODE_ENV === 'production' && fs.existsSync(uiDist)) ? uiDist : uiSrc;
    app.use('/contractmanagementui', express.static(uiDir));
    app.get('/', (req, res) => {
        res.redirect('/contractmanagementui/index.html');
    });
});

module.exports = cds.server;
