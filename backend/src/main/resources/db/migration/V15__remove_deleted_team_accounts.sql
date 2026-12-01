-- Earlier tenant user deletion only deactivated the login. Remove accounts whose
-- user record is already a delete tombstone, while retaining sync and audit history.
DELETE FROM revoked_tokens token
USING app_users account, erp_records record
WHERE token.user_id = account.id
  AND record.tenant_id = account.tenant_id
  AND record.collection = 'core.users'
  AND record.record_id = account.id
  AND record.deleted
  AND account.status = 'inactive'
  AND NOT account.super_admin;

DELETE FROM app_users account
USING erp_records record
WHERE record.tenant_id = account.tenant_id
  AND record.collection = 'core.users'
  AND record.record_id = account.id
  AND record.deleted
  AND account.status = 'inactive'
  AND NOT account.super_admin;
