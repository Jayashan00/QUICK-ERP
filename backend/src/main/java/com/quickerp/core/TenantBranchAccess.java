package com.quickerp.core;

import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.util.LinkedHashSet;
import java.util.Set;

final class TenantBranchAccess {
    private TenantBranchAccess() {}

    static boolean isAdministrator(Principal principal) {
        return !principal.superAdmin() && "role-001".equals(principal.roleId());
    }

    static Set<String> administratorBranches(Connection connection, Principal principal) throws SQLException {
        Set<String> result = new LinkedHashSet<>();
        try (PreparedStatement statement = Sql.prepare(connection,
                "SELECT record_id FROM erp_records WHERE tenant_id = ? AND collection = 'core.branches' "
                        + "AND NOT deleted AND COALESCE(data->>'isActive', 'true') = 'true'",
                principal.tenantId());
             ResultSet rows = statement.executeQuery()) {
            while (rows.next()) result.add(rows.getString(1));
        }
        return result;
    }
}
