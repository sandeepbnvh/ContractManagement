# `scripts/test-data/` — Repeatable Real-Database Test Data & Scenario Runner

Generates, verifies, and safely cleans up realistic `TESTERP-2026` master, GST/TDS, and transactional records in the development/test database (`sqlite.db` or `CDS_ENV=supabase` PostgreSQL) while **preserving all pre-existing user records**.

## Safety Rules
1. Hard-aborts if `NODE_ENV=production` or `CDS_ENV=production`.
2. Tracks every generated ID in `scripts/test-data/.manifest.json`.
3. `cleanup.js` deletes **only** manifest-tracked `TESTERP-2026` records in reverse foreign-key order and never drops tables or touches non-test records.

## Commands

```bash
# Default (local SQLite)
npm run test:data:seed
npm run test:data:scenarios
npm run test:data:verify
npm run test:data:cleanup
npm run test:data:reset

# Supabase PostgreSQL (development/test)
CDS_ENV=supabase npm run test:data:seed
CDS_ENV=supabase npm run test:data:scenarios
CDS_ENV=supabase npm run test:data:verify
CDS_ENV=supabase npm run test:data:cleanup
```
