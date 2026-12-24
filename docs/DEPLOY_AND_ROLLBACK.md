# Deployment & Rollback Procedure

## Required Environment Variables (Production)
- `NODE_ENV=production`
- `JWT_SECRET` — strong random string (`openssl rand -hex 32`, minimum 32 chars)
- `APP_URL` — public HTTPS URL (e.g., `https://contractmanagement.example.com`)
- `TRUST_PROXY=1` — when running behind Render / a single reverse proxy
- `BUSINESS_TIMEZONE` — e.g., `Asia/Kolkata` or `UTC`
- `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` — TLS-capable SMTP credentials
- `CDS_REQUIRES_DB_CREDENTIALS_HOST`, `PORT`, `DATABASE`, `USER`, `PASSWORD` — Supabase PostgreSQL pooler credentials
- `ALERT_WEBHOOK_URL` *(optional)* — receives redacted JSON error alerts

## Deploy Procedure
1. Ensure CI passes on the release commit (`npm ci`, `cds compile`, `npm audit --audit-level=critical`, `npm test`, `npx cds build --production`).
2. Take a PostgreSQL backup/snapshot before applying schema changes (Supabase Dashboard → Backups, or `pg_dump`).
3. Apply **additive, non-destructive** schema migrations (never run destructive drops against live data).
4. Push/promote the release tag/commit to `main` to trigger Render deployment.
5. Verify health check:
   ```bash
   curl -fsS https://<APP_URL>/healthz
   # Expected: {"status":"ok","db":"ok",...}
   ```
6. Smoke test: sign in as Admin, open a Contract, verify `/odata/v4/contracts/CustomerContracts` returns 200.

## First-Time Admin Bootstrap
```bash
ADMIN_USERNAME=admin ADMIN_EMAIL=admin@yourco.com ADMIN_PASSWORD='<strong-password>' \
  CDS_ENV=supabase node scripts/create-admin.js
```

## Rollback Procedure
1. **Application rollback**: In Render Dashboard → Deploys → select the previous known-good deploy → **Rollback / Redeploy**.
2. **Database rollback**: Because migrations are additive (`ADD COLUMN IF NOT EXISTS`, `CREATE TABLE IF NOT EXISTS`), older app code normally runs safely without rolling back the DB. Only if data corruption occurred:
   - Put the service in maintenance mode / pause traffic.
   - Restore the pre-deploy Supabase snapshot / `pg_dump` backup into a staging database first to verify row counts.
   - Swap or restore into production and re-verify `GET /health`.
3. Post an incident note with root cause and verification timestamp.
