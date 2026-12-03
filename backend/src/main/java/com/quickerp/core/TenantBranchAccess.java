package com.quickerp.core;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashSet;
import java.util.Set;

public final class TenantBranchAccess {
    private TenantBranchAccess() {}

    public static boolean isAdministrator(Principal principal) {
        return !principal.superAdmin() && "role-001".equals(principal.roleId());
    }

    public static Set<String> administratorBranches(Connection connection, Principal principal) throws SQLException {
        Set<String> result = new LinkedHashSet<>();
        try (PreparedStatement statement = Sql.prepare(connection,
                "SELECT record_id FROM erp_records WHERE tenant_id = ? AND collection = 'core.branches' "
                        + "AND record_id NOT IN ('__all__', '__order__', '__value__') AND NOT deleted "
                        + "AND COALESCE(data->>'isActive', 'true') = 'true'",
                principal.tenantId());
             ResultSet rows = statement.executeQuery()) {
            while (rows.next()) result.add(rows.getString(1));
        }
        return result;
    }
}
