CREATE TABLE login_activity (
    id VARCHAR(64) PRIMARY KEY,
    tenant_id VARCHAR(100) NOT NULL REFERENCES tenants(id) ON DELETE CASCADE,
    user_id VARCHAR(100) NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    token_version BIGINT,
    status VARCHAR(12) NOT NULL CHECK (status IN ('active', 'failed', 'revoked')),
    ip_address VARCHAR(100) NOT NULL,
    user_agent VARCHAR(512) NOT NULL,
    login_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    last_activity_at TIMESTAMPTZ NOT NULL DEFAULT now(),
    expires_at TIMESTAMPTZ,
    CHECK ((status = 'failed' AND expires_at IS NULL) OR (status <> 'failed' AND expires_at IS NOT NULL))
);
CREATE INDEX ix_login_activity_tenant_time ON login_activity(tenant_id, login_at DESC);
CREATE INDEX ix_login_activity_user_status ON login_activity(user_id, status);
