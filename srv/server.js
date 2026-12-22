'use strict';

const dns = require('node:dns');
const cds = require('@sap/cds');

// Load local .env automatically (Node 22+ built-in) without failing if absent
try {
    if (typeof process.loadEnvFile === 'function') {
        process.loadEnvFile();
    }
} catch {
    // No .env file present
}

// Ensure custom DNS servers (e.g. for MongoDB Atlas mongodb+srv:// queryTxt timeouts)
// are active before the database service connects.
const mongoDns = cds.env.requires?.['anubhav-mongo']?.dnsServers;
if (Array.isArray(mongoDns) && mongoDns.length) {
    dns.setServers(mongoDns);
}

module.exports = cds.server;
