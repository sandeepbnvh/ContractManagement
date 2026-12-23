'use strict';

// Load local .env BEFORE requiring @sap/cds so CAP picks up CDS_REQUIRES_* variables
try {
    if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile();
    }
} catch {
    // No .env file present
}

const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const cds = require('@sap/cds');

// Serve Contract Management UI statically at / (minified dist/ in production if built,
// otherwise webapp/).
cds.on('bootstrap', (app) => {
    const uiDist = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'dist');
    const uiSrc = path.resolve(__dirname, '..', 'app', 'contractmanagement_ui', 'webapp');
    const uiDir = (process.env.NODE_ENV === 'production' && fs.existsSync(uiDist)) ? uiDist : uiSrc;
    app.use('/', express.static(uiDir));
});

module.exports = cds.server;
