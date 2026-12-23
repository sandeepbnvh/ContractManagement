-- Safe migration: ensure existing users created before `isApproved` was added
-- are not locked out. Run once during upgrade if existing rows have NULL.
-- Note: Login handler treats NULL/undefined as allowed and only blocks explicit false.

UPDATE contractmanagement_users
SET isapproved = true
WHERE isapproved IS NULL;
