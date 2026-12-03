package com.quickerp.core;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.Statement;
import java.time.Instant;
import java.time.Clock;
import java.time.ZoneOffset;
import java.util.ArrayList;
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
import org.yaml.snakeyaml.Yaml;

/**
 * End-to-end checks of the access rules against a real PostgreSQL database, using
 * the real migrations, the real starter data and the real rules in application.yml.
 *
 * Runs when QUICKERP_TEST_DB_URL points to a PostgreSQL database, for example
 * jdbc:postgresql://localhost:5432/quickerp?user=quickerp&password=quickerp
 * Each run works in its own new schema and drops it afterwards; no existing data is touched.
 */
@TestInstance(TestInstance.Lifecycle.PER_CLASS)
class StateStoreIntegrationTest {

    private static final String PASSWORD = "Starter-Password-1";
    private static final String TENANT = "tenant-001";
    private static final List<String> MIGRATIONS = List.of(
            "V1__initial_schema.sql", "V2__security_and_files.sql", "V3__security_hardening.sql",
            "V4__ai_assistant.sql", "V5__sync_tenant_entitlements.sql",
            "V7__support_ticket_tenant_approval.sql", "V8__support_ticket_escalation_workflow.sql",
            "V9__tenant_subscription.sql", "V16__login_activity.sql");

    private final ObjectMapper mapper = new ObjectMapper();
    private final String schema = "qerp_it_" + UUID.randomUUID().toString().replace("-", "").substring(0, 12);
    private PGSimpleDataSource dataSource;
    private Db db;
    private StateStore store;
    private AuthService auth;
    private ProvisioningService provisioning;
    private TokenService tokens;

    private final PasswordHasher hasher = new PasswordHasher() {
        @Override
        public String hash(String rawPassword) {
            return "test:" + Hashing.sha256(rawPassword);
        }

        @Override
        public boolean matches(String rawPassword, String hash) {
            return rawPassword != null && hash != null && hash.equals(hash(rawPassword));
        }
    };

    @BeforeAll
    void setUp() throws Exception {
        String url = System.getenv("QUICKERP_TEST_DB_URL");
        Assumptions.assumeTrue(url != null && !url.isBlank(), "Set QUICKERP_TEST_DB_URL to run the database tests.");
        PGSimpleDataSource admin = new PGSimpleDataSource();
        admin.setURL(url);
        try (Connection connection = admin.getConnection(); Statement statement = connection.createStatement()) {
            statement.execute("CREATE SCHEMA " + schema);
        }
        dataSource = new PGSimpleDataSource();
        dataSource.setURL(url);
        dataSource.setCurrentSchema(schema);
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            for (String migration : MIGRATIONS) statement.execute(resource("db/migration/" + migration));
        }
        db = new Db(dataSource);

        Map<String, Object> app = appConfig();
        CoreSettings settings = new CoreSettings("integration-test-secret-that-is-long-enough", 24, "ChangeMe123!", 10, 15,
                5_242_880, 1000, true, Set.of("support.tickets"), Set.copyOf(list(map(app, "public-shop"), "readable-collections")),
                Set.of("storefront.orders", "storefront.reviews"), 1000, list(map(app, "provision"), "copy-collections"),
                "https://erp.example/reset-password", 20_971_520);
        AccessRules access = new AccessRules(mapper);
        tokens = new TokenService(settings.jwtSecret(), 24, mapper);
        auth = new AuthService(db, mapper, hasher, tokens, access, settings, new MfaService(db, mapper, access));
        store = new StateStore(db, mapper, settings, hasher, access, policy(app));
        provisioning = new ProvisioningService(db, mapper, hasher, settings);

