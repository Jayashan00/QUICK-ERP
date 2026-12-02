package com.quickerp.core;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.Test;

class StateStoreTenantOwnershipTest {
    private final ObjectMapper mapper = new ObjectMapper();

    @Test
    void posTransactionsAcceptTheirOwnNestedScopeAndRejectConflictingOwners() throws Exception {
        var scoped = mapper.readTree("{\"scope\":{\"tenantId\":\"tenant-a\",\"branchId\":\"branch-a\"}}");
        var matched = mapper.readTree("{\"tenantId\":\"tenant-a\",\"scope\":{\"tenantId\":\"tenant-a\"}}");
        var mismatched = mapper.readTree("{\"tenantId\":\"tenant-a\",\"scope\":{\"tenantId\":\"tenant-b\"}}");
        assertTrue(StateStore.transactionBelongsToTenant("pos.sales", scoped, "tenant-a"));
        assertTrue(StateStore.transactionBelongsToTenant("pos.refunds", matched, "tenant-a"));
        assertFalse(StateStore.transactionBelongsToTenant("pos.sales", scoped, "tenant-b"));
        assertFalse(StateStore.transactionBelongsToTenant("pos.refunds", mismatched, "tenant-a"));
        assertFalse(StateStore.transactionBelongsToTenant("sales.invoices", scoped, "tenant-a"));
    }
}
