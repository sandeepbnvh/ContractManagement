'use strict';

const cds = require('@sap/cds');

/**
 * Acquires a PostgreSQL row-level `FOR UPDATE` lock inside the active CAP transaction.
 * No-op on SQLite (which serializes writers at the database level).
 */
async function lockRowForUpdate(entity, id) {
    if (!entity || !id || cds.db?.kind !== 'postgres') return;
    const tableName = String(entity.name || '').replace(/\./g, '_').toLowerCase();
    if (!tableName) return;
    await cds.db.run(`SELECT "id" FROM "${tableName}" WHERE "id" = $1 FOR UPDATE`, [id]);
}

module.exports = { lockRowForUpdate };