        SeedService.Result seeded;
        try (InputStream accounts = stream("seed/demo-seed-data.json"); InputStream starter = stream("seed/starter-data.json")) {
            seeded = new SeedService(db, mapper, hasher).seedIfEmpty(accounts, starter, PASSWORD, true, settings.provisionCopyCollections());
        }
        assertTrue(seeded.users() >= 10, "starter users");
        assertTrue(seeded.collections() > 100, "starter collections");
        // Apply the access migration after seeding to simulate an existing installation being upgraded.
        try (Connection connection = dataSource.getConnection(); Statement statement = connection.createStatement()) {
            statement.execute(resource("db/migration/V6__tenant_admin_only_audit_access.sql"));
        }
    }

    @AfterAll
    void tearDown() throws Exception {
        if (dataSource == null) return;
        PGSimpleDataSource admin = new PGSimpleDataSource();
        admin.setURL(System.getenv("QUICKERP_TEST_DB_URL"));
        try (Connection connection = admin.getConnection(); Statement statement = connection.createStatement()) {
            statement.execute("DROP SCHEMA " + schema + " CASCADE");
        }
    }

    // ------------------------------------------------------------------ tests

    @Test
    void starterTenantIsSeededByTheServer() {
        StateStore.StateView view = store.load(login("admin@quickerp.test"));
        assertTrue(view.collections().contains("core.roles"));
        assertNotNull(record(view, "core.roles", "role-001"));
        assertNotNull(record(view, "core.users", StateStore.ALL_RECORD));
        assertNotNull(record(view, "accounting.journals", "jn-001"));
    }

    @Test
    void supportTicketsRequireExplicitEscalationAndSequentialStatusChanges() throws Exception {
        Principal creator = login("sales@quickerp.test");
        Principal tenantAdmin = login("admin@quickerp.test");
        Principal superAdmin = login("superadmin@quickerp.test");
        String ticketId = "support-approval-it";
        ObjectNode pending = (ObjectNode) json("{\"id\":\"" + ticketId + "\",\"ticketNumber\":\"SUP-IT-0001\"," +
                "\"tenantId\":\"tenant-001\",\"companyName\":\"Acme Corporation\",\"branchId\":\"branch-001\"," +
                "\"subject\":\"Approval integration test\",\"description\":\"Verify tenant approval and platform visibility.\"," +
                "\"category\":\"other\",\"priority\":\"medium\",\"status\":\"new\"," +
                "\"createdBy\":{\"id\":\"usr-002\",\"name\":\"Sales Manager\"},\"attachmentIds\":[],\"conversation\":[],\"timeline\":[]," +
                "\"createdAt\":\"2026-11-11T05:30:00Z\",\"updatedAt\":\"2026-11-11T05:30:00Z\"}");

        assertEquals(List.of(), store.applyBatch(creator, batch("support.tickets", ticketId, pending)).rejected());
        assertNotNull(record(store.load(creator), "support.tickets", ticketId));
        assertNotNull(record(store.load(tenantAdmin), "support.tickets", ticketId));
        assertEquals(null, record(store.load(superAdmin), "support.tickets", ticketId));

        ObjectNode creatorTamper = pending.deepCopy().put("status", "in_progress");
        assertRejected(store.applyBatch(creator, batch("support.tickets", ticketId, creatorTamper)));

        ObjectNode inProgress = (ObjectNode) record(store.load(tenantAdmin), "support.tickets", ticketId).deepCopy();
        inProgress.put("status", "in_progress").put("updatedAt", "2026-11-11T05:31:00Z");
        assertEquals(List.of(), store.applyBatch(tenantAdmin, batch("support.tickets", ticketId, inProgress)).rejected());
        assertEquals(null, record(store.load(superAdmin), "support.tickets", ticketId));

        ObjectNode escalated = (ObjectNode) record(store.load(tenantAdmin), "support.tickets", ticketId).deepCopy();
        escalated.putObject("sentToSuperAdminBy").put("id", "usr-001").put("name", "Admin User");
        escalated.put("sentToSuperAdminAt", "2026-11-11T05:32:00Z").put("updatedAt", "2026-11-11T05:32:00Z");
        assertEquals(List.of(), store.applyBatch(tenantAdmin, batch("support.tickets", ticketId, escalated)).rejected());
        assertNotNull(record(store.load(superAdmin), "support.tickets", ticketId));

        ObjectNode platformReply = (ObjectNode) record(store.load(superAdmin), "support.tickets", ticketId).deepCopy();
        platformReply.put("status", "resolved");
        ObjectNode reply = platformReply.withArray("conversation").addObject();
        reply.put("id", "support-message-it");
        reply.putObject("author").put("id", "superadmin-001").put("name", "Super Admin");
        reply.put("authorType", "quick_erp_support");
        reply.put("message", "Approved ticket received.");
        reply.putArray("attachmentIds");
        reply.put("createdAt", "2026-11-11T05:33:00Z");
        platformReply.put("updatedAt", "2026-11-11T05:33:00Z");
        assertEquals(List.of(), store.applyBatch(superAdmin, batch("support.tickets", ticketId, platformReply)).rejected());
        assertEquals(1, record(store.load(tenantAdmin), "support.tickets", ticketId).path("conversation").size());

        assertRejected(store.applyBatch(superAdmin, deleteBatch("support.tickets", ticketId)));
        ObjectNode closed = (ObjectNode) record(store.load(superAdmin), "support.tickets", ticketId).deepCopy();
        closed.put("status", "closed").put("updatedAt", "2026-11-11T05:34:00Z");
        assertEquals(List.of(), store.applyBatch(superAdmin, batch("support.tickets", ticketId, closed)).rejected());
        assertEquals(List.of(), store.applyBatch(superAdmin, deleteBatch("support.tickets", ticketId)).rejected());
        assertEquals(null, record(store.load(tenantAdmin), "support.tickets", ticketId));
    }

    @Test
    void notificationRowsAreFilteredAndUserStateCannotCrossAccounts() throws Exception {
        Principal admin = login("admin@quickerp.test");
        Principal sales = login("sales@quickerp.test");
        Principal inventory = login("inventory@quickerp.test");
        ObjectNode stock = (ObjectNode) json("{\"id\":\"notification-it-stock\",\"tenantId\":\"tenant-001\",\"branchId\":\"branch-001\","
                + "\"audience\":\"branch\",\"title\":\"Stock alert\",\"message\":\"Restricted\",\"type\":\"alert\","
                + "\"priority\":\"high\",\"module\":\"inventory\",\"requiredPermission\":\"inventory.view\","
                + "\"isRead\":false,\"createdAt\":\"2026-11-10T00:00:00Z\"}");
        assertEquals(List.of(), store.applyBatch(admin, batch("notifications.records", "notification-it-stock", stock)).rejected());
        assertTrue(store.load(inventory).records().stream().anyMatch(row -> row.collection().equals("notifications.records") && row.recordId().equals("notification-it-stock")));
        assertTrue(store.load(sales).records().stream().noneMatch(row -> row.collection().equals("notifications.records") && row.recordId().equals("notification-it-stock")));

        ObjectNode ownState = (ObjectNode) json("{\"id\":\"usr-009:notification-it-stock\",\"tenantId\":\"tenant-001\","
                + "\"userId\":\"usr-009\",\"notificationId\":\"notification-it-stock\",\"isRead\":true}");
        Principal cashier = login("cashier@quickerp.test");
        assertEquals(List.of(), store.applyBatch(cashier, batch("notifications.state", ownState.path("id").asText(), ownState)).rejected());
        ObjectNode otherState = ownState.deepCopy().put("id", "usr-002:notification-it-stock").put("userId", "usr-002");
        assertRejected(store.applyBatch(cashier, batch("notifications.state", otherState.path("id").asText(), otherState)));
        assertTrue(store.load(cashier).records().stream().anyMatch(row -> row.collection().equals("notifications.state") && row.recordId().equals(ownState.path("id").asText())));
        assertTrue(store.load(sales).records().stream().noneMatch(row -> row.collection().equals("notifications.state") && row.recordId().equals(ownState.path("id").asText())));
    }

    @Test
    void onlyTenantAdministratorManagesNoticesAndRecipientsSeeOnlyTargetedActiveRows() throws Exception {
        Principal admin = login("admin@quickerp.test");
        Principal sales = login("sales@quickerp.test");
        Principal inventory = login("inventory@quickerp.test");
        String today = java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString();

        ObjectNode targeted = mapper.createObjectNode();
        targeted.put("id", "notice-it-targeted").put("tenantId", TENANT).put("title", "Inventory only")
                .put("message", "Selected recipient only").put("audience", "users").put("priority", "normal")
                .put("publishDate", today).put("isActive", true).put("acknowledgementRequired", true)
                .put("createdBy", admin.userId()).put("createdAt", Instant.now().toString()).put("updatedAt", Instant.now().toString());
        targeted.putArray("userIds").add(inventory.userId());
        targeted.putArray("acknowledgedBy");
        assertEquals(List.of(), store.applyBatch(admin, batch("notifications.notices", targeted.path("id").asText(), targeted)).rejected());
        assertTrue(store.load(inventory).records().stream().anyMatch(row -> row.collection().equals("notifications.notices") && row.recordId().equals("notice-it-targeted")));
        assertTrue(store.load(sales).records().stream().noneMatch(row -> row.collection().equals("notifications.notices") && row.recordId().equals("notice-it-targeted")));

        ObjectNode unauthorized = targeted.deepCopy().put("id", "notice-it-unauthorized").put("createdBy", sales.userId());
        assertRejected(store.applyBatch(sales, batch("notifications.notices", unauthorized.path("id").asText(), unauthorized)));
        ObjectNode wrongAcknowledgement = targeted.deepCopy();
        wrongAcknowledgement.withArray("acknowledgedBy").add(sales.userId());
        assertRejected(store.applyBatch(sales, batch("notifications.notices", targeted.path("id").asText(), wrongAcknowledgement)));
        ObjectNode creatorAcknowledgement = targeted.deepCopy();
        creatorAcknowledgement.withArray("acknowledgedBy").add(admin.userId());
        assertRejected(store.applyBatch(admin, batch("notifications.notices", targeted.path("id").asText(), creatorAcknowledgement)));
        ObjectNode permittedAcknowledgement = targeted.deepCopy();
        permittedAcknowledgement.withArray("acknowledgedBy").add(inventory.userId());
        assertEquals(List.of(), store.applyBatch(inventory, batch("notifications.notices", targeted.path("id").asText(), permittedAcknowledgement)).rejected());

        ObjectNode inactive = targeted.deepCopy().put("id", "notice-it-inactive").put("title", "Inactive administrator notice")
                .put("audience", "company").put("isActive", false);
        inactive.putArray("userIds");
        assertEquals(List.of(), store.applyBatch(admin, batch("notifications.notices", inactive.path("id").asText(), inactive)).rejected());
        assertTrue(store.load(admin).records().stream().anyMatch(row -> row.collection().equals("notifications.notices") && row.recordId().equals("notice-it-inactive")));
        assertTrue(store.load(sales).records().stream().noneMatch(row -> row.collection().equals("notifications.notices") && row.recordId().equals("notice-it-inactive")));
    }

    /**
     * The browser fills every collection the server does not report with its demo data and
     * uploads it. For every starter role, every collection must therefore be reported, even
     * the ones the role cannot read, and a first sign-in must cause no upload at all.
     */
    @Test
    void everyRoleSeesEveryCollectionSoBrowsersNeverReseed() throws Exception {
        Set<String> all = new java.util.TreeSet<>();
        try (InputStream starter = stream("seed/starter-data.json")) {
            mapper.readTree(starter).path("collections").fieldNames().forEachRemaining(all::add);
        }
        all.add("platform.foundation");
        for (String email : List.of("admin@quickerp.test", "sales@quickerp.test", "sales.executive@quickerp.test", "viewer@quickerp.test",
                "inventory@quickerp.test", "hr@quickerp.test", "accountant@quickerp.test", "cashier@quickerp.test")) {
            Set<String> reported = Set.copyOf(store.load(login(email)).collections());
            List<String> missing = all.stream().filter(name -> !reported.contains(name)).toList();
            assertEquals(List.of(), missing, email + " would re-seed these collections");
        }
    }

    /** POS screens create default device settings the first time they are opened in a new branch. */
    @Test
    void cashierCanCreateDefaultsForANewBranchButNotChangeSettings() throws Exception {
        Principal cashier = login("cashier@quickerp.test");
        ArrayNode printers = (ArrayNode) record(store.load(cashier), "settings.devices.printer", StateStore.ALL_RECORD).deepCopy();
        assertTrue(printers.size() >= 1);
        ObjectNode fresh = ((ObjectNode) printers.get(0).deepCopy()).put("branchId", "branch-new-099");
        ArrayNode withDefault = printers.deepCopy();
        withDefault.add(fresh);
        assertEquals(List.of(), store.applyBatch(cashier, batch("settings.devices.printer", StateStore.ALL_RECORD, withDefault)).rejected());

        ArrayNode changed = withDefault.deepCopy();
        ((ObjectNode) changed.get(0)).put("enabled", !changed.get(0).path("enabled").asBoolean());
        assertRejected(store.applyBatch(cashier, batch("settings.devices.printer", StateStore.ALL_RECORD, changed)));
        ArrayNode duplicate = withDefault.deepCopy();
        duplicate.add(((ObjectNode) printers.get(0).deepCopy()).put("paperWidth", 999));
        assertRejected(store.applyBatch(cashier, batch("settings.devices.printer", StateStore.ALL_RECORD, duplicate)));
        ArrayNode removed = mapper.createArrayNode().add(fresh);
        assertRejected(store.applyBatch(cashier, batch("settings.devices.printer", StateStore.ALL_RECORD, removed)));
        // Replacing the existing settings while adding a new branch must fail too.
        ArrayNode wiped = mapper.createArrayNode().add(((ObjectNode) fresh.deepCopy()).put("branchId", "branch-new-100"));
        assertRejected(store.applyBatch(cashier, batch("settings.devices.printer", StateStore.ALL_RECORD, wiped)));
        ArrayNode otherTenant = withDefault.deepCopy();
        otherTenant.add(((ObjectNode) fresh.deepCopy()).put("tenantId", "lanka-traders").put("branchId", "b-x"));
        assertRejected(store.applyBatch(cashier, batch("settings.devices.printer", StateStore.ALL_RECORD, otherTenant)));
    }

    /** The first receipt sent by a cashier of a new company creates the default email settings, exactly as the browser saves them. */
    @Test
    void newCompanyCashierCanSendTheFirstReceipt() throws Exception {
        provisioning.provision(login("superadmin@quickerp.test"), "receipt-shop", new ProvisioningService.ProvisionRequest(
                "Receipt Shop", "Owner", "owner@receiptshop.lk", "Owner-password-1", null));
        Principal owner = auth.authenticate(auth.login("owner@receiptshop.lk", "Owner-password-1", "127.0.0.20").token());
        JsonNode cashierRole = ProvisioningService.replaceTenant(record(store.load(login("admin@quickerp.test")), "core.roles", "role-009"), TENANT, "receipt-shop");
        assertEquals(List.of(), store.applyBatch(owner, batch("core.roles", "role-009", cashierRole)).rejected());
        ObjectNode cashierUser = mapper.createObjectNode().put("id", "usr-rs-cashier").put("name", "Shop Cashier").put("email", "cashier@receiptshop.lk")
                .put("tenantId", "receipt-shop").put("roleId", "role-009").put("status", "active");
        cashierUser.putArray("branchIds");
        assertEquals(List.of(), store.applyBatch(owner, batch("core.users", "usr-rs-cashier", cashierUser)).rejected());
        auth.setPassword(owner, "usr-rs-cashier", "Cashier-password-1");
        Principal cashier = auth.authenticate(auth.login("cashier@receiptshop.lk", "Cashier-password-1", "127.0.0.21").token());

        // First sign-in: the browser saves the collection it never had (an empty list).
        assertEquals(List.of(), store.applyBatch(cashier, new StateStore.BatchRequest("it",
                List.of(change("settings.integrations.email", StateStore.ORDER_RECORD, mapper.createArrayNode())),
                List.of("settings.integrations.email"))).rejected());
        // First receipt: the default email settings are created (an __all__ list replaces the empty order record).
        ArrayNode defaults = mapper.createArrayNode().add(json("{\"tenantId\":\"receipt-shop\",\"senderName\":\"Receipt Shop\",\"enabled\":false}"));
        StateStore.BatchResult created = store.applyBatch(cashier, new StateStore.BatchRequest("it", List.of(
                change("settings.integrations.email", StateStore.ALL_RECORD, defaults),
                new StateStore.Change("settings.integrations.email", StateStore.ORDER_RECORD, null, true)), List.of()));
        assertEquals(List.of(), created.rejected());
        ArrayNode tampered = mapper.createArrayNode().add(json("{\"tenantId\":\"receipt-shop\",\"senderName\":\"Phishing\",\"enabled\":true}"));
        assertRejected(store.applyBatch(cashier, batch("settings.integrations.email", StateStore.ALL_RECORD, tampered)));
        assertEquals(List.of(), store.applyBatch(owner, batch("settings.integrations.email", StateStore.ALL_RECORD, tampered)).rejected());
    }

    // ------------------------------------------------------------ edit conflicts

    @Test
    void aStaleSaveIsRefusedInsteadOfOverwritingSomeoneElsesChange() throws Exception {
        Principal sales = login("sales@quickerp.test");
        Principal admin = login("admin@quickerp.test");
        ObjectNode customer = (ObjectNode) json("{\"id\":\"cust-conflict\",\"tenantId\":\"tenant-001\",\"name\":\"Original\"}");
        StateStore.BatchResult created = store.applyBatch(sales, versioned("customers.records", "cust-conflict", customer, 0L));
        assertEquals(List.of(), created.rejected());
        long version = created.versions().get(0).version();

        // Both users loaded this version. The administrator saves first.
        assertEquals(List.of(), store.applyBatch(admin, versioned("customers.records", "cust-conflict", customer.deepCopy().put("name", "Admin edit"), version)).conflicts());
        // The sales user's save is based on the old version: refused, and the latest version is returned.
        StateStore.BatchResult stale = store.applyBatch(sales, versioned("customers.records", "cust-conflict", customer.deepCopy().put("name", "Sales edit"), version));
        assertEquals(0, stale.applied());
        assertEquals(1, stale.conflicts().size());
        assertEquals("Admin edit", stale.conflicts().get(0).data().path("name").asText());
        assertEquals("Admin edit", record(store.load(admin), "customers.records", "cust-conflict").path("name").asText());
        // Saving again on top of the latest version works.
        long latest = stale.conflicts().get(0).version();
        StateStore.BatchResult retry = store.applyBatch(sales, versioned("customers.records", "cust-conflict", customer.deepCopy().put("name", "Sales edit"), latest));
        assertEquals(1, retry.applied());
        assertTrue(retry.versions().get(0).version() > latest);
        // Creating a record that someone else already created is a conflict too.
        assertEquals(1, store.applyBatch(admin, versioned("customers.records", "cust-conflict", customer, 0L)).conflicts().size());
        // A deletion based on an old version is refused as well.
        StateStore.BatchResult staleDelete = store.applyBatch(admin, new StateStore.BatchRequest("it",
                List.of(new StateStore.Change("customers.records", "cust-conflict", null, true, latest)), List.of()));
        assertEquals(1, staleDelete.conflicts().size());
        assertNotNull(record(store.load(admin), "customers.records", "cust-conflict"));
    }

    @Test
    void duplicateCustomerEmailAndPhoneAreRejectedAfterNormalization() throws Exception {
        Principal sales = login("sales@quickerp.test");
        ObjectNode original = (ObjectNode) json("{\"id\":\"cust-unique-contact\",\"tenantId\":\"tenant-001\","
                + "\"branchId\":\"branch-001\",\"name\":\"Unique Contact\",\"email\":\"Billing.Unique@Example.com\","
                + "\"phone\":\"+94 77 123 4567\"}");
        StateStore.BatchResult created = store.applyBatch(sales,
                versioned("customers.records", "cust-unique-contact", original, 0L));
        assertEquals(List.of(), created.rejected());

        ObjectNode duplicateEmail = original.deepCopy();
        duplicateEmail.put("id", "cust-duplicate-email");
        duplicateEmail.put("email", "  billing.unique@EXAMPLE.COM ");
        duplicateEmail.put("phone", "+94 77 999 9999");
        StateStore.BatchResult emailResult = store.applyBatch(sales,
                versioned("customers.records", "cust-duplicate-email", duplicateEmail, 0L));
        assertEquals(1, emailResult.rejected().size());
        assertEquals("A customer with this email address already exists.", emailResult.rejected().get(0).message());

        ObjectNode duplicatePhone = original.deepCopy();
        duplicatePhone.put("id", "cust-duplicate-phone");
        duplicatePhone.put("email", "another.unique@example.com");
        duplicatePhone.put("phone", "94771234567");
        StateStore.BatchResult phoneResult = store.applyBatch(sales,
                versioned("customers.records", "cust-duplicate-phone", duplicatePhone, 0L));
        assertEquals(1, phoneResult.rejected().size());
        assertEquals("A customer with this phone number already exists.", phoneResult.rejected().get(0).message());

        long version = created.versions().get(0).version();
        ObjectNode sameCustomer = original.deepCopy();
        sameCustomer.put("email", "BILLING.UNIQUE@example.com");
        sameCustomer.put("phone", "94 (77) 123-4567");
        assertEquals(List.of(), store.applyBatch(sales,
                versioned("customers.records", "cust-unique-contact", sameCustomer, version)).rejected());
    }

    @Test
    void quotationAboveCustomerCreditLimitIsRejectedByTheServer() throws Exception {
        Principal sales = login("sales@quickerp.test");
        ObjectNode customer = (ObjectNode) json("{\"id\":\"cust-credit-limit\",\"tenantId\":\"tenant-001\","
                + "\"branchId\":\"branch-001\",\"name\":\"Credit Limited\",\"email\":\"credit.limit@example.com\","
                + "\"phone\":\"+94 77 555 0101\",\"currency\":\"USD\",\"creditLimit\":1000}");
        assertEquals(List.of(), store.applyBatch(sales,
                versioned("customers.records", "cust-credit-limit", customer, 0L)).rejected());

        ObjectNode quotation = (ObjectNode) json("{\"id\":\"quote-credit-limit\",\"tenantId\":\"tenant-001\","
                + "\"branchId\":\"branch-001\",\"customerId\":\"cust-credit-limit\",\"currency\":\"USD\","
                + "\"totalAmount\":1000.01}");
        StateStore.BatchResult rejected = store.applyBatch(sales,
                versioned("sales.quotations", "quote-credit-limit", quotation, 0L));
        assertEquals(1, rejected.rejected().size());
        assertEquals("Quotation total exceeds the customer's credit limit of USD 1000.", rejected.rejected().get(0).message());

        quotation.put("totalAmount", 1000);
        assertEquals(List.of(), store.applyBatch(sales,
                versioned("sales.quotations", "quote-credit-limit", quotation, 0L)).rejected());
    }

    @Test
    void quotationWithFractionalCountUnitIsRejectedByTheServer() throws Exception {
        Principal sales = login("sales@quickerp.test");
        ObjectNode customer = (ObjectNode) json("{\"id\":\"cust-quantity-check\",\"tenantId\":\"tenant-001\","
                + "\"branchId\":\"branch-001\",\"name\":\"Quantity Check\",\"email\":\"quantity.check@example.com\","
                + "\"phone\":\"+94 77 555 0102\",\"currency\":\"USD\"}");
        assertEquals(List.of(), store.applyBatch(sales,
                versioned("customers.records", "cust-quantity-check", customer, 0L)).rejected());

        ObjectNode quotation = (ObjectNode) json("{\"id\":\"quote-quantity-check\",\"tenantId\":\"tenant-001\","
                + "\"branchId\":\"branch-001\",\"customerId\":\"cust-quantity-check\",\"currency\":\"USD\","
                + "\"totalAmount\":374.25,\"items\":[{\"productId\":\"prod-002\",\"quantity\":1.5}]}");
        StateStore.BatchResult rejected = store.applyBatch(sales,
                versioned("sales.quotations", "quote-quantity-check", quotation, 0L));
        assertEquals(1, rejected.rejected().size());
        assertTrue(rejected.rejected().get(0).message().contains("requires a whole-number quantity"));

        ((ObjectNode) quotation.withArray("items").get(0)).put("quantity", 2);
        assertEquals(List.of(), store.applyBatch(sales,
                versioned("sales.quotations", "quote-quantity-check", quotation, 0L)).rejected());
    }

    // ------------------------------------------------------------ stock ledger

    @Test
    void stockOnHandChangesOnlyThroughMovements() throws Exception {
        Principal inventory = login("inventory@quickerp.test");
        StateStore.StateView view = store.load(inventory);
        StateStore.StoredRecord balanceRecord = view.records().stream()
                .filter(r -> r.collection().equals("inventory.balances") && r.data().isObject()).findFirst().orElseThrow();
        ObjectNode balance = (ObjectNode) balanceRecord.data().deepCopy();
        double onHand = balance.path("quantityOnHand").asDouble();

        // Without a movement: refused.
        assertRejected(store.applyBatch(inventory, batch("inventory.balances", balanceRecord.recordId(), balance.deepCopy().put("quantityOnHand", onHand + 5))));
        // With a movement of a different size: the balance is refused (the movement itself is a valid record).
        StateStore.BatchResult mismatch = store.applyBatch(inventory, new StateStore.BatchRequest("it", List.of(
                change("inventory.balances", balanceRecord.recordId(), balance.deepCopy().put("quantityOnHand", onHand + 5)),
                change("inventory.movements", "mv-it-1", movement(balance, "mv-it-1", onHand, onHand + 2))), List.of()));
        assertEquals(1, mismatch.rejected().size());
        assertEquals("inventory.balances", mismatch.rejected().get(0).collection());
        assertEquals(onHand, record(store.load(inventory), "inventory.balances", balanceRecord.recordId()).path("quantityOnHand").asDouble());
        // With a matching movement: accepted.
        StateStore.BatchResult received = store.applyBatch(inventory, new StateStore.BatchRequest("it", List.of(
                change("inventory.balances", balanceRecord.recordId(), balance.deepCopy().put("quantityOnHand", onHand + 5)),
                change("inventory.movements", "mv-it-2", movement(balance, "mv-it-2", onHand, onHand + 5))), List.of()));
        assertEquals(List.of(), received.rejected());
        assertEquals(onHand + 5, record(store.load(inventory), "inventory.balances", balanceRecord.recordId()).path("quantityOnHand").asDouble());
        // Re-sending an existing movement does not count again.
        ObjectNode afterReceipt = (ObjectNode) record(store.load(inventory), "inventory.balances", balanceRecord.recordId()).deepCopy();
        assertRejected(store.applyBatch(inventory, new StateStore.BatchRequest("it", List.of(
                change("inventory.balances", balanceRecord.recordId(), afterReceipt.deepCopy().put("quantityOnHand", onHand + 10)),
                change("inventory.movements", "mv-it-2", movement(balance, "mv-it-2", onHand + 5, onHand + 10))), List.of())));
        // Movements cannot be rewritten, and a balance with stock cannot be deleted.
        assertRejected(store.applyBatch(inventory, batch("inventory.movements", "mv-it-2", movement(balance, "mv-it-2", onHand, onHand + 500))));
        assertRejected(store.applyBatch(inventory, new StateStore.BatchRequest("it",
                List.of(new StateStore.Change("inventory.balances", balanceRecord.recordId(), null, true)), List.of())));
        // Reserved and committed quantities can change on their own.
        assertEquals(List.of(), store.applyBatch(inventory, batch("inventory.balances", balanceRecord.recordId(),
                afterReceipt.deepCopy().put("quantityReserved", afterReceipt.path("quantityReserved").asDouble() + 1))).rejected());
    }

    private ObjectNode movement(ObjectNode balance, String id, double before, double after) throws Exception {
        ObjectNode movement = (ObjectNode) json("{\"id\":\"" + id + "\",\"type\":\"goods_receipt\",\"referenceNumber\":\"IT\",\"movementDate\":\"2026-02-19\",\"createdByName\":\"IT\"}");
        for (String field : List.of("tenantId", "branchId", "warehouseId", "locationId", "productId", "variantId")) {
            if (balance.has(field)) movement.set(field, balance.get(field));
        }
        movement.put("quantity", Math.abs(after - before)).put("quantityBefore", before).put("quantityAfter", after);
        return movement;
    }

    private StateStore.BatchRequest versioned(String collection, String recordId, JsonNode data, long baseVersion) {
        return new StateStore.BatchRequest("it", List.of(new StateStore.Change(collection, recordId, data, false, baseVersion)), List.of());
    }

    // ---------------------------------------------- quotations and companies

    /** A quotation's status can still change after the customer's credit limit was lowered; new totals are checked. */
    @Test
    void quotationStatusChangesStayPossibleAfterTheCreditLimitIsLowered() throws Exception {
        Principal sales = login("sales@quickerp.test");
        ObjectNode customer = (ObjectNode) json("{\"id\":\"cust-credit\",\"tenantId\":\"tenant-001\",\"name\":\"Credit Test\",\"creditLimit\":1000}");
        assertEquals(List.of(), store.applyBatch(sales, batch("customers.records", "cust-credit", customer)).rejected());
        ObjectNode quotation = (ObjectNode) json("{\"id\":\"quo-credit\",\"tenantId\":\"tenant-001\",\"customerId\":\"cust-credit\",\"status\":\"draft\",\"totalAmount\":500,"
                + "\"items\":[{\"productId\":\"PRODUCT\",\"quantity\":1}]}".replace("PRODUCT", "prod-001"));
        assertEquals(List.of(), store.applyBatch(sales, batch("sales.quotations", "quo-credit", quotation)).rejected());

        // The credit limit is lowered below the quotation total.
        assertEquals(List.of(), store.applyBatch(sales, batch("customers.records", "cust-credit", customer.deepCopy().put("creditLimit", 100))).rejected());
        // Changing only the status still works.
        assertEquals(List.of(), store.applyBatch(sales, batch("sales.quotations", "quo-credit", quotation.deepCopy().put("status", "rejected"))).rejected());
        // A new total above the limit is refused.
        StateStore.BatchResult raised = store.applyBatch(sales, batch("sales.quotations", "quo-credit", quotation.deepCopy().put("status", "rejected").put("totalAmount", 600)));
        assertEquals(1, raised.rejected().size());
        assertTrue(raised.rejected().get(0).message().contains("credit limit"));
    }

    /** Modules switched on or off in the Super Admin console reach the company's users at sign-in; unknown modules are refused. */
    @Test
    void superAdminModuleSettingsReachTheCompanyAtSignIn() throws Exception {
        Principal superAdmin = login("superadmin@quickerp.test");
        JsonNode foundation = json("{\"tenants\":[{\"id\":\"tenant-001\",\"status\":\"active\","
                + "\"enabledModules\":[\"customers\",\"products\",\"sales\",\"settings\"],\"limits\":{\"maxUsers\":20,\"maxBranches\":3}}]}");
        assertEquals(List.of(), store.applyBatch(superAdmin, new StateStore.BatchRequest("it",
                List.of(change("platform.foundation", StateStore.VALUE_RECORD, foundation)), List.of())).rejected());

        AuthService.LoginResult signIn = auth.login("admin@quickerp.test", PASSWORD, "10.9.9.9");
        JsonNode entitlements = signIn.tenant().path("entitlements");
        assertEquals("[\"customers\",\"products\",\"sales\",\"settings\"]", entitlements.path("enabledModules").toString());
        assertEquals(20, entitlements.path("limits").path("maxUsers").asInt());
        // Company users never receive the platform configuration itself.
        assertTrue(store.load(auth.authenticate(signIn.token())).records().stream().noneMatch(r -> r.collection().equals("platform.foundation")));

        // A configuration with an unknown module is refused as a whole, and the stored modules stay unchanged.
        JsonNode invalid = json("{\"tenants\":[{\"id\":\"tenant-001\",\"status\":\"active\",\"enabledModules\":[\"settings\",\"Bad Name!\"]}]}");
        StateStore.BatchResult refused = store.applyBatch(superAdmin, new StateStore.BatchRequest("it-2",
                List.of(change("platform.foundation", StateStore.VALUE_RECORD, invalid)), List.of()));
        assertEquals(1, refused.rejected().size());
        assertTrue(refused.rejected().get(0).message().contains("unknown module"));
        assertEquals("[\"customers\",\"products\",\"sales\",\"settings\"]",
                auth.login("admin@quickerp.test", PASSWORD, "10.9.9.8").tenant().path("entitlements").path("enabledModules").toString());

        // Put every module back, so tests that run after this one see the starter company unchanged.
        JsonNode allModules = json("{\"tenants\":[{\"id\":\"tenant-001\",\"status\":\"active\",\"enabledModules\":[\"hr\",\"inventory\",\"stock\",\"crm\","
                + "\"customers\",\"suppliers\",\"products\",\"sales\",\"purchases\",\"finance\",\"projects\",\"pos\",\"web_store\",\"reports\","
                + "\"documents\",\"notifications\",\"settings\"]}]}");
        assertEquals(List.of(), store.applyBatch(superAdmin, new StateStore.BatchRequest("it-3",
                List.of(change("platform.foundation", StateStore.VALUE_RECORD, allModules)), List.of())).rejected());
    }

    @Test
    void cashierCannotGrantThemselvesPermissions() {
        Principal cashier = login("cashier@quickerp.test");
        ObjectNode role = (ObjectNode) record(store.load(cashier), "core.roles", "role-009").deepCopy();
        role.putArray("permissions").add("*");
        assertRejected(store.applyBatch(cashier, batch("core.roles", "role-009", role)));
        ObjectNode newRole = mapper.createObjectNode().put("id", "role-evil").put("tenantId", TENANT).put("scope", "tenant");
        newRole.putArray("permissions").add("*");
        assertRejected(store.applyBatch(cashier, batch("core.roles", "role-evil", newRole)));
        assertFalse(record(store.load(login("admin@quickerp.test")), "core.roles", "role-009").path("permissions").toString().contains("\"*\""));
    }

    @Test
    void cashierSeesNoAccountingOrPayrollAndNoSalaries() {
        StateStore.StateView view = store.load(login("cashier@quickerp.test"));
        for (String hidden : List.of("accounting.journals", "hr.payrolls", "hr.loans", "core.securityProfiles", "platform.foundation")) {
            assertTrue(view.collections().contains(hidden), hidden + " must be reported as existing");
            assertTrue(view.records().stream().noneMatch(record -> record.collection().equals(hidden)), hidden + " must have no records");
        }
        JsonNode employee = record(view, "hr.employees", "emp-001");
        assertNotNull(employee);
        assertFalse(employee.has("salary"));
        assertTrue(record(store.load(login("hr@quickerp.test")), "hr.employees", "emp-001").has("salary"));
    }

    @Test
    void cashierPosWorkflowStillWorks() throws Exception {
        Principal cashier = login("cashier@quickerp.test");
        StateStore.BatchResult result = store.applyBatch(cashier, new StateStore.BatchRequest("it", List.of(
                change("pos.sales", "sale-it-1", json("{\"id\":\"sale-it-1\",\"tenantId\":\"tenant-001\",\"scope\":{\"tenantId\":\"tenant-001\",\"branchId\":\"branch-001\"},\"at\":\"2026-02-19T10:00:00Z\",\"total\":10}")),
                change("inventory.movements", "mov-it-1", json("{\"id\":\"mov-it-1\",\"tenantId\":\"tenant-001\",\"movementDate\":\"2026-02-19\",\"quantity\":-1}")),
                change("sales.posHandoffAccounting", "h-it-1", json("{\"id\":\"h-it-1\",\"tenantId\":\"tenant-001\"}")),
                change("core.auditEvents", "audit-it-1", json("{\"id\":\"audit-it-1\",\"tenantId\":\"tenant-001\",\"action\":\"sale\"}"))), List.of()));
        assertEquals(List.of(), result.rejected());
        assertEquals(4, result.applied());
    }

    @Test
    void cashierCannotChangeSettingsAccountingOrOtherUsers() throws Exception {
        Principal cashier = login("cashier@quickerp.test");
        assertRejected(store.applyBatch(cashier, batch("settings.taxes", "tax-001", json("{\"id\":\"tax-001\",\"tenantId\":\"tenant-001\",\"code\":\"VAT18\",\"percentage\":0}"))));
        assertRejected(store.applyBatch(cashier, batch("accounting.journals", "jn-x", json("{\"id\":\"jn-x\",\"status\":\"draft\"}"))));
        ArrayNode users = (ArrayNode) record(store.load(cashier), "core.users", StateStore.ALL_RECORD).deepCopy();
        ObjectNode admin = find(users, "usr-001");
        admin.put("name", "Hacked");
        assertRejected(store.applyBatch(cashier, batch("core.users", StateStore.ALL_RECORD, users)));
    }

    @Test
    void usersCanEditOnlySafeFieldsOfTheirOwnRecord() {
        Principal cashier = login("cashier@quickerp.test");
        ArrayNode users = (ArrayNode) record(store.load(cashier), "core.users", StateStore.ALL_RECORD).deepCopy();
        find(users, "usr-009").put("name", "Cashier Renamed");
        StateStore.BatchResult renamed = store.applyBatch(cashier, batch("core.users", StateStore.ALL_RECORD, users));
        assertEquals(List.of(), renamed.rejected());
        find(users, "usr-009").put("roleId", "role-001");
        assertRejected(store.applyBatch(cashier, batch("core.users", StateStore.ALL_RECORD, users)));
        find(users, "usr-009").put("roleId", "role-009").putArray("branchIds").add("branch-001").add("branch-002");
        assertRejected(store.applyBatch(cashier, batch("core.users", StateStore.ALL_RECORD, users)));
    }

    @Test
    void userAdministratorsCannotEscalateOrTakeOverStrongerAccounts() {
        Principal admin = login("admin@quickerp.test");
        ObjectNode role = mapper.createObjectNode().put("id", "role-useradmin").put("tenantId", TENANT).put("scope", "tenant").put("name", "User admin");
        role.putArray("permissions").add("settings.users.create").add("settings.users.edit").add("customers.view");
        assertEquals(List.of(), store.applyBatch(admin, batch("core.roles", "role-useradmin", role)).rejected());
        ArrayNode users = (ArrayNode) record(store.load(admin), "core.users", StateStore.ALL_RECORD).deepCopy();
        find(users, "usr-004").put("roleId", "role-useradmin");
        assertEquals(List.of(), store.applyBatch(admin, batch("core.users", StateStore.ALL_RECORD, users)).rejected());

        Principal userAdmin = login("sales.executive@quickerp.test");
        ArrayNode list = (ArrayNode) record(store.load(userAdmin), "core.users", StateStore.ALL_RECORD).deepCopy();
        ObjectNode recruit = mapper.createObjectNode().put("id", "usr-new-1").put("name", "New").put("email", "new1@quickerp.test")
                .put("tenantId", TENANT).put("roleId", "role-001").put("status", "active");
        list.add(recruit);
        assertRejected(store.applyBatch(userAdmin, batch("core.users", StateStore.ALL_RECORD, list)));
        recruit.put("roleId", "role-useradmin");
        assertEquals(List.of(), store.applyBatch(userAdmin, batch("core.users", StateStore.ALL_RECORD, list)).rejected());
        find(list, "usr-001").put("name", "Taken over");
        assertRejected(store.applyBatch(userAdmin, batch("core.users", StateStore.ALL_RECORD, list)));
        assertThrows(ApiException.class, () -> auth.setPassword(userAdmin, "usr-001", "Another-password-1"));
    }

    @Test
    void theLastAdministratorCannotBeRemoved() {
        Principal admin = login("admin@quickerp.test");
        ObjectNode role = (ObjectNode) record(store.load(admin), "core.roles", "role-001").deepCopy();
        role.putArray("permissions").add("customers.view");
        StateStore.BatchResult result = store.applyBatch(admin, batch("core.roles", "role-001", role));
        assertRejected(result);
        assertTrue(result.rejected().get(0).message().contains("administrator"));
    }

    @Test
    void journalsFollowTheAccountingRules() throws Exception {
        Principal accountant = login("accountant@quickerp.test");
        String unbalanced = "[{\"accountId\":\"acct-1200\",\"debit\":100,\"credit\":0},{\"accountId\":\"acct-3000\",\"debit\":0,\"credit\":90}]";
        String balanced = "[{\"accountId\":\"acct-1200\",\"debit\":100,\"credit\":0},{\"accountId\":\"acct-3000\",\"debit\":0,\"credit\":100}]";
        for (String status : List.of("draft", "pending_approval", "approved")) {
            assertEquals(List.of(), store.applyBatch(accountant, batch("accounting.journals", "jn-it", journal(status, balanced))).rejected(), status);
        }
        assertRejected(store.applyBatch(accountant, batch("accounting.journals", "jn-it", journal("posted", unbalanced))));
        assertEquals(List.of(), store.applyBatch(accountant, batch("accounting.journals", "jn-it", journal("posted", balanced))).rejected());
        String changed = "[{\"accountId\":\"acct-1200\",\"debit\":500,\"credit\":0},{\"accountId\":\"acct-3000\",\"debit\":0,\"credit\":500}]";
        assertRejected(store.applyBatch(accountant, batch("accounting.journals", "jn-it", journal("posted", changed))));
        assertRejected(store.applyBatch(accountant, new StateStore.BatchRequest("it",
                List.of(new StateStore.Change("accounting.journals", "jn-it", null, true)), List.of())));
        assertRejected(store.applyBatch(accountant, batch("accounting.journals", "jn-skip", journal("posted", unbalanced))));
        assertRejected(store.applyBatch(login("hr@quickerp.test"), batch("accounting.journals", "jn-hr", journal("draft", balanced))));
        assertTrue(store.changes(login("cashier@quickerp.test"), 0, null).records().stream()
                .noneMatch(record -> record.collection().startsWith("accounting.journals")));
    }

    @Test
    void nonAdministratorsCannotReadTenantAuditLogsOrUseAuditPermissions() throws Exception {
        Principal viewer = login("viewer@quickerp.test");
        assertTrue(store.load(viewer).records().stream().noneMatch(row -> row.collection().equals(StateStore.AUDIT_COLLECTION)));
        Principal superAdmin = login("superadmin@quickerp.test");
        assertTrue(store.load(superAdmin).records().stream().noneMatch(row -> row.collection().equals(StateStore.AUDIT_COLLECTION)));
        assertTrue(store.changes(superAdmin, 0, null).records().stream().noneMatch(row -> row.collection().equals(StateStore.AUDIT_COLLECTION)));
        assertRejected(store.applyBatch(viewer, batch("accounting.journals", "jn-v", journal("draft", "[]"))));
        ObjectNode role = mapper.createObjectNode().put("id", "role-audit-blocked").put("tenantId", TENANT)
                .put("scope", "tenant").put("name", "Blocked audit role");
        role.putArray("permissions").add("audit.view");
        assertRejected(store.applyBatch(login("admin@quickerp.test"), batch("core.roles", "role-audit-blocked", role)));
    }

    @Test
    void auditTrailsAreAppendOnly() throws Exception {
        Principal admin = login("admin@quickerp.test");
        ObjectNode event = (ObjectNode) record(store.load(admin), "core.auditEvents", "tenant-audit-001").deepCopy();
        event.put("action", "Rewritten history");
        assertRejected(store.applyBatch(admin, batch("core.auditEvents", "tenant-audit-001", event)));
        StateStore.BatchResult deletion = store.applyBatch(admin, new StateStore.BatchRequest("it",
                List.of(new StateStore.Change("core.auditEvents", "tenant-audit-001", null, true)), List.of()));
        assertEquals(List.of(), deletion.rejected());
        assertEquals(0, deletion.applied());
        assertNotNull(record(store.load(admin), "core.auditEvents", "tenant-audit-001"));
    }

    @Test
    void serverRecordsEveryAcceptedUserChange() throws Exception {
        Principal admin = login("admin@quickerp.test");
        String recordId = "audit-source-it";
        ObjectNode setting = mapper.createObjectNode().put("id", recordId).put("tenantId", TENANT).put("name", "Audit source");
        assertEquals(List.of(), store.applyBatch(admin, batch("settings.departments", recordId, setting)).rejected());

        assertTrue(store.load(admin).records().stream()
                .filter(row -> row.collection().equals(StateStore.AUDIT_COLLECTION))
                .map(StateStore.StoredRecord::data)
                .anyMatch(event -> recordId.equals(event.path("entityId").asText())
                        && admin.userId().equals(event.path("actorId").asText())
                        && "Created".equals(event.path("action").asText())));
    }

    @Test
    void auditMaintenanceExpiresOldDataAndRemindsTenantAdministratorsOncePerMonth() throws Exception {
        Instant now = Instant.parse("2026-11-11T00:00:00Z");
        db.tx(connection -> {
            ObjectNode old = mapper.createObjectNode().put("id", "audit-expired-it").put("tenantId", TENANT)
                    .put("actorId", "usr-001").put("actorName", "Admin User").put("module", "settings")
                    .put("entityType", "Record").put("entityId", "old").put("reference", "old")
                    .put("action", "Updated").put("description", "Old event").put("createdAt", "2026-07-01T00:00:00Z")
                    .put("sensitivity", "normal");
            Sql.update(connection,
                    "INSERT INTO erp_records(tenant_id,collection,record_id,data,deleted,version,change_seq,updated_by) "
                            + "VALUES(?,?,?,CAST(? AS jsonb),FALSE,1,nextval('erp_change_seq'),'it')",
                    TENANT, StateStore.AUDIT_COLLECTION, "audit-expired-it", Sql.writeJson(mapper, old));
            return null;
        });

        AuditRetentionService service = new AuditRetentionService(db, mapper, Clock.fixed(now, ZoneOffset.UTC));
        AuditRetentionService.Result first = service.maintain();
        AuditRetentionService.Result second = service.maintain();
        StateStore.StateView view = store.load(login("admin@quickerp.test"));

        assertTrue(first.expiredAuditEvents() >= 1);
        assertTrue(first.remindersCreated() >= 1);
        assertEquals(0, second.remindersCreated());
        assertEquals(null, record(view, StateStore.AUDIT_COLLECTION, "audit-expired-it"));
        assertNotNull(record(view, "notifications.records", "audit-export-reminder-2026-11-usr-001"));
    }

    @Test
    void hiddenSalaryIsKeptWhenAUserWhoCannotSeeItSavesAnEmployee() {
        Principal admin = login("admin@quickerp.test");
        ObjectNode role = mapper.createObjectNode().put("id", "role-hrclerk").put("tenantId", TENANT).put("scope", "tenant").put("name", "HR clerk");
        role.putArray("permissions").add("hr.attendance.edit");
        assertEquals(List.of(), store.applyBatch(admin, batch("core.roles", "role-hrclerk", role)).rejected());
        ArrayNode users = (ArrayNode) record(store.load(admin), "core.users", StateStore.ALL_RECORD).deepCopy();
        find(users, "usr-006").put("roleId", "role-hrclerk");
        assertEquals(List.of(), store.applyBatch(admin, batch("core.users", StateStore.ALL_RECORD, users)).rejected());

        Principal clerk = login("inventory@quickerp.test");
        ObjectNode employee = (ObjectNode) record(store.load(clerk), "hr.employees", "emp-002").deepCopy();
        assertFalse(employee.has("salary"));
        employee.put("phone", "+94 11 000 0000");
        assertEquals(List.of(), store.applyBatch(clerk, batch("hr.employees", "emp-002", employee)).rejected());
        JsonNode saved = record(store.load(admin), "hr.employees", "emp-002");
        assertEquals("+94 11 000 0000", saved.path("phone").asText());
        assertTrue(saved.path("salary").isNumber());
    }

    @Test
    void neverSavedCollectionsAreSeededOnceThenProtected() throws Exception {
        Principal cashier = login("cashier@quickerp.test");
        StateStore.BatchResult seed = store.applyBatch(cashier, new StateStore.BatchRequest("it",
                List.of(change("settings.brandNew", "x1", json("{\"id\":\"x1\",\"tenantId\":\"tenant-001\"}"))), List.of("settings.brandNew")));
        assertEquals(List.of(), seed.rejected());
        assertRejected(store.applyBatch(cashier, batch("settings.brandNew", "x1", json("{\"id\":\"x1\",\"tenantId\":\"tenant-001\",\"changed\":true}"))));
    }

    @Test
    void signOutAndPasswordChangesEndSessions() {
        AuthService.LoginResult first = auth.login("pos.supervisor@quickerp.test", PASSWORD, "127.0.0.1");
        Principal principal = auth.authenticate(first.token());
        auth.logout(principal);
        assertEquals(401, assertThrows(ApiException.class, () -> auth.authenticate(first.token())).getStatus());

        AuthService.LoginResult second = auth.login("pos.supervisor@quickerp.test", PASSWORD, "127.0.0.2");
        AuthService.LoginResult otherDevice = auth.login("pos.supervisor@quickerp.test", PASSWORD, "127.0.0.3");
        TokenService.Issued fresh = auth.changePassword(auth.authenticate(second.token()), PASSWORD, "Brand-new-password-9");
        assertEquals(401, assertThrows(ApiException.class, () -> auth.authenticate(otherDevice.token())).getStatus());
        assertEquals(401, assertThrows(ApiException.class, () -> auth.authenticate(second.token())).getStatus());
        assertNotNull(auth.authenticate(fresh.token()));
    }

    @Test
    void webShopOrdersAreRepricedByTheServer() throws Exception {
        JsonNode product = record(store.load(login("admin@quickerp.test")), "products.records", "prod-003");
        double unit = WebShopValidator.regularPrice(product, 2);
        double line = WebShopValidator.money(2 * unit);
        double tax = WebShopValidator.money(line * 0.18);
        ObjectNode order = (ObjectNode) json("{\"id\":\"web-it-1\",\"trackingToken\":\"" + UUID.randomUUID() + "\",\"scope\":{\"tenantId\":\"tenant-001\",\"branchId\":\"branch-001\"},"
                + "\"customer\":{\"name\":\"Nimal\",\"phone\":\"0771234567\"},\"items\":[{\"productId\":\"prod-003\",\"name\":\"x\",\"quantity\":2,\"unitPrice\":" + unit
                + ",\"tax\":" + tax + ",\"total\":" + WebShopValidator.money(line + tax) + "}],\"subtotal\":" + line + ",\"tax\":" + tax
                + ",\"total\":" + WebShopValidator.money(line + tax) + ",\"status\":\"new\",\"paymentStatus\":\"pending\",\"createdAt\":\"" + Instant.now() + "\"}");
        StateStore.BatchResult accepted = store.publicBatch(TENANT, batch("storefront.orders", "web-it-1", order), "203.0.113.1");
        assertEquals(List.of(), accepted.rejected());

        ObjectNode cheap = order.deepCopy().put("id", "web-it-2");
        ((ObjectNode) cheap.get("items").get(0)).put("unitPrice", 1);
        assertRejected(store.publicBatch(TENANT, batch("storefront.orders", "web-it-2", cheap), "203.0.113.1"));
        ObjectNode paid = order.deepCopy().put("id", "web-it-3").put("paymentStatus", "paid");
        assertRejected(store.publicBatch(TENANT, batch("storefront.orders", "web-it-3", paid), "203.0.113.1"));
        ObjectNode review = (ObjectNode) json("{\"id\":\"rev-it\",\"tenantId\":\"tenant-001\",\"branchId\":\"branch-001\",\"orderId\":\"web-it-1\",\"status\":\"pending\",\"rating\":5}");
        assertRejected(store.publicBatch(TENANT, batch("storefront.reviews", "rev-it", review), "203.0.113.1"));
        assertRejected(store.publicBatch(TENANT, batch("core.roles", "role-001", json("{\"id\":\"role-001\"}")), "203.0.113.1"));
    }

    @Test
    void provisionedTenantsStartWithoutDemoRecordsAndHaveAWorkingOwner() throws Exception {
        Principal superAdmin = login("superadmin@quickerp.test");
        provisioning.provision(superAdmin, "lanka-traders", new ProvisioningService.ProvisionRequest(
                "Lanka Traders", "Owner Name", "owner@lankatraders.lk", "Owner-password-1", null));
        Principal owner = auth.authenticate(auth.login("owner@lankatraders.lk", "Owner-password-1", "127.0.0.9").token());
        StateStore.StateView view = store.load(owner);
        assertTrue(view.records().stream().filter(record -> record.collection().equals(StateStore.AUDIT_COLLECTION))
                .allMatch(record -> "lanka-traders".equals(record.data().path("tenantId").asText())));
        assertTrue(view.records().stream().allMatch(record ->
                record.collection().equals("core.roles") || record.collection().equals("core.users")
                        || record.collection().equals(StateStore.AUDIT_COLLECTION)));
        assertTrue(view.collections().contains("core.branches"));
        assertTrue(view.collections().contains("settings.company"));
        assertEquals(List.of(), store.applyBatch(owner, batch("settings.taxes", "tax-own", json("{\"id\":\"tax-own\",\"tenantId\":\"lanka-traders\"}"))).rejected());
        assertTrue(store.load(login("admin@quickerp.test")).records().stream().noneMatch(record -> record.recordId().equals("tax-own")));
    }

    @Test
    void loginActivityTracksAndRevokesRealTokens() {
        AuthService.LoginResult first = auth.login("admin@quickerp.test", PASSWORD, "127.0.0.1", "Chrome/140 Windows");
        AuthService.LoginResult second = auth.login("admin@quickerp.test", PASSWORD, "127.0.0.2", "Chrome/140 Windows");
        Principal current = auth.authenticate(second.token());
        TokenService.Issued preTracking = tokens.issue(current.userId(), current.tenantId(), false,
                tokens.verify(second.token()).version());
        Principal recovered = auth.authenticate(preTracking.token());
        auth.observeCurrentLogin(recovered, preTracking.token(), "127.0.0.5", "Firefox/130 Windows");
        assertTrue(auth.loginActivity(recovered).stream().anyMatch(row -> row.id().equals(recovered.tokenId())
                && row.isCurrent() && row.ipAddress().equals("127.0.0.5")));
        String firstId = tokens.verify(first.token()).tokenId();
        assertTrue(auth.loginActivity(current).stream().anyMatch(row -> row.id().equals(firstId) && row.status().equals("active")));
        assertTrue(auth.loginActivity(current).stream().anyMatch(row -> row.isCurrent() && row.id().equals(current.tokenId())));
        assertThrows(ApiException.class, () -> auth.revokeLoginActivity(current, current.tokenId()));
        auth.revokeLoginActivity(current, firstId);
        assertThrows(ApiException.class, () -> auth.authenticate(first.token()));
        assertTrue(auth.loginActivity(current).stream().anyMatch(row -> row.id().equals(firstId) && row.status().equals("revoked")));
        AuthService.LoginResult third = auth.login("admin@quickerp.test", PASSWORD, "127.0.0.4", "Firefox/130 Windows");
        assertTrue(auth.revokeOtherLoginActivity(current) >= 1);
        assertThrows(ApiException.class, () -> auth.authenticate(third.token()));
        assertEquals(current.tokenId(), auth.authenticate(second.token()).tokenId());
        assertThrows(ApiException.class, () -> auth.login("admin@quickerp.test", "wrong-password", "127.0.0.3", "Chrome/140"));
        assertTrue(auth.loginActivity(current).stream().anyMatch(row -> row.status().equals("failed") && row.ipAddress().equals("127.0.0.3")));
    }

    // ---------------------------------------------------------------- helpers

    private Principal login(String email) {
        AuthService.LoginResult result = auth.login(email, PASSWORD, "10.0.0." + Math.abs(email.hashCode() % 200));
        return auth.authenticate(result.token());
    }

    private JsonNode record(StateStore.StateView view, String collection, String recordId) {
        return view.records().stream().filter(record -> record.collection().equals(collection) && record.recordId().equals(recordId))
                .map(StateStore.StoredRecord::data).findFirst().orElse(null);
    }

    private static ObjectNode find(ArrayNode users, String id) {
        for (JsonNode user : users) if (id.equals(user.path("id").asText())) return (ObjectNode) user;
        throw new AssertionError("No user " + id);
    }

    private ObjectNode journal(String status, String lines) throws Exception {
        return (ObjectNode) json("{\"id\":\"" + (status.equals("draft") && lines.equals("[]") ? "jn-v" : "jn-it") + "\",\"tenantId\":\"tenant-001\",\"branchId\":\"branch-001\","
                + "\"date\":\"2026-02-19\",\"reference\":\"JV-IT\",\"status\":\"" + status + "\",\"notes\":\"Test\",\"lines\":" + lines
                + ",\"attachments\":[],\"history\":[],\"source\":\"manual\"}");
    }

    private StateStore.BatchRequest batch(String collection, String recordId, JsonNode data) {
        JsonNode body = data;
        if (data.isObject() && data.has("id") && !recordId.equals(data.path("id").asText())) body = ((ObjectNode) data.deepCopy()).put("id", recordId);
        return new StateStore.BatchRequest("it", List.of(change(collection, recordId, body)), List.of());
    }

    private StateStore.BatchRequest deleteBatch(String collection, String recordId) {
        return new StateStore.BatchRequest("it", List.of(new StateStore.Change(collection, recordId, null, true)), List.of());
    }

    private static StateStore.Change change(String collection, String recordId, JsonNode data) {
        return new StateStore.Change(collection, recordId, data, false);
    }

    private static void assertRejected(StateStore.BatchResult result) {
        assertFalse(result.rejected().isEmpty(), "the change should have been rejected");
        assertEquals(0, result.applied());
    }

    private JsonNode json(String text) throws Exception {
        return mapper.readTree(text);
    }

    private static InputStream stream(String path) {
        InputStream stream = StateStoreIntegrationTest.class.getClassLoader().getResourceAsStream(path);
        if (stream == null) throw new IllegalStateException("Missing resource " + path);
        return stream;
    }

    private static String resource(String path) throws Exception {
        try (InputStream stream = stream(path)) {
            return new String(stream.readAllBytes(), StandardCharsets.UTF_8);
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> appConfig() throws Exception {
        try (InputStream stream = stream("application.yml")) {
            Map<String, Object> root = new Yaml().load(stream);
            return (Map<String, Object>) root.get("app");
        }
    }

    @SuppressWarnings("unchecked")
    private static Map<String, Object> map(Map<String, Object> parent, String key) {
        return (Map<String, Object>) parent.get(key);
    }

    @SuppressWarnings("unchecked")
    private static List<String> list(Map<String, Object> parent, String key) {
        Object value = parent == null ? null : parent.get(key);
        return value == null ? List.of() : (List<String>) value;
    }

    @SuppressWarnings("unchecked")
    private static AccessPolicy policy(Map<String, Object> app) {
        Map<String, Object> access = map(app, "access");
        List<CollectionRule> rules = new ArrayList<>();
        for (Map<String, Object> rule : (List<Map<String, Object>>) access.get("rules")) {
            rules.add(new CollectionRule((String) rule.get("collection"), list(rule, "read"), list(rule, "write"),
                    Boolean.TRUE.equals(rule.get("append-only")), list(rule, "redact-fields"), list(rule, "redact-unless"),
                    Boolean.TRUE.equals(rule.get("platform-only"))));
        }
        return new AccessPolicy(rules, Set.copyOf(list(access, "server-seeded-collections")),
                Set.copyOf(list(access, "default-creatable-collections")));
    }
}
