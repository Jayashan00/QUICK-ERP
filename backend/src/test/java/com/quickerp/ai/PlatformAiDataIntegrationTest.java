package com.quickerp.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickerp.ai.AiModels.AccessContext;
import com.quickerp.ai.platform.PlatformAiTools;
import com.quickerp.core.Db;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Statement;
import java.util.Comparator;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.postgresql.ds.PGSimpleDataSource;
import static org.junit.jupiter.api.Assertions.*;

@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class PlatformAiDataIntegrationTest {
    private final String schema = "platform_ai_" + UUID.randomUUID().toString().replace("-", "");
    private final ObjectMapper mapper = new ObjectMapper();
    private PGSimpleDataSource source;
    private PlatformAiTools tools;
    private final AccessContext admin = new AccessContext("platform", "admin", "role-003", Set.of("*"), Set.of("platform"), List.of(), null);

    @BeforeAll void setup() throws Exception {
        String url = System.getenv("QUICKERP_TEST_DB_URL");
        Assumptions.assumeTrue(url != null && !url.isBlank(), "Set QUICKERP_TEST_DB_URL for PostgreSQL tests.");
        PGSimpleDataSource root = new PGSimpleDataSource(); root.setURL(url);
        try (Connection c = root.getConnection(); Statement s = c.createStatement()) { s.execute("CREATE SCHEMA " + schema); }
        source = new PGSimpleDataSource(); source.setURL(url); source.setCurrentSchema(schema);
        try (var paths = Files.list(Path.of("src/main/resources/db/migration"));
             Connection c = source.getConnection(); Statement s = c.createStatement()) {
            for (Path migration : paths.sorted(Comparator.comparingInt(p -> Integer.parseInt(p.getFileName().toString().replaceAll("^V(\\d+)__.*", "$1")))).toList())
                s.execute(Files.readString(migration));
            s.execute("INSERT INTO tenants(id,name,status,profile,subscription_plan) VALUES "
                    + "('company-a','Active Company','active','{\"subscription\":{\"plan\":\"starter\"},\"entitlements\":{\"limits\":{\"maxUsers\":5,\"maxBranches\":3}}}','starter'),"
                    + "('company-b','Pending Company','pending','{}','business'),"
                    + "('company-c','Expired Company','active','{\"subscription\":{\"expiry\":\"2020-01-01\"}}','custom')");
            s.execute("INSERT INTO app_users(id,tenant_id,email,role_id,status,profile) VALUES "
                    + "('user-a','company-a','a@example.test','role-sales','active','{}'),"
                    + "('user-inactive','company-a','inactive@example.test','role-sales','inactive','{}'),"
                    + "('admin-a','company-a','admin@example.test','role-001','active','{}')");
            s.execute("INSERT INTO erp_records(tenant_id,collection,record_id,data,deleted,change_seq) VALUES "
                    + "('company-a','core.branches','branch-a','{\"id\":\"branch-a\",\"tenantId\":\"company-a\"}',false,nextval('erp_change_seq')),"
                    + "('company-a','core.branches','__all__','[{\"id\":\"branch-a\",\"tenantId\":\"company-a\"}]',false,nextval('erp_change_seq')),"
                    + "('company-a','core.branches','branch-deleted','{\"id\":\"branch-deleted\",\"tenantId\":\"company-a\"}',true,nextval('erp_change_seq'))");
        }
        tools = new PlatformAiTools(new Db(source), mapper);
    }

    @AfterAll void cleanup() throws Exception {
        if (source == null) return;
        try (Connection c = source.getConnection(); Statement s = c.createStatement()) { s.execute("DROP SCHEMA " + schema + " CASCADE"); }
    }

    @Test void countsAndTenantSubscriptionComeFromPlatformRows() {
        var overview = tools.execute("get_platform_overview", mapper.createObjectNode(), admin);
        assertEquals(3, overview.path("data").path("totalTenants").asInt());
        assertEquals(1, overview.path("data").path("expiredTenants").asInt());
        var detail = tools.execute("get_tenant_subscription_summary", mapper.createObjectNode().put("name", "Pending Company"), admin);
        assertEquals(1, detail.path("count").asInt());
        assertEquals("business", detail.path("data").get(0).path("plan").asText());
        assertEquals("pending", detail.path("data").get(0).path("status").asText());
        var usage = tools.execute("get_platform_usage_summary", mapper.createObjectNode().put("name", "Active Company"), admin);
        assertEquals(1, usage.path("count").asInt());
        assertEquals(1, usage.path("totals").path("currentUsers").asInt());
        assertEquals(1, usage.path("totals").path("currentBranches").asInt());
        assertEquals(5, usage.path("data").get(0).path("maxUsers").asInt());
    }
}
