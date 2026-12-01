package com.quickerp.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickerp.web.AdminController;
import com.quickerp.web.AuthInterceptor;
import java.io.FileInputStream;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.Statement;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.Assumptions;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.TestInstance;
import org.postgresql.ds.PGSimpleDataSource;
import org.springframework.mock.web.MockHttpServletRequest;
import org.yaml.snakeyaml.Yaml;

/**
 * A new installation starts with ONE Super Admin and a login-less company template, nothing else.
 * Companies are created later by the Super Admin and receive the template's roles and settings.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class ProductionSeedIntegrationTest {

    private static final String PASSWORD = "Starter#Pass2026";
    private final ObjectMapper mapper = new ObjectMapper();
    private final String schema = "it_prod_" + UUID.randomUUID().toString().replace("-", "").substring(0, 10);
    private final PasswordHasher hasher = new PasswordHasher() {
        @Override public String hash(String raw) { return "test:" + Hashing.sha256(raw); }
        @Override public boolean matches(String raw, String hash) { return raw != null && hash != null && hash.equals(hash(raw)); }
    };
    private PGSimpleDataSource dataSource;
    private Db db;
    private AuthService auth;
    private StateStore store;
    private ProvisioningService provisioning;
    private SeedService.Result seeded;

    @BeforeAll
    @SuppressWarnings("unchecked")
    void setUp() throws Exception {
        String url = System.getenv("QUICKERP_TEST_DB_URL");
        Assumptions.assumeTrue(url != null && !url.isBlank(), "Set QUICKERP_TEST_DB_URL to run the database tests.");
        PGSimpleDataSource admin = new PGSimpleDataSource();
        admin.setURL(url);
        try (Connection c = admin.getConnection(); Statement s = c.createStatement()) { s.execute("CREATE SCHEMA " + schema); }
        dataSource = new PGSimpleDataSource();
        dataSource.setURL(url);
        dataSource.setCurrentSchema(schema);
        // Every migration, in version order (V10 after V9), exactly as Flyway applies them in production.
        List<Path> migrations;
        try (var files = Files.list(Path.of("src/main/resources/db/migration"))) {
            migrations = files.sorted(Comparator.comparingInt(p -> Integer.parseInt(p.getFileName().toString().replaceAll("^V(\\d+)__.*", "$1")))).toList();
        }
        try (Connection c = dataSource.getConnection(); Statement s = c.createStatement()) {
            for (Path migration : migrations) s.execute(Files.readString(migration));
        }
        db = new Db(dataSource);
        Map<String, Object> app = (Map<String, Object>) ((Map<String, Object>) new Yaml().load(new FileInputStream("src/main/resources/application.yml"))).get("app");
        List<String> copy = (List<String>) ((Map<String, Object>) app.get("provision")).get("copy-collections");
        CoreSettings settings = new CoreSettings("integration-test-secret-that-is-long-enough", 24, "", 10, 15,
                5_242_880, 1000, true, Set.of("support.tickets"), Set.of(), Set.of("storefront.orders", "storefront.reviews"),
                1000, copy, "https://erp.example/reset-password", 20_971_520);
        AccessRules access = new AccessRules(mapper);
        auth = new AuthService(db, mapper, hasher, new TokenService(settings.jwtSecret(), 24, mapper), access, settings, new MfaService(db, mapper, access));
        store = new StateStore(db, mapper, settings, hasher, access, new AccessPolicy(List.of(), Set.of(), Set.of()));
        provisioning = new ProvisioningService(db, mapper, hasher, settings);
        // The production seed files, with demo data switched off (as on the live server).
        try (InputStream accounts = new FileInputStream("src/main/resources/seed/seed-data.json");
             InputStream starter = new FileInputStream("src/main/resources/seed/starter-data.json")) {
            seeded = new SeedService(db, mapper, hasher).seedIfEmpty(accounts, starter, PASSWORD, false, copy);
        }
    }

    @AfterAll
    void tearDown() throws Exception {
        if (dataSource == null) return;
        PGSimpleDataSource admin = new PGSimpleDataSource();
        admin.setURL(System.getenv("QUICKERP_TEST_DB_URL"));
        try (Connection c = admin.getConnection(); Statement s = c.createStatement()) { s.execute("DROP SCHEMA " + schema + " CASCADE"); }
    }

    @Test
    void aNewInstallationHasOnlyTheSuperAdmin() throws Exception {
        assertEquals(1, seeded.users());
        Map<String, Object> facts = db.tx(c -> Map.<String, Object>of(
                "users", Sql.queryLong(c, "SELECT COUNT(*) FROM app_users"),
                "superAdmin", Sql.queryLong(c, "SELECT COUNT(*) FROM app_users WHERE email = 'superadmin@vyroerp.com' AND super_admin AND tenant_id = 'platform'"),
                "tenants", Sql.queryLong(c, "SELECT COUNT(*) FROM tenants"),
                "templateStatus", Sql.queryString(c, "SELECT status FROM tenants WHERE id = 'tenant-template'"),
                "templateRoles", Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-template' AND collection = 'core.roles'"),
                "templateUsers", Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-template' AND collection = 'core.users'"),
                "recordsOutsideTemplate", Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id <> 'tenant-template'"),
                "demoTenantMentions", Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE data::text LIKE '%\"tenant-001\"%'")));
        System.out.println("PRODUCTION SEED FACTS: " + facts);
        assertEquals(1L, facts.get("users"));
        assertEquals(1L, facts.get("superAdmin"));
        assertEquals(2L, facts.get("tenants"));
        assertEquals("template", facts.get("templateStatus"));
        assertTrue((Long) facts.get("templateRoles") > 0);
        assertEquals(0L, facts.get("templateUsers"));
        assertEquals(0L, facts.get("recordsOutsideTemplate"));
        assertEquals(0L, facts.get("demoTenantMentions"));
        assertTrue(auth.login("superadmin@vyroerp.com", PASSWORD, "10.0.0.1").token() != null);
        // The old demo accounts no longer exist.
        assertThrows(ApiException.class, () -> auth.login("admin@quickerp.test", PASSWORD, "10.0.0.2"));
    }

    @Test
    void theSuperAdminCreatesAnEmptyCompanyWithAWorkingAdministrator() throws Exception {
        Principal superAdmin = auth.authenticate(auth.login("superadmin@vyroerp.com", PASSWORD, "10.0.0.3").token());
        ProvisioningService.ProvisionResult result = provisioning.provision(superAdmin, "tenant-ab12cd34",
                new ProvisioningService.ProvisionRequest("Lanka Traders", "Nimal Perera", "owner@lanka.lk", "Owner#Pass2026", null));
        assertTrue(result.copiedCollections().isEmpty());

        // The company admin signs in with the system administrator role.
        Principal owner = auth.authenticate(auth.login("owner@lanka.lk", "Owner#Pass2026", "10.0.0.4").token());
        assertEquals("tenant-ab12cd34", owner.tenantId());
        assertFalse(owner.superAdmin());
        StateStore.StateView view = store.load(owner);
        long roles = view.records().stream().filter(r -> r.collection().equals("core.roles")).count();
        assertEquals(1, roles, "only the administrator role is created");
        db.tx(c -> {
            assertEquals(1L, Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-ab12cd34' AND collection = 'core.roles'"));
            assertEquals(0L, Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-ab12cd34' AND collection NOT IN ('core.roles', 'core.users', 'core.auditEvents') AND NOT deleted"));
            assertEquals("active", Sql.queryString(c, "SELECT status FROM tenants WHERE id = 'tenant-ab12cd34'"));
            JsonNode profile = Sql.readJson(mapper, Sql.queryString(c, "SELECT profile FROM tenants WHERE id = 'tenant-ab12cd34'"));
            assertEquals("active", profile.path("status").asText());
            assertEquals("Lanka Traders", profile.path("name").asText());
            assertEquals(SubscriptionStatus.ACTIVE, SubscriptionService.resolve(profile));
            // Only the owner's login exists in the new company; the template data carries no other company's id.
            assertEquals(1L, Sql.queryLong(c, "SELECT COUNT(*) FROM app_users WHERE tenant_id = 'tenant-ab12cd34'"));
            assertEquals(0L, Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-ab12cd34' AND collection = 'core.branches' AND NOT deleted"));
            assertEquals(1L, Sql.queryLong(c, "SELECT COUNT(*) FROM erp_collections WHERE tenant_id = 'tenant-ab12cd34' AND collection = 'core.branches'"));
            JsonNode ownerProfile = Sql.readJson(mapper, Sql.queryString(c, "SELECT profile FROM app_users WHERE tenant_id = 'tenant-ab12cd34'"));
            assertEquals(0, ownerProfile.path("branchIds").size());
            assertEquals("", ownerProfile.path("defaultBranchId").asText());
            assertEquals(0L, Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-ab12cd34' AND data::text LIKE '%tenant-template%'"));
            return null;
        });
    }

    /** A newly activated company's administrator is emailed a 72-hour password setup link; without email nothing is sent. */
    @Test
    void theCompanyAdministratorIsEmailedAPasswordSetupLink() throws Exception {
        Principal superAdmin = auth.authenticate(auth.login("superadmin@vyroerp.com", PASSWORD, "10.0.0.5").token());
        provisioning.provision(superAdmin, "tenant-cd34ef56",
                new ProvisioningService.ProvisionRequest("Galle Hardware", "Kamal Silva", "kamal.galle@gmail.com", "Owner#Pass2026", null));
        String ownerId = db.tx(c -> Sql.queryString(c, "SELECT id FROM app_users WHERE tenant_id = 'tenant-cd34ef56'"));
        List<String[]> sent = new java.util.ArrayList<>();
        boolean[] configured = {false};
        Mailer mailer = new Mailer() {
            @Override public boolean configured() { return configured[0]; }
            @Override public void send(String to, String subject, String body) { sent.add(new String[] {to, subject, body}); }
            @Override public void sendWithAttachment(String to, String subject, String body, String name, String type, byte[] data) { }
        };
        CoreSettings settings = new CoreSettings("integration-test-secret-that-is-long-enough", 24, "", 10, 15,
                5_242_880, 1000, true, Set.of(), Set.of(), Set.of(), 1000, List.of(), "https://vyroerp.com/reset-password", 20_971_520);
        PasswordResetService resets = new PasswordResetService(db, hasher, mailer, settings);

        // Email not configured: nothing is sent and activation is not disturbed.
        assertFalse(resets.inviteCompanyAdministrator(ownerId, "Galle Hardware"));
        assertTrue(sent.isEmpty());

        // Email configured: one welcome email to the administrator's own address, with a link valid for 72 hours.
        configured[0] = true;
        assertTrue(resets.inviteCompanyAdministrator(ownerId, "Galle Hardware"));
        assertEquals(1, sent.size());
        assertEquals("kamal.galle@gmail.com", sent.get(0)[0]);
        assertTrue(sent.get(0)[1].contains("set up your password"));
        assertTrue(sent.get(0)[2].contains("https://vyroerp.com/reset-password?token="));
        assertTrue(sent.get(0)[2].contains("https://vyroerp.com/login"));
        assertTrue(sent.get(0)[2].contains("Galle Hardware"));
        long hours = db.tx(c -> Sql.queryLong(c, "SELECT EXTRACT(EPOCH FROM (expires_at - now())) / 3600 FROM password_reset_tokens "
                + "WHERE user_id = ? AND used_at IS NULL", ownerId));
        assertTrue(hours >= 71 && hours <= 72, "link valid for 72 hours, was " + hours);
    }

    @Test
    void aNewTeamMemberReceivesASetupEmailAndCanUseTheTemporaryPassword() throws Exception {
        Principal superAdmin = auth.authenticate(auth.login("superadmin@vyroerp.com", PASSWORD, "10.0.0.15").token());
        provisioning.provision(superAdmin, "tenant-team-access", new ProvisioningService.ProvisionRequest(
                "Team Access Company", "Company Owner", "team.owner@example.com", "Owner#Pass2026", null));
        Principal owner = auth.authenticate(auth.login("team.owner@example.com", "Owner#Pass2026", "10.0.0.16").token());
        var member = mapper.createObjectNode();
        member.put("id", "usr-team-member");
        member.put("tenantId", "tenant-team-access");
        member.put("name", "Team Member");
        member.put("email", "team.member@example.com");
        member.put("roleId", "role-001");
        member.put("status", "active");
        member.putArray("branchIds");
        member.put("defaultBranchId", "");
        List<String[]> sent = new java.util.ArrayList<>();
        boolean[] mailConfigured = {true};
        Mailer mailer = new Mailer() {
            @Override public boolean configured() { return mailConfigured[0]; }
            @Override public void send(String to, String subject, String body) { sent.add(new String[] {to, subject, body}); }
            @Override public void sendWithAttachment(String to, String subject, String body, String name, String type, byte[] data) { }
        };
        CoreSettings mailSettings = new CoreSettings("integration-test-secret-that-is-long-enough", 24, "", 10, 15,
                5_242_880, 1000, true, Set.of(), Set.of(), Set.of(), 1000, List.of(), "https://vyroerp.com/reset-password", 20_971_520);
        var request = new MockHttpServletRequest("POST", "/users/onboard");
        request.setAttribute(AuthInterceptor.PRINCIPAL_ATTRIBUTE, owner);
        var controller = new AdminController(auth, provisioning, new MfaService(db, mapper, new AccessRules(mapper)),
                store, new PasswordResetService(db, hasher, mailer, mailSettings), db, new AccessRules(mapper));
        AdminController.TeamMemberAccess issued = controller.onboardTeamMember(member, request);
        assertEquals("team.member@example.com", issued.emailedTo());
        assertTrue(issued.version() > 0);
        String temporaryPassword = issued.temporaryPassword();
        assertTrue(temporaryPassword.length() >= 12);
        assertThrows(ApiException.class, () -> controller.onboardTeamMember(member, request));
        assertEquals(1, sent.size());
        assertEquals("team.member@example.com", sent.get(0)[0]);
        assertTrue(sent.get(0)[2].contains("Team Access Company"));
        assertTrue(sent.get(0)[2].contains("https://vyroerp.com/reset-password?token="));
        assertTrue(sent.get(0)[2].contains("https://vyroerp.com/login"));
        assertFalse(sent.get(0)[2].contains(temporaryPassword));
        assertEquals("team.member@example.com", controller.resendTeamMemberInvitation("usr-team-member", request).emailedTo());
        assertEquals(2, sent.size());
        assertEquals(1L, (long) db.snapshot(c -> Sql.queryLong(c,
                "SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = 'usr-team-member' AND used_at IS NULL")));
        assertThrows(ApiException.class, () -> controller.resendTeamMemberInvitation("usr-superadmin", request));
        assertEquals("tenant-team-access", auth.authenticate(auth.login("team.member@example.com", temporaryPassword, "10.0.0.17").token()).tenantId());
        String storedHash = db.snapshot(c -> Sql.queryString(c, "SELECT password_hash FROM app_users WHERE id = 'usr-team-member'"));
        assertFalse(storedHash.contains(temporaryPassword));

        db.tx(c -> {
            Sql.update(c, "INSERT INTO revoked_tokens (token_id, user_id, expires_at) VALUES (?, ?, now() + interval '1 day')",
                    "deleted-member-session", "usr-team-member");
            Sql.update(c, "INSERT INTO ai_conversations (id, tenant_id, user_id) VALUES (?, ?, ?)",
                    "deleted-member-chat", "tenant-team-access", "usr-team-member");
            return null;
        });
        AdminController.TeamMemberDeletion removed = controller.deleteTeamMember("usr-team-member", request);
        assertTrue(removed.version() > issued.version());
        assertEquals(0L, (long) db.snapshot(c -> Sql.queryLong(c, "SELECT COUNT(*) FROM app_users WHERE id = 'usr-team-member'")));
        assertEquals(0L, (long) db.snapshot(c -> Sql.queryLong(c, "SELECT COUNT(*) FROM password_reset_tokens WHERE user_id = 'usr-team-member'")));
        assertEquals(0L, (long) db.snapshot(c -> Sql.queryLong(c, "SELECT COUNT(*) FROM revoked_tokens WHERE user_id = 'usr-team-member'")));
        assertEquals(0L, (long) db.snapshot(c -> Sql.queryLong(c, "SELECT COUNT(*) FROM ai_conversations WHERE user_id = 'usr-team-member'")));
        assertEquals(1L, (long) db.snapshot(c -> Sql.queryLong(c, "SELECT COUNT(*) FROM erp_records WHERE tenant_id = 'tenant-team-access' "
                + "AND collection = 'core.users' AND record_id = 'usr-team-member' AND deleted")));
        assertTrue(db.snapshot(c -> Sql.queryLong(c, "SELECT COUNT(*) FROM erp_record_history WHERE tenant_id = 'tenant-team-access' "
                + "AND collection = 'core.users' AND record_id = 'usr-team-member' AND operation = 'delete'")) > 0);
        assertThrows(ApiException.class, () -> controller.deleteTeamMember("usr-team-member", request));
        var replacement = member.deepCopy();
        replacement.put("id", "usr-team-member-again");
        AdminController.TeamMemberAccess reissued = controller.onboardTeamMember(replacement, request);
        assertEquals("team.member@example.com", reissued.emailedTo());
        assertEquals("tenant-team-access", auth.authenticate(auth.login("team.member@example.com", reissued.temporaryPassword(), "10.0.0.18").token()).tenantId());
        mailConfigured[0] = false;
        ApiException unavailable = assertThrows(ApiException.class,
                () -> controller.resendTeamMemberInvitation("usr-team-member-again", request));
        assertEquals(503, unavailable.getStatus());
        var withoutMail = member.deepCopy();
        withoutMail.put("id", "usr-team-no-mail");
        withoutMail.put("email", "team.no.mail@example.com");
        AdminController.TeamMemberAccess noMailAccess = controller.onboardTeamMember(withoutMail, request);
        assertEquals(null, noMailAccess.emailedTo());
        assertTrue(noMailAccess.emailError().contains("SMTP host"));
    }
}
