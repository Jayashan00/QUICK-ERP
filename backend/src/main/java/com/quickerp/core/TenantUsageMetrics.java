package com.quickerp.core;

import com.fasterxml.jackson.databind.JsonNode;
import java.sql.Connection;
import java.sql.SQLException;

/** Server-side tenant usage counts shared with platform management and platform AI. */
public final class TenantUsageMetrics {
    private TenantUsageMetrics() {}

    public static long currentUsers(Connection connection, String tenantId, JsonNode entitlements, JsonNode admin)
            throws SQLException {
        boolean includeAdmin = entitlements.path("limits").path("includeAdminInUserLimit").asBoolean(false);
        String adminEmail = admin.path("email").asText(null);
        return includeAdmin
                ? Sql.queryLong(connection, "SELECT COUNT(*) FROM app_users WHERE tenant_id = ? AND super_admin = FALSE AND status <> 'inactive'", tenantId)
                : Sql.queryLong(connection, "SELECT COUNT(*) FROM app_users WHERE tenant_id = ? AND super_admin = FALSE AND status <> 'inactive' AND role_id <> 'role-001' AND (email <> CAST(? AS text) OR CAST(? AS text) IS NULL)", tenantId, adminEmail, adminEmail);
    }

    /** Counts live branch metadata, accounting for legacy list storage without double-counting records. */
    public static long currentBranches(Connection connection, String tenantId) throws SQLException {
        return Sql.queryLong(connection, """
                WITH source AS (
                  SELECT record_id,data FROM erp_records
                  WHERE tenant_id=? AND collection='core.branches' AND NOT deleted AND data IS NOT NULL
                ), logical AS (
                  SELECT data AS doc FROM source
                  WHERE record_id NOT IN ('__all__','__order__','__value__') AND jsonb_typeof(data)='object'
                  UNION ALL
                  SELECT item.doc FROM source s
                  CROSS JOIN LATERAL jsonb_array_elements(
                    CASE WHEN s.record_id='__all__' AND jsonb_typeof(s.data)='array' THEN s.data ELSE '[]'::jsonb END
                  ) AS item(doc)
                  WHERE s.record_id='__all__'
                    AND NOT EXISTS (SELECT 1 FROM source WHERE record_id NOT IN ('__all__','__order__','__value__'))
                )
                SELECT COUNT(*) FROM logical WHERE doc->>'tenantId'=?
                """, tenantId, tenantId);
    }
}
