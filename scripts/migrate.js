'use strict';

try {
    if (typeof process.loadEnvFile === 'function') process.loadEnvFile();
} catch {
    // No .env file
}

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const cds = require('@sap/cds');

function splitSqlStatements(sql) {
    // Strip single-line `--` comments and split on `;` outside single quotes
    const statements = [];
    let current = '';
    let inSingleQuote = false;
    const lines = sql.split(/\r?\n/);

    for (const line of lines) {
        const trimmed = line.trim();
        if (!inSingleQuote && trimmed.startsWith('--')) continue;
        for (let i = 0; i < line.length; i++) {
            const ch = line[i];
            const next = line[i + 1];
            if (!inSingleQuote && ch === '-' && next === '-') {
                break; // rest of line is comment
            }
            if (ch === "'") {
                if (inSingleQuote && next === "'") {
                    current += "''";
                    i++;
                    continue;
                }
                inSingleQuote = !inSingleQuote;
            }
            if (ch === ';' && !inSingleQuote) {
                if (current.trim()) statements.push(current.trim());
                current = '';
            } else {
                current += ch;
            }
        }
        current += '\n';
    }
    if (current.trim()) statements.push(current.trim());
    return statements;
}

function sha256(text) {
    return crypto.createHash('sha256').update(text, 'utf8').digest('hex');
}

async function runMigrations({ db, migrationsDir = path.resolve(__dirname, '../db/migrations') } = {}) {
    let ownDb = false;
    if (!db) {
        if (cds.env?.requires?.db?.credentials?.ssl && process.env.PG_SSL_CA_PATH) {
            const sslCa = fs.readFileSync(process.env.PG_SSL_CA_PATH, 'utf8');
            if (sslCa) cds.env.requires.db.credentials.ssl.ca = sslCa;
        }
        db = await cds.connect.to('db');
        ownDb = true;
    }

    try {
        await db.run(`
            CREATE TABLE IF NOT EXISTS schema_migrations (
                version VARCHAR(255) PRIMARY KEY,
                checksum VARCHAR(64) NOT NULL,
                applied_at VARCHAR(64) NOT NULL
            )
        `);

        const appliedRows = await db.run('SELECT version, checksum FROM schema_migrations ORDER BY version ASC');
        const appliedMap = new Map(appliedRows.map(r => [r.version, r.checksum]));

        const files = fs.existsSync(migrationsDir)
            ? fs.readdirSync(migrationsDir).filter(f => f.endsWith('.sql')).sort()
            : [];

        const applied = [];
        const skipped = [];

        for (const file of files) {
            const fullPath = path.join(migrationsDir, file);
            const sql = fs.readFileSync(fullPath, 'utf8');
            const checksum = sha256(sql);

            if (appliedMap.has(file)) {
                const recorded = appliedMap.get(file);
                if (recorded !== checksum) {
                    throw new Error(
                        `Migration '${file}' checksum mismatch: expected ${recorded}, got ${checksum}. Do not edit applied migrations.`
                    );
                }
                skipped.push(file);
                continue;
            }

            const statements = splitSqlStatements(sql);
            const tx = db.tx();
            try {
                for (const stmt of statements) {
                    await tx.run(stmt);
                }
                const isPg = db.kind === 'postgres';
                const insertSql = isPg
                    ? 'INSERT INTO schema_migrations (version, checksum, applied_at) VALUES ($1, $2, $3)'
                    : 'INSERT INTO schema_migrations (version, checksum, applied_at) VALUES (?, ?, ?)';
                await tx.run(insertSql, [file, checksum, new Date().toISOString()]);
                await tx.commit();
            } catch (err) {
                await tx.rollback();
                throw new Error(`Migration '${file}' failed: ${err.message}`, { cause: err });
            }
            applied.push(file);
        }

        return { applied, skipped };
    } finally {
        if (ownDb) await db.disconnect();
    }
}

if (require.main === module) {
    runMigrations()
        .then(({ applied, skipped }) => {
            console.log(`Migrations complete. Applied: ${applied.length} (${applied.join(', ') || 'none'}), Skipped: ${skipped.length}`);
        })
        .catch((err) => {
            console.error(err);
            process.exit(1);
        });
}

module.exports = { runMigrations, splitSqlStatements };
