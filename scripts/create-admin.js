'use strict';

/**
 * One-time bootstrap script to create the first Administrator account.
 * No default password is provided — password MUST be supplied via
 * ADMIN_PASSWORD env var or interactive prompt when run in a terminal.
 *
 * Usage:
 *   ADMIN_USERNAME=admin ADMIN_EMAIL=admin@example.com ADMIN_PASSWORD='...' node scripts/create-admin.js
 *   (Optional: CDS_ENV=supabase to target production Postgres)
 */

const cds = require('@sap/cds');
const readline = require('node:readline');
const { hashPassword, validatePasswordPolicy } = require('../srv/handlers/auth-helper');

async function createFirstAdmin({ username, email, password, firstName, lastName, db } = {}) {
    const cleanUsername = String(username || '').trim();
    const cleanEmail = String(email || '').trim();
    const cleanPassword = String(password || '');

    if (!cleanUsername || !cleanEmail) {
        throw new Error('Both username and email are required to create the first Admin.');
    }
    if (!cleanPassword) {
        throw new Error('A password is required (no default password is allowed). Set ADMIN_PASSWORD or enter it when prompted.');
    }

    const pwCheck = validatePasswordPolicy(cleanPassword);
    if (!pwCheck.valid) {
        throw new Error(pwCheck.reason);
    }

    const targetDb = db || await cds.connect.to('db');
    const { Users } = cds.entities('contractmanagement');

    const existingAdmin = await targetDb.run(
        SELECT.one.from(Users).columns('ID', 'username').where({ userType_code: 'ADMIN' })
    );
    if (existingAdmin) {
        throw new Error(`An Administrator account already exists ('${existingAdmin.username}'). This bootstrap command can only run once.`);
    }

    const existingUser = await targetDb.run(
        SELECT.one.from(Users).columns('ID').where({ username: cleanUsername })
    );
    if (existingUser) {
        throw new Error(`Username '${cleanUsername}' is already taken.`);
    }

    const id = cds.utils.uuid();
    const record = {
        ID: id,
        username: cleanUsername,
        password: hashPassword(cleanPassword),
        email: cleanEmail,
        firstName: (firstName || '').trim() || null,
        lastName: (lastName || '').trim() || null,
        userType_code: 'ADMIN',
        isApproved: true
    };

    await targetDb.run(INSERT.into(Users).entries(record));

    return {
        ID: id,
        username: cleanUsername,
        email: cleanEmail,
        userType_code: 'ADMIN',
        isApproved: true
    };
}

function parseArgs(argv) {
    const args = {};
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (a === '--username' && argv[i + 1]) args.username = argv[++i];
        else if (a === '--email' && argv[i + 1]) args.email = argv[++i];
        else if (a === '--first-name' && argv[i + 1]) args.firstName = argv[++i];
        else if (a === '--last-name' && argv[i + 1]) args.lastName = argv[++i];
    }
    return args;
}

function promptPassword(question) {
    return new Promise((resolve) => {
        const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
        rl.question(question, (answer) => {
            rl.close();
            resolve(answer);
        });
    });
}

if (require.main === module) {
    (async () => {
        try {
            if (typeof process.loadEnvFile === 'function') {
                try { process.loadEnvFile(); } catch { /* ignore */ }
            }
            const cli = parseArgs(process.argv.slice(2));
            const username = cli.username || process.env.ADMIN_USERNAME;
            const email = cli.email || process.env.ADMIN_EMAIL;
            let password = process.env.ADMIN_PASSWORD;
            if (!password && process.stdin.isTTY) {
                password = await promptPassword('Enter password for first Admin: ');
            }

            await cds.load(['db', 'srv']);
            const db = await cds.connect.to('db');
            const created = await createFirstAdmin({
                username,
                email,
                password,
                firstName: cli.firstName || process.env.ADMIN_FIRST_NAME,
                lastName: cli.lastName || process.env.ADMIN_LAST_NAME,
                db
            });
            console.log(`Created first Admin user '${created.username}' (${created.email}) [ID: ${created.ID}]`);
            process.exit(0);
        } catch (err) {
            console.error(`Error: ${err.message}`);
            process.exit(1);
        }
    })();
}

module.exports = { createFirstAdmin };
