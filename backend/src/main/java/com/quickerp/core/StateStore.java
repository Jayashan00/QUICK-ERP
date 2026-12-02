package com.quickerp.core;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.NullNode;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Savepoint;
import java.time.Instant;
import java.time.LocalDate;
import java.time.Month;
import java.time.YearMonth;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import java.util.TreeSet;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Tenant-scoped storage for ERP module data.
 *
 * Every record is a JSONB document identified by (tenant, collection, recordId).
 * Each write takes a new value from a global sequence (change_seq); clients pull
 * the records changed after the last sequence they have seen. Writes of one
 * tenant are serialised with an advisory lock, so sequence numbers become
 * visible in order and no change is skipped by a reader.
 *
 * Access is enforced here for every tenant user:
 * <ul>
 *   <li>{@link AccessPolicy}: which collections a caller may read and write, hidden fields, append-only audit trails;</li>
 *   <li>core.users and core.roles: no privilege escalation, no self-promotion, no administrator lock-out;</li>
 *   <li>accounting.journals: status workflow, approval and posting permissions, balanced and locked posted journals;</li>
 *   <li>web shop: prices, taxes and statuses of anonymous orders are recalculated and verified.</li>
 * </ul>
 */
public final class StateStore {

    public static final String ALL_RECORD = "__all__";
    public static final String ORDER_RECORD = "__order__";
    public static final String VALUE_RECORD = "__value__";
    public static final String USERS_COLLECTION = "core.users";
    public static final String AUDIT_COLLECTION = "core.auditEvents";
    public static final String SUPPORT_COLLECTION = "support.tickets";
    public static final String PLATFORM_FOUNDATION = "platform.foundation";
    public static final String WEB_ORDERS = "storefront.orders";
    public static final String WEB_REVIEWS = "storefront.reviews";

    private static final Pattern COLLECTION_NAME = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9_.:-]{0,119}$");
    private static final int MAX_RECORD_ID = 200;
    private static final int CHANGES_PAGE = 5000;
    private static final int MAX_PUBLIC_RECORD_BYTES = 64 * 1024;
    private static final Set<String> USER_STATUSES = Set.of("active", "inactive", "suspended", "invited");
    /** Fields of their own user record that a signed-in user may change without user-management permission. */
    private static final List<String> SELF_EDITABLE_FIELDS = List.of(
            "name", "phone", "avatar", "avatarUrl", "photoUrl", "preferences", "theme", "language", "locale", "timezone", "updatedAt");

    /** A stored record; {@code version} goes up by one with every change and is used to detect edit conflicts. */
    public record StoredRecord(String collection, String recordId, JsonNode data, long version) {
        public StoredRecord(String collection, String recordId, JsonNode data) {
            this(collection, recordId, data, 0L);
        }
    }

    public record ChangeRecord(String collection, String recordId, JsonNode data, boolean deleted, long version) {
    }

    public record StateView(long cursor, List<String> collections, List<StoredRecord> records) {
    }

    public record ChangesView(long cursor, List<ChangeRecord> records) {
    }

    /**
     * One change sent by the browser. {@code baseVersion} is the version of the record the browser last saw
     * (0 for a record it is creating); when it no longer matches, someone else saved the record in the meantime
     * and the change is refused as an edit conflict instead of overwriting their work. Without a baseVersion
     * (older browsers) the change is applied as before.
     */
    public record Change(String collection, String recordId, JsonNode data, Boolean deleted, Long baseVersion) {
        public Change(String collection, String recordId, JsonNode data, Boolean deleted) {
            this(collection, recordId, data, deleted, null);
        }

        boolean isDelete() {
            return Boolean.TRUE.equals(deleted);
        }
    }

    public record BatchRequest(String clientId, List<Change> changes, List<String> seeded) {
    }

    /** A refused change together with the authoritative server state the browser must restore. */
    public record Rejection(String collection, String recordId, String message, JsonNode data, boolean deleted, long version) {
        public Rejection(String collection, String recordId, String message) {
            this(collection, recordId, message, NullNode.getInstance(), true, 0L);
        }
    }

    /** A change refused because someone else saved the record first: the browser shows this latest version instead. */
    public record Conflict(String collection, String recordId, JsonNode data, boolean deleted, long version) {
    }

    /** The version a record has after this batch (for changes that were applied or were already up to date). */
    public record SavedVersion(String collection, String recordId, long version) {
    }

    public record BatchResult(long cursor, int applied, List<Rejection> rejected, List<Conflict> conflicts, List<SavedVersion> versions) {
        public BatchResult(long cursor, int applied, List<Rejection> rejected) {
            this(cursor, applied, rejected, List.of(), List.of());
        }
    }

    private record StoredState(JsonNode data, boolean deleted, long version) {
    }

    /** What the access checks decided for one change. */
    private record Decision(boolean ignore, JsonNode data) {
        static Decision ignored() {
            return new Decision(true, null);
        }
    }

    private final Db db;
    private final ObjectMapper mapper;
    private final CoreSettings settings;
    private final PasswordHasher hasher;
    private final AccessRules access;
    private final AccessPolicy policy;
    private final RateLimiter publicWrites;

    public StateStore(Db db, ObjectMapper mapper, CoreSettings settings, PasswordHasher hasher, AccessRules access, AccessPolicy policy) {
        this.db = db;
        this.mapper = mapper;
        this.settings = settings;
        this.hasher = hasher;
        this.access = access;
        this.policy = policy == null ? AccessPolicy.openPolicy() : policy;
        this.publicWrites = new RateLimiter(Math.max(1, settings.publicWritesPerMinute()), 60_000L);
    }

    // ------------------------------------------------------------------ reads

    public StateView load(Principal principal) {
        return db.snapshot(connection -> {
            String tenant = principal.scopeTenant();
            boolean platform = principal.superAdmin();
            Permissions permissions = access.permissions(connection, principal);
            Set<String> allowedBranches = allowedBranches(connection, principal);
            List<StoredRecord> records = new ArrayList<>();
            Set<String> collections = new TreeSet<>(seededCollections(connection, tenant));
            String sql = platform
                    ? "SELECT collection, record_id, data, version FROM erp_records WHERE NOT deleted AND (tenant_id = ? OR collection = ANY (?)) ORDER BY collection, change_seq"
                    : "SELECT collection, record_id, data, version FROM erp_records WHERE NOT deleted AND tenant_id = ? ORDER BY collection, change_seq";
            try (PreparedStatement statement = platform
                    ? Sql.prepare(connection, sql, tenant, settings.sharedCollections())
                    : Sql.prepare(connection, sql, tenant);
                 ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    String collection = rows.getString(1);
                    // The name is always reported, so the client never fills a hidden collection with starter data.
                    collections.add(collection);
                    if (AUDIT_COLLECTION.equals(collection) && !isTenantAdministrator(principal)) continue;
                    if (!platform && !policy.canRead(permissions, collection)) continue;
                    JsonNode data = visible(connection, principal, permissions, platform, allowedBranches, collection,
                            rows.getString(2), Sql.readJson(mapper, rows.getString(3)));
                    if (data == null) continue;
                    records.add(new StoredRecord(collection, rows.getString(2), data, rows.getLong(4)));
                }
            }
            if (platform) collections.addAll(settings.sharedCollections());
            else collections.addAll(policy.hiddenCollections(permissions));
            return new StateView(maxSequence(connection, principal), new ArrayList<>(collections), records);
        });
    }

    public ChangesView changes(Principal principal, long since, String clientId) {
        String client = sanitizeClient(clientId);
        return db.snapshot(connection -> {
            boolean platform = principal.superAdmin();
            Permissions permissions = access.permissions(connection, principal);
            Set<String> allowedBranches = allowedBranches(connection, principal);
            String sql = platform
                    ? "SELECT collection, record_id, data, deleted, change_seq, client_id, version FROM erp_records WHERE change_seq > ? AND (tenant_id = ? OR collection = ANY (?)) ORDER BY change_seq LIMIT " + CHANGES_PAGE
                    : "SELECT collection, record_id, data, deleted, change_seq, client_id, version FROM erp_records WHERE change_seq > ? AND tenant_id = ? ORDER BY change_seq LIMIT " + CHANGES_PAGE;
            List<ChangeRecord> records = new ArrayList<>();
            long cursor = Math.max(0, since);
            try (PreparedStatement statement = platform
                    ? Sql.prepare(connection, sql, Math.max(0, since), principal.scopeTenant(), settings.sharedCollections())
                    : Sql.prepare(connection, sql, Math.max(0, since), principal.scopeTenant());
                 ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    cursor = rows.getLong("change_seq");
                    if (client != null && client.equals(rows.getString("client_id"))) continue;
                    String collection = rows.getString("collection");
                    if (AUDIT_COLLECTION.equals(collection) && !isTenantAdministrator(principal)) continue;
                    if (!platform && !policy.canRead(permissions, collection)) continue;
                    boolean deleted = rows.getBoolean("deleted");
                    JsonNode stored = Sql.readJson(mapper, rows.getString("data"));
                    JsonNode shown = visible(connection, principal, permissions, platform, allowedBranches, collection,
                            rows.getString("record_id"), stored);
                    if (shown == null) continue;
                    JsonNode data = deleted ? NullNode.getInstance() : shown;
                    records.add(new ChangeRecord(collection, rows.getString("record_id"), data, deleted, rows.getLong("version")));
                }
            }
            return new ChangesView(cursor, records);
        });
    }

    private JsonNode visible(Connection connection, Principal principal, Permissions permissions, boolean platform,
                             Set<String> allowedBranches, String collection, String recordId, JsonNode data) throws SQLException {
        if (platform) return SUPPORT_COLLECTION.equals(collection) ? escalatedSupportData(data) : data;
        JsonNode redacted = AccessPolicy.redact(data, policy.redactedFields(permissions, collection));
        if (!rowScopedCollection(collection)) return redacted;
        if (ORDER_RECORD.equals(recordId)) return mapper.createArrayNode();
        if (redacted != null && redacted.isArray()) {
            ArrayNode shown = mapper.createArrayNode();
            for (JsonNode item : redacted) if (rowVisible(principal, permissions, allowedBranches, collection, item)) shown.add(restrictNoticeReport(principal, permissions, collection, item));
            return shown;
        }
        if (redacted == null || !redacted.isObject()) return null;
        return rowVisible(principal, permissions, allowedBranches, collection, redacted) ? restrictNoticeReport(principal, permissions, collection, redacted) : null;
    }

    private static JsonNode restrictNoticeReport(Principal principal, Permissions permissions, String collection, JsonNode row) {
        if (!"notifications.notices".equals(collection) || permissions.isAll() || !row.isObject()) return row.deepCopy();
        ObjectNode safe = ((ObjectNode) row).deepCopy();
        ArrayNode ownAcknowledgement = safe.putArray("acknowledgedBy");
        for (JsonNode userId : row.path("acknowledgedBy")) {
            if (principal.userId().equals(userId.asText())) ownAcknowledgement.add(principal.userId());
        }
        safe.remove("recipientUserIds");
        if ("users".equals(Sql.text(row, "audience"))) {
            safe.putArray("userIds").add(principal.userId());
        }
        return safe;
    }

    private static boolean rowScopedCollection(String collection) {
        return AUDIT_COLLECTION.equals(collection) || "notifications.records".equals(collection) || "notifications.state".equals(collection)
                || "notifications.notices".equals(collection) || "settings.notificationPreferences".equals(collection)
                || SUPPORT_COLLECTION.equals(collection);
    }

    private static boolean rowVisible(Principal principal, Permissions permissions, Set<String> allowedBranches,
                                      String collection, JsonNode row) {
        if (!principal.tenantId().equals(Sql.text(row, "tenantId"))) return false;
        if ("notifications.state".equals(collection) || "settings.notificationPreferences".equals(collection)) {
            return principal.userId().equals(Sql.text(row, "userId"));
        }
        if ("notifications.notices".equals(collection)) {
            return noticeVisible(principal, permissions, allowedBranches, row);
        }
        if (SUPPORT_COLLECTION.equals(collection)) {
            return isTenantAdministrator(principal) || principal.userId().equals(row.path("createdBy").path("id").asText());
        }
        if (RecordGuards.TRANSFERS.equals(collection)) {
            String src = Sql.text(row, "sourceBranchId");
            String dst = Sql.text(row, "destinationBranchId");
            return allowedBranches.isEmpty() || (src != null && allowedBranches.contains(src)) || (dst != null && allowedBranches.contains(dst));
        }
        if (RecordGuards.WAREHOUSES.equals(collection) || RecordGuards.LOCATIONS.equals(collection)) {
            return true;
        }
        String branchId = Sql.text(row, "branchId");
        if (branchId != null && !branchId.isBlank() && !allowedBranches.contains(branchId)
                && !(AUDIT_COLLECTION.equals(collection) && isTenantAdministrator(principal))) return false;
        if (AUDIT_COLLECTION.equals(collection)) {
            String sensitivity = Sql.text(row, "sensitivity");
            if ("security".equals(sensitivity) && !permissions.matches("audit.security.view")) return false;
            return !"sensitive".equals(sensitivity) || permissions.matches("audit.sensitive.view");
        }
        if ("notifications.records".equals(collection)) {
            String required = Sql.text(row, "requiredPermission");
            if (required != null && !required.isBlank() && !permissions.matches(required)) return false;
            return !"user".equals(Sql.text(row, "audience")) || principal.userId().equals(Sql.text(row, "userId"));
        }
        return true;
    }

    private JsonNode escalatedSupportData(JsonNode data) {
        if (data == null || data.isNull()) return null;
        if (data.isObject()) return Sql.text(data, "sentToSuperAdminAt") != null ? data.deepCopy() : null;
        if (data.isArray()) {
            ArrayNode escalated = mapper.createArrayNode();
            for (JsonNode row : data) if (row.isObject() && Sql.text(row, "sentToSuperAdminAt") != null) escalated.add(row.deepCopy());
            return escalated;
        }
        return data.deepCopy();
    }

    private static boolean noticeVisible(Principal principal, Permissions permissions, Set<String> allowedBranches, JsonNode row) {
        if (permissions.isAll() && principal.userId().equals(Sql.text(row, "createdBy"))) return true;
        String today = java.time.LocalDate.now(java.time.ZoneOffset.UTC).toString();
        if (!row.path("isActive").asBoolean(false)) return false;
        String publishDate = Sql.text(row, "publishDate");
        String expiryDate = Sql.text(row, "expiryDate");
        if (publishDate == null || publishDate.compareTo(today) > 0 || expiryDate != null && !expiryDate.isBlank() && expiryDate.compareTo(today) < 0) return false;
        String audience = Sql.text(row, "audience");
        if ("company".equals(audience)) return true;
        if ("branch".equals(audience)) {
            String branchId = Sql.text(row, "branchId");
            return branchId != null && allowedBranches.contains(branchId);
        }
        if ("users".equals(audience)) {
            JsonNode users = row.path("userIds");
            if (!users.isArray()) return false;
            for (JsonNode user : users) if (principal.userId().equals(user.asText())) return true;
        }
        return false;
    }

    private Set<String> allowedBranches(Connection connection, Principal principal) throws SQLException {
        if (principal.superAdmin()) return Set.of();
        Set<String> result = new LinkedHashSet<>();
        if (isTenantAdministrator(principal)) {
            try (PreparedStatement statement = Sql.prepare(connection,
                    "SELECT record_id FROM erp_records WHERE tenant_id = ? AND collection = 'core.branches' "
                            + "AND NOT deleted AND COALESCE(data->>'isActive', 'true') = 'true'",
                    principal.tenantId());
                 ResultSet rows = statement.executeQuery()) {
                while (rows.next()) result.add(rows.getString(1));
            }
            if (!result.isEmpty()) return result;
        }
        try (PreparedStatement statement = Sql.prepare(connection,
                "SELECT profile FROM app_users WHERE id = ? AND tenant_id = ?", principal.userId(), principal.tenantId());
             ResultSet rows = statement.executeQuery()) {
            if (!rows.next()) return result;
            JsonNode profile = Sql.readJson(mapper, rows.getString(1));
            for (String field : List.of("allowedBranchIds", "branchIds")) {
                JsonNode values = profile.path(field);
                if (values.isArray()) values.forEach(value -> { if (!value.asText().isBlank()) result.add(value.asText()); });
            }
            String defaultBranch = Sql.text(profile, "defaultBranchId");
            if (defaultBranch != null && !defaultBranch.isBlank()) result.add(defaultBranch);
        }
        return result;
    }

    private static boolean isTenantAdministrator(Principal principal) {
        return !principal.superAdmin() && "role-001".equals(principal.roleId());
    }

    // ----------------------------------------------------------------- writes

    public BatchResult applyBatch(Principal principal, BatchRequest request) {
        if (request == null) throw ApiException.badRequest("The request body is missing.");
        List<Change> changes = request.changes() == null ? List.of() : request.changes();
        List<String> seeded = request.seeded() == null ? List.of() : request.seeded();
        if (changes.size() > settings.maxBatchChanges()) {
            throw ApiException.badRequest("A batch may contain at most " + settings.maxBatchChanges() + " changes.");
        }
        for (String collection : seeded) {
            if (collection == null || !COLLECTION_NAME.matcher(collection).matches()) {
                throw ApiException.badRequest("Invalid collection name in the seeded list.");
            }
        }
        String client = sanitizeClient(request.clientId());

        // Roles first and users last, so role changes saved in the same batch are visible to the user checks.
        List<Change> ordered = new ArrayList<>();
        changes.stream().filter(change -> change != null && RecordGuards.ROLES.equals(change.collection())).forEach(ordered::add);
        changes.stream().filter(change -> change == null
                || !RecordGuards.ROLES.equals(change.collection()) && !USERS_COLLECTION.equals(change.collection())).forEach(ordered::add);
        changes.stream().filter(change -> change != null && USERS_COLLECTION.equals(change.collection())).forEach(ordered::add);

        return db.tx(connection -> {
            List<Rejection> rejected = new ArrayList<>();
            List<Change> valid = new ArrayList<>();
            List<String> targets = new ArrayList<>();
            for (Change change : ordered) {
                String problem = validate(change, settings.maxRecordBytes());
                if (problem != null) {
                    rejected.add(new Rejection(change == null ? "" : String.valueOf(change.collection()),
                            change == null ? "" : String.valueOf(change.recordId()), problem));
                    continue;
                }
                valid.add(change);
                targets.add(resolveTarget(connection, principal, change));
            }

            Set<String> locks = new TreeSet<>();
            locks.add("t:" + principal.scopeTenant());
            locks.addAll(targets.stream().map(target -> "t:" + target).toList());
            if (valid.stream().anyMatch(change -> settings.sharedCollections().contains(change.collection()))) locks.add("shared");
            for (String key : locks) Sql.lock(connection, key);

            // Authority is decided on the state before this batch, so a batch cannot raise its own permissions.
            Permissions permissions = access.permissions(connection, principal);
            Set<String> alreadySeeded = new HashSet<>(seededCollections(connection, principal.scopeTenant()));
            List<Conflict> conflicts = new ArrayList<>();
            List<SavedVersion> versions = new ArrayList<>();
            Map<String, String> stockProblems = principal.superAdmin() ? Map.of()
                    : StockLedger.check(this, connection, principal.tenantId(), valid, alreadySeeded);
            int applied = 0;
            for (int index = 0; index < valid.size(); index++) {
                Change change = valid.get(index);
                String tenant = targets.get(index);
                Savepoint savepoint = connection.setSavepoint();
                try {
                    String stockProblem = stockProblems.get(change.collection() + "\u0000" + change.recordId());
                    if (stockProblem != null) throw ApiException.forbidden(stockProblem);
                    StoredState before = ORDER_RECORD.equals(change.recordId()) ? null
                            : storedState(connection, tenant, change.collection(), change.recordId());
                    StoredState current = change.baseVersion() == null ? null : before;
                    if (change.baseVersion() != null && !ORDER_RECORD.equals(change.recordId())
                            && (current == null ? change.baseVersion() > 0 : current.version() != change.baseVersion())) {
                        boolean gone = current == null || current.deleted();
                        boolean hidden = !principal.superAdmin() && !policy.canRead(permissions, change.collection());
                        JsonNode conflictData = gone || hidden ? NullNode.getInstance()
                                : visible(connection, principal, permissions, principal.superAdmin(), allowedBranches(connection, principal),
                                        change.collection(), change.recordId(), current.data());
                        conflicts.add(new Conflict(change.collection(), change.recordId(),
                                conflictData == null ? NullNode.getInstance() : conflictData,
                                gone, current == null ? 0 : current.version()));
                        connection.releaseSavepoint(savepoint);
                        continue;
                    }
                    Decision decision = authorize(connection, principal, permissions, tenant, change, alreadySeeded);
                    if (decision.ignore()) {
                        connection.releaseSavepoint(savepoint);
                        recordVersion(connection, tenant, change, versions);
                        continue;
                    }
                    Change effective = new Change(change.collection(), change.recordId(), decision.data(), change.deleted());
                    runHooks(connection, principal, permissions, tenant, effective);
                    boolean changed = effective.isDelete()
                            ? markDeleted(connection, tenant, effective.collection(), effective.recordId(), principal.userId(), client)
                            : upsert(connection, tenant, effective.collection(), effective.recordId(), dataOf(effective), principal.userId(), client);
                    if (changed) {
                        applied++;
                        recordAuditEvent(connection, principal, tenant, effective, before);
                    }
                    connection.releaseSavepoint(savepoint);
                    recordVersion(connection, tenant, effective, versions);
                } catch (ApiException error) {
                    connection.rollback(savepoint);
                    rejected.add(authoritativeRejection(connection, principal, permissions, tenant, change, error.getMessage()));
                }
            }
            for (String collection : new LinkedHashSet<>(seeded)) {
                if (mayMarkSeeded(principal, permissions, collection)) markSeeded(connection, principal.scopeTenant(), collection);
            }
            return new BatchResult(maxSequence(connection, principal), applied, rejected, conflicts, versions);
        });
    }

    private void recordVersion(Connection connection, String tenant, Change change, List<SavedVersion> versions) throws SQLException {
        if (ORDER_RECORD.equals(change.recordId())) return;
        StoredState state = storedState(connection, tenant, change.collection(), change.recordId());
        if (state != null) versions.add(new SavedVersion(change.collection(), change.recordId(), state.version()));
    }

    private Rejection authoritativeRejection(Connection connection, Principal principal, Permissions permissions,
                                              String tenant, Change change, String message) throws SQLException {
        StoredState state = storedState(connection, tenant, change.collection(), change.recordId());
        if (state == null || state.deleted()) {
            return new Rejection(change.collection(), change.recordId(), message, NullNode.getInstance(), true,
                    state == null ? 0L : state.version());
        }
        JsonNode shown = principal.superAdmin()
                ? state.data()
                : visible(connection, principal, permissions, false, allowedBranches(connection, principal),
                        change.collection(), change.recordId(), state.data());
        if (shown == null) {
            return new Rejection(change.collection(), change.recordId(), message, NullNode.getInstance(), true, state.version());
        }
        return new Rejection(change.collection(), change.recordId(), message, shown, false, state.version());
    }

    private StoredState storedState(Connection connection, String tenant, String collection, String recordId) throws SQLException {
        try (PreparedStatement statement = Sql.prepare(connection,
                "SELECT data, deleted, version FROM erp_records WHERE tenant_id = ? AND collection = ? AND record_id = ?", tenant, collection, recordId);
             ResultSet rows = statement.executeQuery()) {
            if (!rows.next()) return null;
            return new StoredState(Sql.readJson(mapper, rows.getString(1)), rows.getBoolean(2), rows.getLong(3));
        }
    }

    /** Stored data of a record that is not deleted, or null (used by the stock ledger check). */
    JsonNode currentData(Connection connection, String tenant, String collection, String recordId) throws SQLException {
        return storedData(connection, tenant, collection, recordId);
    }

    /**
     * Applies the access policy to one change. Returns the data to store (hidden
     * fields restored) or {@link Decision#ignored()} for deletions of audit records.
     */
    private Decision authorize(Connection connection, Principal principal, Permissions permissions, String tenant, Change change,
                               Set<String> alreadySeeded) throws SQLException {
        String collection = change.collection();
        String recordId = change.recordId();
        if (principal.superAdmin()) return new Decision(false, change.data());

        // Feature services may add richer workflow context even when the actor cannot view the audit screen.
        // Accept only new append-only events and overwrite all identity/time fields from the authenticated session.
        if (AUDIT_COLLECTION.equals(collection)) {
            if (change.isDelete() || isReserved(recordId)) return Decision.ignored();
            JsonNode storedAudit = storedData(connection, tenant, collection, recordId);
            if (storedAudit != null && !storedAudit.isNull()) {
                if (storedAudit.equals(change.data())) return Decision.ignored();
                throw ApiException.forbidden("Audit records cannot be changed.");
            }
            if (change.data() == null || !change.data().isObject()) throw ApiException.badRequest("An audit event must be an object.");
            ObjectNode safe = ((ObjectNode) change.data()).deepCopy();
            safe.put("id", recordId);
            safe.put("tenantId", tenant);
            safe.put("actorId", principal.userId());
            String actorName = Sql.queryString(connection,
                    "SELECT COALESCE(NULLIF(profile->>'name', ''), NULLIF(email, ''), id) FROM app_users WHERE id = ? AND tenant_id = ?",
                    principal.userId(), principal.tenantId());
            safe.put("actorName", actorName == null ? principal.userId() : actorName);
            safe.put("createdAt", Instant.now().toString());
            if (!safe.hasNonNull("action") || safe.path("action").asText().isBlank()) safe.put("action", "Activity recorded");
            if (!safe.hasNonNull("reference") || safe.path("reference").asText().isBlank()) safe.put("reference", recordId);
            if (!safe.hasNonNull("entityType") || safe.path("entityType").asText().isBlank()) safe.put("entityType", "Record");
            if (!safe.hasNonNull("entityId") || safe.path("entityId").asText().isBlank()) safe.put("entityId", recordId);
            if (!safe.hasNonNull("module") || safe.path("module").asText().isBlank()) safe.put("module", "settings");
            if (!safe.hasNonNull("sensitivity") || safe.path("sensitivity").asText().isBlank()) safe.put("sensitivity", "normal");
            if (safe.hasNonNull("branchId") && !allowedBranches(connection, principal).contains(safe.path("branchId").asText())) safe.remove("branchId");
            return new Decision(false, safe);
        }

        if (!policy.canRead(permissions, collection)) {
            throw ApiException.forbidden("You do not have access to " + collection + ".");
        }
        // A collection that was never saved is filled once with the app's built-in starter data, whoever signs in first.
        boolean seeding = !change.isDelete() && !alreadySeeded.contains(collection) && !policy.isServerSeeded(collection);
        JsonNode stored = isReserved(recordId) && !ALL_RECORD.equals(recordId) ? null : storedData(connection, tenant, collection, recordId);
        // A save that changes nothing needs no permission; it is skipped quietly.
        if (!change.isDelete() && !ORDER_RECORD.equals(recordId) && stored != null && stored.equals(change.data())) return Decision.ignored();
        if (!seeding && !policy.canWrite(permissions, collection)
                && !(policy.isDefaultCreatable(collection) && isDefaultCreation(connection, tenant, collection, change, stored))) {
            throw ApiException.forbidden("You do not have permission to change " + collection + ".");
        }

        if (policy.isAppendOnly(collection)) {
            if (change.isDelete()) return Decision.ignored();
            if (ALL_RECORD.equals(recordId)) {
                requireAppendOnlyList(collection, stored, change.data());
            } else if (!isReserved(recordId) && stored != null && !stored.isNull() && !stored.equals(change.data())) {
                throw ApiException.forbidden("Audit records cannot be changed.");
            }
        }
        if (change.isDelete()) return new Decision(false, null);
        List<String> hidden = policy.redactedFields(permissions, collection);
        JsonNode data = hidden.isEmpty() || ORDER_RECORD.equals(recordId) ? change.data() : AccessPolicy.restoreRedacted(change.data(), stored, hidden);
        return new Decision(false, data);
    }

    /**
     * True when the change only adds default records for a tenant/branch that has none yet, the way the
     * settings screens create defaults on first read, and leaves every existing record unchanged.
     */
    private boolean isDefaultCreation(Connection connection, String tenant, String collection, Change change, JsonNode stored) throws SQLException {
        String recordId = change.recordId();
        if (change.isDelete()) {
            // Adding a first record without an id turns an empty list ({__order__: []}) into an __all__ list.
            if (!ORDER_RECORD.equals(recordId)) return false;
            JsonNode order = storedData(connection, tenant, collection, ORDER_RECORD);
            return order == null || order.isArray() && order.isEmpty();
        }
        JsonNode data = change.data();
        if (ALL_RECORD.equals(recordId)) {
            if (data == null || !data.isArray()) return false;
            List<JsonNode> remaining = new ArrayList<>();
            data.forEach(remaining::add);
            Set<String> existingScopes = new HashSet<>();
            if (stored != null && stored.isArray()) {
                for (JsonNode item : stored) {
                    if (!remaining.remove(item)) return false; // an existing record was changed or removed
                    existingScopes.add(scopeKey(item));
                }
            }
            if (remaining.isEmpty()) return false;
            for (JsonNode added : remaining) {
                if (!added.isObject() || !tenant.equals(Sql.text(added, "tenantId")) || !existingScopes.add(scopeKey(added))) return false;
            }
            return true;
        }
        if (ORDER_RECORD.equals(recordId)) {
            if (data == null || !data.isArray()) return false;
            JsonNode order = storedData(connection, tenant, collection, ORDER_RECORD);
            Set<String> after = new HashSet<>();
            data.forEach(item -> after.add(item.asText()));
            if (order != null && order.isArray()) for (JsonNode id : order) if (!after.contains(id.asText())) return false;
            return true;
        }
        if (isReserved(recordId) || stored != null || data == null || !data.isObject()) return false;
        if (!tenant.equals(Sql.text(data, "tenantId")) || !recordId.equals(Sql.text(data, "id"))) return false;
        String scope = scopeKey(data);
        for (JsonNode existing : collectionRecords(connection, tenant, collection).values()) {
            if (scope.equals(scopeKey(existing))) return false;
        }
        return true;
    }

    private static String scopeKey(JsonNode record) {
        String branch = Sql.text(record, "branchId");
        return Sql.text(record, "tenantId") + "|" + (branch == null ? "" : branch);
    }

    private static void requireAppendOnlyList(String collection, JsonNode stored, JsonNode incoming) {
        if (stored == null || !stored.isArray()) return;
        Set<JsonNode> kept = new HashSet<>();
        if (incoming != null && incoming.isArray()) incoming.forEach(kept::add);
        for (JsonNode item : stored) {
            if (!kept.contains(item)) throw ApiException.forbidden("Audit records in " + collection + " cannot be changed or removed.");
        }
    }

    private boolean mayMarkSeeded(Principal principal, Permissions permissions, String collection) {
        if (principal.superAdmin()) return true;
        if (!policy.canRead(permissions, collection)) return false;
        return !policy.isServerSeeded(collection) || policy.canWrite(permissions, collection);
    }

    // ------------------------------------------------------------ public shop

    public StateView publicState(String tenantId) {
        return db.snapshot(connection -> {
            requireActiveShop(connection, tenantId);
            List<String> readable = new ArrayList<>(new TreeSet<>(settings.publicReadableCollections()));
            List<StoredRecord> records = new ArrayList<>();
            String sql = "SELECT collection, record_id, data FROM erp_records WHERE tenant_id = ? AND NOT deleted AND collection = ANY (?) ORDER BY collection, change_seq";
            try (PreparedStatement statement = Sql.prepare(connection, sql, tenantId, readable); ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    records.add(new StoredRecord(rows.getString(1), rows.getString(2), Sql.readJson(mapper, rows.getString(3))));
                }
            }
            Set<String> known = new HashSet<>(seededCollections(connection, tenantId));
            records.forEach(record -> known.add(record.collection()));
            // Only collections the tenant has saved are returned, so unsaved ones keep their starter data.
            List<String> collections = readable.stream().filter(known::contains).toList();
            return new StateView(0, collections, records);
        });
    }

    public JsonNode publicOrder(String tenantId, String orderId) {
        return db.snapshot(connection -> {
            requireActiveShop(connection, tenantId);
            String text = Sql.queryString(connection,
                    "SELECT data FROM erp_records WHERE tenant_id = ? AND collection = ? AND record_id = ? AND NOT deleted",
                    tenantId, WEB_ORDERS, orderId);
            if (text == null) throw ApiException.notFound("Order not found.");
            return Sql.readJson(mapper, text);
        });
    }

    public BatchResult publicBatch(String tenantId, BatchRequest request, String remoteAddress) {
        if (request == null || request.changes() == null) throw ApiException.badRequest("The request body is missing.");
        if (request.changes().size() > 20) throw ApiException.badRequest("Too many changes in one request.");
        if (!publicWrites.tryAcquire(String.valueOf(remoteAddress))) {
            throw ApiException.tooManyRequests("Too many requests. Wait a minute and try again.");
        }
        String client = sanitizeClient(request.clientId());
        return db.tx(connection -> {
            requireActiveShop(connection, tenantId);
            Sql.lock(connection, "t:" + tenantId);
            WebShopValidator.Catalog catalog = catalog(connection, tenantId);
            Instant now = Instant.now();
            List<Rejection> rejected = new ArrayList<>();
            int applied = 0;
            for (Change change : request.changes()) {
                String problem = validate(change, MAX_PUBLIC_RECORD_BYTES);
                if (problem == null && !settings.publicWritableCollections().contains(change.collection())) problem = "This collection cannot be changed from the web shop.";
                if (problem == null && change.isDelete()) problem = "Records cannot be deleted from the web shop.";
                JsonNode data = change == null ? null : change.data();
                if (problem == null && (data == null || !data.isObject() || !change.recordId().equals(Sql.text(data, "id")))) {
                    problem = "The record id does not match its content.";
                }
                if (problem == null) {
                    String owner = Sql.text(data, "tenantId");
                    if (owner == null) owner = Sql.text(data.path("scope"), "tenantId");
                    if (owner != null && !owner.equals(tenantId)) problem = "The record belongs to another store.";
                }
                if (problem == null) {
                    try {
                        if (WEB_ORDERS.equals(change.collection())) WebShopValidator.checkOrder(tenantId, data, catalog, now);
                        if (WEB_REVIEWS.equals(change.collection())) WebShopValidator.checkReview(tenantId, data, catalog);
                    } catch (ApiException error) {
                        problem = error.getMessage();
                    }
                }
                if (problem != null) {
                    rejected.add(new Rejection(change == null ? "" : String.valueOf(change.collection()),
                            change == null ? "" : String.valueOf(change.recordId()), problem));
                    continue;
                }
                String sql = "INSERT INTO erp_records (tenant_id, collection, record_id, data, deleted, version, change_seq, updated_by, client_id) "
                        + "VALUES (?, ?, ?, CAST(? AS jsonb), FALSE, 1, nextval('erp_change_seq'), 'web-shop', ?) "
                        + "ON CONFLICT (tenant_id, collection, record_id) DO NOTHING";
                String json = Sql.writeJson(mapper, data);
                if (Sql.update(connection, sql, tenantId, change.collection(), change.recordId(), json, client) == 1) {
                    applied++;
                    history(connection, tenantId, change.collection(), change.recordId(), "insert", json, "web-shop", client);
                }
            }
            return new BatchResult(0, applied, rejected);
        });
    }

    /** Catalogue lookups for the web-shop checks, loaded once per request. */
    private WebShopValidator.Catalog catalog(Connection connection, String tenantId) {
        Map<String, Map<String, JsonNode>> cache = new HashMap<>();
        java.util.function.Function<String, Map<String, JsonNode>> load = collection -> cache.computeIfAbsent(collection, name -> {
            try {
                return collectionRecords(connection, tenantId, name);
            } catch (SQLException error) {
                throw new IllegalStateException(error);
            }
        });
        return new WebShopValidator.Catalog() {
            @Override
            public JsonNode product(String productId) {
                return load.apply("products.records").get(productId);
            }

            @Override
            public List<JsonNode> flashSales() {
                return new ArrayList<>(load.apply("sales.flashSales").values());
            }

            @Override
            public List<JsonNode> orders() {
                return new ArrayList<>(load.apply(WEB_ORDERS).values());
            }

            @Override
            public List<JsonNode> taxes() {
                return new ArrayList<>(load.apply("settings.taxes").values());
            }

            @Override
            public boolean branchIsActive(String branchId) {
                JsonNode branch = load.apply("core.branches").get(branchId);
                return branch != null && tenantId.equals(Sql.text(branch, "tenantId")) && branch.path("isActive").asBoolean(true);
            }

            @Override
            public JsonNode order(String orderId) {
                return load.apply(WEB_ORDERS).get(orderId);
            }
        };
    }

    /** All items of a list collection by id, whether saved one per record or as one __all__ list. */
    private Map<String, JsonNode> collectionRecords(Connection connection, String tenantId, String collection) throws SQLException {
        Map<String, JsonNode> items = new LinkedHashMap<>();
        String sql = "SELECT record_id, data FROM erp_records WHERE tenant_id = ? AND collection = ? AND NOT deleted ORDER BY change_seq";
        try (PreparedStatement statement = Sql.prepare(connection, sql, tenantId, collection); ResultSet rows = statement.executeQuery()) {
            while (rows.next()) {
                String recordId = rows.getString(1);
                JsonNode data = Sql.readJson(mapper, rows.getString(2));
                if (ALL_RECORD.equals(recordId) && data.isArray()) {
                    for (JsonNode item : data) {
                        String id = Sql.text(item, "id");
                        if (id != null) items.putIfAbsent(id, item);
                    }
                } else if (!isReserved(recordId) && data.isObject()) {
                    items.put(recordId, data);
                }
            }
        }
        return items;
    }

    // ---------------------------------------------------------------- helpers

    private static String validate(Change change, long maxBytes) {
        if (change == null) return "Empty change.";
        if (change.collection() == null || !COLLECTION_NAME.matcher(change.collection()).matches()) return "Invalid collection name.";
        String recordId = change.recordId();
        if (recordId == null || recordId.isEmpty() || recordId.length() > MAX_RECORD_ID) return "Invalid record id.";
        if (!change.isDelete()) {
            JsonNode data = change.data() == null ? NullNode.getInstance() : change.data();
            long bytes = data.toString().getBytes(StandardCharsets.UTF_8).length;
            if (bytes > maxBytes) return "The record is larger than the allowed " + maxBytes + " bytes.";
        }
        return null;
    }

    private static boolean isReserved(String recordId) {
        return ALL_RECORD.equals(recordId) || ORDER_RECORD.equals(recordId) || VALUE_RECORD.equals(recordId);
    }

    private static JsonNode dataOf(Change change) {
        return change.data() == null ? NullNode.getInstance() : change.data();
    }

    private JsonNode storedData(Connection connection, String tenant, String collection, String recordId) throws SQLException {
        String text = Sql.queryString(connection,
                "SELECT data FROM erp_records WHERE tenant_id = ? AND collection = ? AND record_id = ? AND NOT deleted",
                tenant, collection, recordId);
        return text == null ? null : Sql.readJson(mapper, text);
    }

    private String resolveTarget(Connection connection, Principal principal, Change change) throws SQLException {
        if (!principal.superAdmin()) return principal.tenantId();
        if (!settings.sharedCollections().contains(change.collection())) return Principal.PLATFORM_TENANT;
        if (!change.isDelete()) {
            String owner = Sql.text(change.data(), "tenantId");
            if (owner != null && !owner.isBlank()
                    && Sql.queryLong(connection, "SELECT COUNT(*) FROM tenants WHERE id = ?", owner) > 0) {
                return owner;
            }
        }
        String existing = Sql.queryString(connection,
                "SELECT tenant_id FROM erp_records WHERE collection = ? AND record_id = ? ORDER BY change_seq DESC LIMIT 1",
                change.collection(), change.recordId());
        return existing != null ? existing : Principal.PLATFORM_TENANT;
    }

    private boolean upsert(Connection connection, String tenant, String collection, String recordId, JsonNode data,
                           String userId, String client) throws SQLException {
        String json = Sql.writeJson(mapper, data);
        String sql = "INSERT INTO erp_records (tenant_id, collection, record_id, data, deleted, version, change_seq, updated_by, client_id) "
                + "VALUES (?, ?, ?, CAST(? AS jsonb), FALSE, 1, nextval('erp_change_seq'), ?, ?) "
                + "ON CONFLICT (tenant_id, collection, record_id) DO UPDATE SET data = EXCLUDED.data, deleted = FALSE, "
                + "version = erp_records.version + 1, change_seq = EXCLUDED.change_seq, updated_at = now(), "
                + "updated_by = EXCLUDED.updated_by, client_id = EXCLUDED.client_id "
                + "WHERE erp_records.deleted OR erp_records.data IS DISTINCT FROM EXCLUDED.data";
        boolean changed = Sql.update(connection, sql, tenant, collection, recordId, json, userId, client) == 1;
        if (changed && !ORDER_RECORD.equals(recordId)) history(connection, tenant, collection, recordId, "upsert", json, userId, client);
        return changed;
    }

    private boolean markDeleted(Connection connection, String tenant, String collection, String recordId,
                                String userId, String client) throws SQLException {
        String deletedData = SUPPORT_COLLECTION.equals(collection) ? "data" : "NULL";
        String sql = "UPDATE erp_records SET deleted = TRUE, data = " + deletedData + ", version = version + 1, change_seq = nextval('erp_change_seq'), "
                + "updated_at = now(), updated_by = ?, client_id = ? WHERE tenant_id = ? AND collection = ? AND record_id = ? AND NOT deleted";
        boolean changed = Sql.update(connection, sql, userId, client, tenant, collection, recordId) == 1;
        if (changed) history(connection, tenant, collection, recordId, "delete", null, userId, client);
        return changed;
    }

    private void history(Connection connection, String tenant, String collection, String recordId, String operation,
                         String json, String userId, String client) throws SQLException {
        if (!settings.historyEnabled()) return;
        Sql.update(connection,
                "INSERT INTO erp_record_history (tenant_id, collection, record_id, operation, data, changed_by, client_id) "
                        + "VALUES (?, ?, ?, ?, CAST(? AS jsonb), ?, ?)",
                tenant, collection, recordId, operation, json, userId, client);
    }

    /**
     * Records every accepted user data change at the server boundary. Detailed workflow audit events supplied by
     * feature services remain useful, but this record guarantees that no persisted create, update or delete is
     * missed when a screen forgets to add one. Audit records themselves and list-order metadata are excluded to
     * avoid recursion and meaningless noise.
     */
    private void recordAuditEvent(Connection connection, Principal principal, String tenant, Change change,
                                  StoredState before) throws SQLException {
        if (AUDIT_COLLECTION.equals(change.collection()) || ORDER_RECORD.equals(change.recordId())) return;

        JsonNode current = change.isDelete() ? null : dataOf(change);
        String action = change.isDelete() ? "Deleted" : before == null || before.deleted() ? "Created" : "Updated";
        String actorName = Sql.queryString(connection,
                "SELECT COALESCE(NULLIF(profile->>'name', ''), NULLIF(email, ''), id) FROM app_users WHERE id = ? AND tenant_id = ?",
                principal.userId(), principal.tenantId());
        if (actorName == null || actorName.isBlank()) actorName = principal.email() == null ? principal.userId() : principal.email();

        String reference = firstText(current, before == null ? null : before.data(),
                "referenceNumber", "reference", "number", "code", "sku", "name", "email", "id");
        if (reference == null || reference.isBlank()) reference = change.recordId();
        reference = truncate(reference, 200);
        String entityType = entityType(change.collection());
        String branchId = firstText(current, before == null ? null : before.data(), "branchId");
        String module = auditModule(change.collection());

        ObjectNode event = mapper.createObjectNode();
        String eventId = "server-audit-" + UUID.randomUUID();
        event.put("id", eventId);
        event.put("tenantId", tenant);
        if (branchId != null && !branchId.isBlank()) event.put("branchId", branchId);
        event.put("actorId", principal.userId());
        event.put("actorName", actorName);
        event.put("module", module);
        event.put("entityType", entityType);
        event.put("entityId", change.recordId());
        event.put("reference", reference);
        event.put("action", action);
        event.put("description", truncate(actorName + " " + action.toLowerCase() + " " + entityType + " " + reference + ".", 500));
        event.put("createdAt", Instant.now().toString());
        event.put("sensitivity", auditSensitivity(change.collection()));

        // A distinct client id lets the originating browser receive the server-created event on its next sync poll.
        upsert(connection, tenant, AUDIT_COLLECTION, eventId, event, "system:audit", "server:audit");
        markSeeded(connection, tenant, AUDIT_COLLECTION);
    }

    private static String firstText(JsonNode primary, JsonNode fallback, String... fields) {
        for (String field : fields) {
            String value = Sql.text(primary, field);
            if (value == null || value.isBlank()) value = Sql.text(fallback, field);
            if (value != null && !value.isBlank()) return value;
        }
        return null;
    }

    private static String auditModule(String collection) {
        String prefix = collection.contains(".") ? collection.substring(0, collection.indexOf('.')) : collection;
        return switch (prefix) {
            case "finance" -> "accounting";
            case "core" -> collection.equals(USERS_COLLECTION) || collection.equals("core.roles") ? "security" : "settings";
            case "storefront" -> "sales";
            default -> prefix;
        };
    }

    private static String auditSensitivity(String collection) {
        if (collection.equals(USERS_COLLECTION) || collection.equals("core.roles") || collection.startsWith("security.")) return "security";
        if (collection.startsWith("accounting.") || collection.startsWith("finance.") || collection.startsWith("hr.")) return "sensitive";
        return "normal";
    }

    private static String entityType(String collection) {
        String[] parts = collection.split("\\.");
        int index = parts.length - 1;
        if (index > 0 && (parts[index].equals("records") || parts[index].equals("items"))) index--;
        String value = parts[index].replace('-', ' ').replace('_', ' ');
        return value.isBlank() ? "Record" : Character.toUpperCase(value.charAt(0)) + value.substring(1);
    }

    private static String truncate(String value, int max) {
        return value.length() <= max ? value : value.substring(0, max);
    }

    private void markSeeded(Connection connection, String tenant, String collection) throws SQLException {
        Sql.update(connection, "INSERT INTO erp_collections (tenant_id, collection) VALUES (?, ?) ON CONFLICT DO NOTHING", tenant, collection);
    }

    private List<String> seededCollections(Connection connection, String tenant) throws SQLException {
        List<String> collections = new ArrayList<>();
        try (PreparedStatement statement = Sql.prepare(connection, "SELECT collection FROM erp_collections WHERE tenant_id = ?", tenant);
             ResultSet rows = statement.executeQuery()) {
            while (rows.next()) collections.add(rows.getString(1));
        }
        return collections;
    }

    private long maxSequence(Connection connection, Principal principal) throws SQLException {
        return principal.superAdmin()
                ? Sql.queryLong(connection, "SELECT COALESCE(MAX(change_seq), 0) FROM erp_records WHERE tenant_id = ? OR collection = ANY (?)",
                        principal.scopeTenant(), settings.sharedCollections())
                : Sql.queryLong(connection, "SELECT COALESCE(MAX(change_seq), 0) FROM erp_records WHERE tenant_id = ?", principal.scopeTenant());
    }

    private void requireActiveShop(Connection connection, String tenantId) throws SQLException {
        if (tenantId == null || Principal.PLATFORM_TENANT.equals(tenantId)
                || Sql.queryLong(connection, "SELECT COUNT(*) FROM tenants WHERE id = ? AND status = 'active'", tenantId) == 0) {
            throw ApiException.notFound("This store is unavailable.");
        }
    }

    private static String sanitizeClient(String clientId) {
        if (clientId == null || clientId.isBlank()) return null;
        String trimmed = clientId.trim();
        return trimmed.length() > 100 ? trimmed.substring(0, 100) : trimmed;
    }

    // ------------------------------------------------------------------ hooks

    private void runHooks(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        boolean tenantScope = !Principal.PLATFORM_TENANT.equals(tenant);
        if (tenantScope && RecordGuards.ROLES.equals(change.collection()) && !principal.superAdmin()) {
            guardRoles(connection, principal, permissions, tenant, change);
        }
        if (tenantScope && RecordGuards.JOURNALS.equals(change.collection()) && !principal.superAdmin()) {
            guardJournal(connection, permissions, tenant, change);
        }
        if (tenantScope && ("settings.financialYear".equals(change.collection()) || "settings.periods".equals(change.collection()))) {
            guardFinancialCalendar(connection, principal, permissions, tenant, change);
        }
        if (tenantScope && !principal.superAdmin()) guardPeriodRestrictedWrite(connection, tenant, change);
        if (tenantScope && RecordGuards.CUSTOMERS.equals(change.collection())) {
            guardCustomer(connection, tenant, change);
        }
        if (tenantScope && RecordGuards.QUOTATIONS.equals(change.collection())) {
            guardQuotation(connection, tenant, change);
        }
        if (tenantScope && RecordGuards.SALES_ORDERS.equals(change.collection()) && !principal.superAdmin()) {
            guardSalesOrder(connection, principal, permissions, tenant, change);
        }
        if (tenantScope && RecordGuards.CREDIT_NOTES.equals(change.collection()) && !principal.superAdmin()) {
            guardCreditNote(connection, permissions, tenant, change);
        }
        if (tenantScope && RecordGuards.FLASH_SALES.equals(change.collection()) && !principal.superAdmin()) {
            guardFlashSale(connection, principal, permissions, tenant, change);
        }
        if (tenantScope && RecordGuards.PURCHASE_REQUESTS.equals(change.collection()) && !principal.superAdmin()) {
            guardPurchaseRequest(connection, principal, permissions, tenant, change);
        }
        if (tenantScope && RecordGuards.TRANSFERS.equals(change.collection())) {
            guardStockTransfer(connection, principal, permissions, tenant, change);
        }
        if (tenantScope && change.collection().startsWith("notifications.")) {
            guardNotificationChange(connection, principal, permissions, tenant, change);
        }
        if (SUPPORT_COLLECTION.equals(change.collection())) {
            guardSupportTicket(connection, principal, tenant, change);
        }
        if (tenantScope && "settings.notificationPreferences".equals(change.collection())) {
            guardOwnedNotificationRow(principal, tenant, change, "notification preference");
        }
        if (USERS_COLLECTION.equals(change.collection()) && tenantScope) {
            syncUsers(connection, principal, permissions, tenant, change);
        }
        if (PLATFORM_FOUNDATION.equals(change.collection()) && principal.superAdmin()
                && VALUE_RECORD.equals(change.recordId()) && !change.isDelete()) {
            syncTenantConfigurations(connection, change.data());
        }
    }

    private void guardSupportTicket(Connection connection, Principal principal, String tenant, Change change) throws SQLException {
        if (ORDER_RECORD.equals(change.recordId())) return;
        if (isReserved(change.recordId())) throw ApiException.badRequest("Support tickets must be saved one record at a time.");
        JsonNode stored = storedData(connection, tenant, SUPPORT_COLLECTION, change.recordId());
        if (change.isDelete()) {
            if (stored == null || !"closed".equals(Sql.text(stored, "status"))) {
                throw ApiException.forbidden("Only closed support tickets can be deleted.");
            }
            if (principal.superAdmin()) {
                if (Sql.text(stored, "sentToSuperAdminAt") == null) throw ApiException.forbidden("This ticket was not sent to super admin.");
            } else if (!isTenantAdministrator(principal)) {
                throw ApiException.forbidden("Only the company tenant administrator can delete closed support tickets.");
            }
            return;
        }
        if (change.data() == null || !change.data().isObject()) throw ApiException.badRequest("A support ticket must be an object.");
        JsonNode row = change.data();
        if (!tenant.equals(Sql.text(row, "tenantId"))) throw ApiException.forbidden("The support ticket company cannot be changed.");

        if (principal.superAdmin()) {
            if (stored == null || Sql.text(stored, "sentToSuperAdminAt") == null) {
                throw ApiException.forbidden("The company tenant administrator must send this ticket to super admin first.");
            }
            requireSupportIdentityUnchanged(stored, row);
            requireSupportEscalationUnchanged(stored, row);
            requireSupportStatusTransition(stored, row);
            requireConversationAppend(stored, row, "quick_erp_support");
            return;
        }

        String companyName = Sql.queryString(connection, "SELECT name FROM tenants WHERE id = ?", tenant);
        if (companyName == null || !companyName.equals(Sql.text(row, "companyName"))) {
            throw ApiException.forbidden("The support ticket company name must match the authenticated company.");
        }
        String creatorId = row.path("createdBy").path("id").asText();
        if (stored == null) {
            if (!principal.userId().equals(creatorId)) throw ApiException.forbidden("You can create support tickets only for yourself.");
            if (!"new".equals(Sql.text(row, "status")) || row.hasNonNull("sentToSuperAdminAt") || row.hasNonNull("sentToSuperAdminBy")) {
                throw ApiException.forbidden("New support tickets must start in New status and remain inside the company.");
            }
            if (row.path("conversation").size() != 0) throw ApiException.forbidden("A support conversation starts only after the ticket is sent to super admin.");
            return;
        }

        requireSupportIdentityUnchanged(stored, row);
        if (isTenantAdministrator(principal)) {
            requireSupportStatusTransition(stored, row);
            String previousSentAt = Sql.text(stored, "sentToSuperAdminAt");
            String nextSentAt = Sql.text(row, "sentToSuperAdminAt");
            if (previousSentAt == null && nextSentAt != null) {
                if ("closed".equals(Sql.text(stored, "status"))) throw ApiException.forbidden("Closed tickets cannot be sent to super admin.");
                if (!principal.userId().equals(row.path("sentToSuperAdminBy").path("id").asText())) {
                    throw ApiException.forbidden("Escalation must identify the authenticated tenant administrator.");
                }
            } else {
                requireSupportEscalationUnchanged(stored, row);
            }
            requireConversationAppend(stored, row, "tenant_admin");
            if (nextSentAt == null && row.path("conversation").size() > stored.path("conversation").size()) {
                throw ApiException.forbidden("Send the ticket to super admin before starting a conversation.");
            }
            return;
        }

        if (!principal.userId().equals(stored.path("createdBy").path("id").asText())) {
            throw ApiException.forbidden("You can change only your own support tickets.");
        }
        requireSupportEscalationUnchanged(stored, row);
        if (!equalExcept(stored, row, "attachmentIds", "updatedAt")) {
            throw ApiException.forbidden("Only the company tenant administrator can update, escalate or converse on support tickets.");
        }
        requireArrayPrefix(stored.path("attachmentIds"), row.path("attachmentIds"), "Existing support attachments cannot be removed or changed.");
    }

    private static void requireSupportIdentityUnchanged(JsonNode stored, JsonNode row) {
        for (String field : List.of("id", "ticketNumber", "tenantId", "companyName", "createdBy", "createdAt", "priority")) {
            if (!Objects.equals(stored.get(field), row.get(field))) throw ApiException.forbidden("Support ticket identity fields cannot be changed.");
        }
    }

    private static void requireSupportEscalationUnchanged(JsonNode stored, JsonNode row) {
        for (String field : List.of("sentToSuperAdminBy", "sentToSuperAdminAt")) {
            if (!Objects.equals(stored.get(field), row.get(field))) throw ApiException.forbidden("Support ticket escalation can be changed only once by the company tenant administrator.");
        }
    }

    private static void requireSupportStatusTransition(JsonNode stored, JsonNode row) {
        String previous = Sql.text(stored, "status");
        String next = Sql.text(row, "status");
        if (Objects.equals(previous, next)) return;
        boolean allowed = "new".equals(previous) && "in_progress".equals(next)
                || "in_progress".equals(previous) && "resolved".equals(next)
                || "resolved".equals(previous) && "closed".equals(next);
        if (!allowed) throw ApiException.forbidden("Support ticket status must follow New, In Progress, Resolved, then Closed.");
    }

    private static void requireConversationAppend(JsonNode stored, JsonNode row, String authorType) {
        JsonNode previous = stored.path("conversation");
        JsonNode current = row.path("conversation");
        requireArrayPrefix(previous, current, "Existing support conversation messages cannot be changed.");
        for (int index = previous.size(); index < current.size(); index++) {
            if (!authorType.equals(Sql.text(current.get(index), "authorType"))) {
                throw ApiException.forbidden("The support conversation author type is invalid for this account.");
            }
        }
    }

    private static void requireArrayPrefix(JsonNode previous, JsonNode current, String message) {
        if (!previous.isArray() || !current.isArray() || current.size() < previous.size()) throw ApiException.forbidden(message);
        for (int index = 0; index < previous.size(); index++) if (!previous.get(index).equals(current.get(index))) throw ApiException.forbidden(message);
    }

    private static boolean equalExcept(JsonNode left, JsonNode right, String... fields) {
        if (!left.isObject() || !right.isObject()) return left.equals(right);
        ObjectNode leftCopy = ((ObjectNode) left).deepCopy();
        ObjectNode rightCopy = ((ObjectNode) right).deepCopy();
        leftCopy.remove(List.of(fields));
        rightCopy.remove(List.of(fields));
        return leftCopy.equals(rightCopy);
    }

    private void guardNotificationChange(Connection connection, Principal principal, Permissions permissions,
                                         String tenant, Change change) throws SQLException {
        String collection = change.collection();
        if (ORDER_RECORD.equals(change.recordId())) return;
        if (isReserved(change.recordId())) {
            throw ApiException.badRequest("Notification data must be saved one record at a time.");
        }
        if ("notifications.state".equals(collection)) {
            guardOwnedNotificationRow(principal, tenant, change, "notification state");
            return;
        }
        if ("notifications.records".equals(collection)) {
            boolean manager = permissions.matches("notifications.manage");
            JsonNode stored = storedData(connection, tenant, collection, change.recordId());
            if (change.isDelete()) {
                if (!manager) throw ApiException.forbidden("Only notification managers may delete notifications.");
                return;
            }
            JsonNode row = change.data();
            requireNotificationIdentity(principal, tenant, change, row, "notification");
            if (stored != null && !manager) throw ApiException.forbidden("Published notifications cannot be changed.");
            String audience = Sql.text(row, "audience");
            if (!"user".equals(audience) && !manager) {
                throw ApiException.forbidden("Only notification managers may publish company or branch notifications.");
            }
            String target = Sql.text(row, "userId");
            boolean mayNotifyOthers = manager || permissions.matches("support.reply")
                    || permissions.matches("users.manage") || permissions.matches("settings.login_activity.configure");
            if ("user".equals(audience) && !principal.userId().equals(target) && !mayNotifyOthers) {
                throw ApiException.forbidden("You cannot publish a notification for another user.");
            }
            String required = Sql.text(row, "requiredPermission");
            if (required == null || required.isBlank()) {
                throw ApiException.validation("requiredPermission", "A notification must declare its required permission.");
            }
            if (!permissions.matches(required)) {
                throw ApiException.forbidden("You cannot publish a notification for a permission you do not have.");
            }
            String branch = Sql.text(row, "branchId");
            if (branch != null && !branch.isBlank() && !allowedBranches(connection, principal).contains(branch)) {
                throw ApiException.forbidden("The notification branch is outside your permitted scope.");
            }
            return;
        }
        if ("notifications.notices".equals(collection)) {
            JsonNode stored = storedData(connection, tenant, collection, change.recordId());
            boolean administrator = permissions.isAll();
            if (change.isDelete()) {
                if (!administrator || stored == null || !principal.userId().equals(Sql.text(stored, "createdBy"))) {
                    throw ApiException.forbidden("Only the tenant administrator may delete notices they created.");
                }
                return;
            }
            JsonNode row = change.data();
            requireNotificationIdentity(principal, tenant, change, row, "notice");
            if (stored == null) {
                if (!administrator || !principal.userId().equals(Sql.text(row, "createdBy"))) {
                    throw ApiException.forbidden("Only the tenant administrator may create notices.");
                }
                if (row.path("acknowledgedBy").size() > 0) {
                    throw ApiException.forbidden("A new notice cannot contain acknowledgement records.");
                }
                for (JsonNode recipient : row.path("recipientUserIds")) {
                    if (principal.userId().equals(recipient.asText())) {
                        throw ApiException.forbidden("The notice creator cannot be an acknowledgement recipient.");
                    }
                }
                return;
            }
            if (administrator) {
                if (!principal.userId().equals(Sql.text(stored, "createdBy")) || !principal.userId().equals(Sql.text(row, "createdBy"))) {
                    throw ApiException.forbidden("Tenant administrators may only edit notices they created.");
                }
                if (!stored.path("acknowledgedBy").equals(row.path("acknowledgedBy"))) {
                    throw ApiException.forbidden("Notice creators cannot change acknowledgement records.");
                }
                return;
            }
            if (principal.userId().equals(Sql.text(stored, "createdBy"))) {
                throw ApiException.forbidden("Notice creators cannot acknowledge their own notice.");
            }
            if (!noticeVisible(principal, permissions, allowedBranches(connection, principal), stored)) {
                throw ApiException.forbidden("This notice is not available to you.");
            }
            if (!stored.path("acknowledgementRequired").asBoolean(false)) {
                throw ApiException.forbidden("This notice does not require acknowledgement.");
            }
            ObjectNode before = ((ObjectNode) stored).deepCopy();
            ObjectNode after = ((ObjectNode) row).deepCopy();
            JsonNode acknowledgements = after.remove("acknowledgedBy");
            before.remove("acknowledgedBy");
            before.remove("updatedAt");
            after.remove("updatedAt");
            if (!before.equals(after) || acknowledgements == null || !acknowledgements.isArray()) {
                throw ApiException.forbidden("You may only acknowledge this notice.");
            }
            Set<String> expected = new LinkedHashSet<>();
            stored.path("acknowledgedBy").forEach(value -> expected.add(value.asText()));
            expected.add(principal.userId());
            Set<String> actual = new LinkedHashSet<>();
            acknowledgements.forEach(value -> actual.add(value.asText()));
            if (!expected.equals(actual)) throw ApiException.forbidden("You may only add your own notice acknowledgement.");
        }
    }

    private static void guardOwnedNotificationRow(Principal principal, String tenant, Change change, String label) {
        if (ORDER_RECORD.equals(change.recordId())) return;
        if (change.isDelete()) throw ApiException.forbidden("A " + label + " cannot be deleted through tenant state sync.");
        JsonNode row = change.data();
        requireNotificationIdentity(principal, tenant, change, row, label);
        if (!principal.userId().equals(Sql.text(row, "userId"))) {
            throw ApiException.forbidden("You may only change your own " + label + ".");
        }
    }

    private static void requireNotificationIdentity(Principal principal, String tenant, Change change, JsonNode row, String label) {
        if (row == null || !row.isObject()) throw ApiException.badRequest("The " + label + " must be an object.");
        if (!tenant.equals(Sql.text(row, "tenantId"))) throw ApiException.forbidden("The " + label + " belongs to another organization.");
        if (!change.recordId().equals(Sql.text(row, "id"))) throw ApiException.badRequest("The " + label + " id does not match its content.");
    }

    private void guardJournal(Connection connection, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId)) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Journals must be saved one by one.");
        JsonNode stored = storedData(connection, tenant, change.collection(), recordId);
        if (!change.isDelete() && !recordId.equals(Sql.text(change.data(), "id"))) {
            throw ApiException.badRequest("The journal id does not match its content.");
        }
        RecordGuards.checkJournal(permissions, stored, change.isDelete() ? null : change.data());
        if (!change.isDelete() && "posted".equals(Sql.text(change.data(), "status"))
                && (stored == null || !"posted".equals(Sql.text(stored, "status")))) {
            requireOpenPeriod(connection, tenant, Sql.text(change.data(), "date"));
        }
    }

    private void guardFinancialCalendar(Connection connection, Principal principal, Permissions permissions,
                                        String tenant, Change change) throws SQLException {
        if (!access.enabledModules(connection, tenant).contains("finance")) throw ApiException.forbidden("Finance is not enabled for this company.");
        String collection = change.collection();
        String id = change.recordId();
        if ("settings.financialYear".equals(collection)) {
            if (ORDER_RECORD.equals(id) && change.isDelete()) return; // Empty-list encoding replaced by the singleton record.
            boolean existingYear = storedData(connection, tenant, collection, ALL_RECORD) != null;
            requireFinancialPermission(permissions, existingYear ? "edit" : "create");
            if (!ALL_RECORD.equals(id) || change.isDelete() || change.data() == null || !change.data().isArray()
                    || change.data().size() != 1) throw ApiException.badRequest("Save one company financial-year configuration.");
            JsonNode year = change.data().get(0);
            if (!tenant.equals(Sql.text(year, "tenantId"))) throw ApiException.forbidden("The financial year belongs to another company.");
            int sm = year.path("startMonth").asInt(0), sd = year.path("startDay").asInt(0);
            int em = year.path("endMonth").asInt(0), ed = year.path("endDay").asInt(0);
            if (sm < 1 || sm > 12 || em < 1 || em > 12 || sd < 1 || sd > Month.of(sm).maxLength()
                    || ed < 1 || ed > Month.of(em).maxLength()
                    || sm == em && sd == ed) throw ApiException.validation("financialYear", "Enter distinct valid financial-year start and end dates.");
            return;
        }
        if (ORDER_RECORD.equals(id)) {
            if (!permissions.matches("settings.financial_year.create")
                    && !permissions.matches("settings.financial_year.edit")
                    && !permissions.matches("settings.financial_year.configure"))
                throw ApiException.forbidden("Financial-year period permission is required.");
            return;
        }
        if (isReserved(id)) throw ApiException.badRequest("Accounting periods must be saved individually.");
        JsonNode stored = storedData(connection, tenant, collection, id);
        if (change.isDelete()) {
            requireFinancialPermission(permissions, "delete");
            if (stored != null && "open".equals(Sql.text(stored, "status"))) throw ApiException.forbidden("Close an open period before deleting it.");
            for (JsonNode snapshot : collectionRecords(connection, tenant, "settings.periodCloseSnapshots").values()) {
                if (id.equals(Sql.text(snapshot, "periodId"))) throw ApiException.forbidden("A period with close history cannot be deleted.");
            }
            if (stored != null && periodContainsTransactions(connection, tenant,
                    Sql.text(stored, "startDate"), Sql.text(stored, "endDate")))
                throw ApiException.forbidden("A period with transactions cannot be deleted.");
            return;
        }
        requireFinancialPermission(permissions, stored == null ? "create" : "edit");
        JsonNode period = change.data();
        if (period == null || !period.isObject() || !id.equals(Sql.text(period, "id"))
                || !tenant.equals(Sql.text(period, "tenantId"))) throw ApiException.forbidden("The accounting period must belong to this company.");
        LocalDate start = periodDate(Sql.text(period, "startDate"));
        LocalDate end = periodDate(Sql.text(period, "endDate"));
        if (end.isBefore(start)) throw ApiException.validation("endDate", "Period end must follow its start.");
        if (stored == null) {
            if (storedData(connection, tenant, "settings.financialYear", ALL_RECORD) == null)
                throw ApiException.validation("financialYear", "Configure the company financial year before adding periods.");
            if (!"draft".equals(Sql.text(period, "status"))) throw ApiException.validation("status", "New periods must start as drafts.");
        } else {
            if (!Objects.equals(Sql.text(stored, "startDate"), Sql.text(period, "startDate"))
                    || !Objects.equals(Sql.text(stored, "endDate"), Sql.text(period, "endDate")))
                throw ApiException.forbidden("Historical period dates cannot be changed.");
            String before = Sql.text(stored, "status"), after = Sql.text(period, "status");
            if (!Objects.equals(before, after) && !("draft".equals(before) && "open".equals(after)
                    || "open".equals(before) && ("closed".equals(after) || "locked".equals(after))
                    || "closed".equals(before) && ("open".equals(after) || "locked".equals(after))
                    || "locked".equals(before) && "open".equals(after)))
                throw ApiException.validation("status", "The accounting period status transition is invalid.");
        }
        for (var entry : collectionRecords(connection, tenant, collection).entrySet()) {
            if (entry.getKey().equals(id) || isReserved(entry.getKey())) continue;
            JsonNode other = entry.getValue();
            LocalDate otherStart = periodDate(Sql.text(other, "startDate"));
            LocalDate otherEnd = periodDate(Sql.text(other, "endDate"));
            if (!start.isAfter(otherEnd) && !end.isBefore(otherStart))
                throw ApiException.validation("startDate", "Accounting periods cannot overlap.");
        }
    }

    private static void requireFinancialPermission(Permissions permissions, String action) {
        if (!permissions.matches("settings.financial_year." + action)
                && !permissions.matches("settings.financial_year.configure"))
            throw ApiException.forbidden("Financial-year " + action + " permission is required.");
    }

    private boolean periodContainsTransactions(Connection connection, String tenant, String start, String end) throws SQLException {
        String[][] sources = { {"accounting.journals", "date"}, {"accounting.settlements", "date"},
                {"accounting.expenses", "date"}, {"accounting.openingBalances", "date"}, {"accounting.withholding", "date"},
                {"sales.invoices", "invoiceDate"}, {"purchases.invoices", "invoiceDate"},
                {"purchases.receipts", "receivedDate"}, {"inventory.movements", "movementDate"},
                {"pos.sales", "at"}, {"pos.refunds", "at"}, {"hr.payrolls", "period"} };
        for (String[] source : sources) for (JsonNode record : collectionRecords(connection, tenant, source[0]).values()) {
            Iterable<JsonNode> rows = record.isArray() ? record : List.of(record);
            for (JsonNode row : rows) {
                String value = Sql.text(row, source[1]);
                if (value == null) continue;
                String date = value.length() >= 10 ? value.substring(0, 10) : value.length() == 7 ? value + "-01" : value;
                if (date.compareTo(start) >= 0 && date.compareTo(end) <= 0) return true;
            }
        }
        return false;
    }

    private static LocalDate periodDate(String value) {
        try { return LocalDate.parse(value); }
        catch (RuntimeException error) { throw ApiException.validation("date", "Enter a valid accounting-period date."); }
    }

    private void requireOpenPeriod(Connection connection, String tenant, String date) throws SQLException {
        LocalDate day = periodDate(date);
        for (var entry : collectionRecords(connection, tenant, "settings.periods").entrySet()) {
            if (isReserved(entry.getKey())) continue;
            JsonNode period = entry.getValue();
            if (!day.isBefore(periodDate(Sql.text(period, "startDate")))
                    && !day.isAfter(periodDate(Sql.text(period, "endDate")))) {
                if ("open".equals(Sql.text(period, "status"))) return;
                throw ApiException.forbidden("The accounting period is not open for posting.");
            }
        }
        throw ApiException.forbidden("Configure and open an accounting period before posting.");
    }

    private void guardPeriodRestrictedWrite(Connection connection, String tenant, Change change) throws SQLException {
        String field = switch (change.collection()) {
            case "accounting.settlements", "accounting.expenses", "accounting.openingBalances", "accounting.withholding" -> "date";
            case "sales.invoices", "purchases.invoices" -> "invoiceDate";
            case "purchases.receipts" -> "receivedDate";
            case "inventory.movements" -> "movementDate";
            case "pos.sales", "pos.refunds" -> "at";
            case "hr.payrolls" -> "period";
            default -> null;
        };
        if (field == null || ORDER_RECORD.equals(change.recordId()) || change.isDelete()) return;
        if (isReserved(change.recordId())) throw ApiException.badRequest("Transaction records must be saved individually.");
        if (storedData(connection, tenant, change.collection(), change.recordId()) != null) return;
        JsonNode row = change.data();
        if (!transactionBelongsToTenant(change.collection(), row, tenant))
            throw ApiException.forbidden("The transaction must belong to this company.");
        String raw = Sql.text(row, field);
        if (raw == null) throw ApiException.validation(field, "A transaction date is required.");
        String date;
        try {
            date = "period".equals(field) && raw.matches("\\d{4}-\\d{2}")
                    ? YearMonth.parse(raw).atEndOfMonth().toString()
                    : raw.length() >= 10 ? raw.substring(0, 10) : raw;
        } catch (RuntimeException error) { throw ApiException.validation(field, "Enter a valid transaction period."); }
        requireOpenPeriod(connection, tenant, date);
    }

    static boolean transactionBelongsToTenant(String collection, JsonNode row, String tenant) {
        if (row == null || !row.isObject()) return false;
        String owner = Sql.text(row, "tenantId");
        if (owner != null && !tenant.equals(owner)) return false;
        if ("pos.sales".equals(collection) || "pos.refunds".equals(collection)) {
            return tenant.equals(Sql.text(row.path("scope"), "tenantId"));
        }
        return tenant.equals(owner);
    }

    private void guardSalesOrder(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId)) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Sales orders must be saved one by one.");
        JsonNode stored = storedData(connection, tenant, change.collection(), recordId);
        if (!change.isDelete() && !recordId.equals(Sql.text(change.data(), "id"))) {
            throw ApiException.badRequest("The sales order id does not match its content.");
        }
        RecordGuards.checkSalesOrder(permissions, principal, stored, change.isDelete() ? null : change.data());
    }

    private void guardCreditNote(Connection connection, Permissions permissions, String tenant, Change change) throws SQLException {
        JsonNode stored = storedData(connection, tenant, RecordGuards.CREDIT_NOTES, change.recordId());
        RecordGuards.checkCreditNote(permissions, stored, change.isDelete() ? null : change.data());
    }

    private void guardFlashSale(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId)) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Flash sales must be saved one by one.");
        JsonNode incoming = change.isDelete() ? null : change.data();
        if (incoming != null && !recordId.equals(Sql.text(incoming, "id"))) throw ApiException.badRequest("The flash sale id does not match its content.");
        if (incoming != null && !allowedBranches(connection, principal).contains(Sql.text(incoming, "branchId"))) throw ApiException.forbidden("The flash sale branch is not permitted.");
        JsonNode product = incoming == null ? null : storedData(connection, tenant, RecordGuards.PRODUCTS, Sql.text(incoming, "productId"));
        JsonNode stored = storedData(connection, tenant, RecordGuards.FLASH_SALES, recordId);
        RecordGuards.checkFlashSale(permissions, principal, tenant, product, stored, incoming, collectionRecords(connection, tenant, RecordGuards.FLASH_SALES).values());
    }

    private void guardPurchaseRequest(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId)) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Purchase requests must be saved one by one.");
        JsonNode incoming = change.isDelete() ? null : change.data();
        if (incoming != null && !recordId.equals(Sql.text(incoming, "id"))) throw ApiException.badRequest("The purchase request id does not match its content.");
        if (incoming != null && !tenant.equals(Sql.text(incoming, "tenantId"))) throw ApiException.forbidden("The purchase request belongs to another organization.");
        if (incoming != null && !allowedBranches(connection, principal).contains(Sql.text(incoming, "branchId"))) throw ApiException.forbidden("The purchase request branch is not permitted.");
        JsonNode stored = storedData(connection, tenant, RecordGuards.PURCHASE_REQUESTS, recordId);
        RecordGuards.checkPurchaseRequest(permissions, principal, stored, incoming);
    }

    private void guardStockTransfer(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId)) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Stock transfers must be saved one record at a time.");
        JsonNode incoming = change.isDelete() ? null : change.data();
        if (incoming != null && !recordId.equals(Sql.text(incoming, "id"))) {
            throw ApiException.badRequest("The stock transfer id does not match its content.");
        }
        JsonNode stored = storedData(connection, tenant, RecordGuards.TRANSFERS, recordId);
        Set<String> allowedBranches = allowedBranches(connection, principal);
        RecordGuards.checkStockTransfer(
                permissions,
                principal,
                allowedBranches,
                tenant,
                stored,
                incoming,
                id -> {
                    try {
                        return storedData(connection, tenant, RecordGuards.BRANCHES, id);
                    } catch (SQLException e) {
                        throw new RuntimeException(e);
                    }
                },
                id -> {
                    try {
                        return storedData(connection, tenant, RecordGuards.WAREHOUSES, id);
                    } catch (SQLException e) {
                        throw new RuntimeException(e);
                    }
                },
                id -> {
                    try {
                        return storedData(connection, tenant, RecordGuards.LOCATIONS, id);
                    } catch (SQLException e) {
                        throw new RuntimeException(e);
                    }
                }
        );
    }

    /** Customer contact details must identify only one customer inside a tenant. */
    private void guardCustomer(Connection connection, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId) || change.isDelete()) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Customers must be saved one by one.");
        JsonNode customer = change.data();
        if (customer == null || !customer.isObject()) throw ApiException.badRequest("A customer must be an object.");
        if (!recordId.equals(Sql.text(customer, "id"))) {
            throw ApiException.badRequest("The customer id does not match its content.");
        }

        String email = RecordGuards.normalizeCustomerEmail(Sql.text(customer, "email"));
        if (!email.isBlank() && Sql.queryLong(connection,
                "SELECT COUNT(*) FROM erp_records WHERE tenant_id = ? AND collection = ? AND record_id <> ? "
                        + "AND NOT deleted AND lower(btrim(data ->> 'email')) = ?",
                tenant, RecordGuards.CUSTOMERS, recordId, email) > 0) {
            throw ApiException.validation("email", "A customer with this email address already exists.");
        }

        String phone = RecordGuards.normalizeCustomerPhone(Sql.text(customer, "phone"));
        if (!phone.isBlank() && Sql.queryLong(connection,
                "SELECT COUNT(*) FROM erp_records WHERE tenant_id = ? AND collection = ? AND record_id <> ? "
                        + "AND NOT deleted AND regexp_replace(COALESCE(data ->> 'phone', ''), '[^0-9]', '', 'g') = ?",
                tenant, RecordGuards.CUSTOMERS, recordId, phone) > 0) {
            throw ApiException.validation("phone", "A customer with this phone number already exists.");
        }
    }

    /** Quotations cannot exceed the selected customer's configured credit limit. */
    private void guardQuotation(Connection connection, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId) || change.isDelete()) return;
        if (isReserved(recordId)) throw ApiException.badRequest("Quotations must be saved one by one.");
        JsonNode quotation = change.data();
        if (quotation == null || !quotation.isObject()) throw ApiException.badRequest("A quotation must be an object.");
        if (!recordId.equals(Sql.text(quotation, "id"))) {
            throw ApiException.badRequest("The quotation id does not match its content.");
        }
        // Only a change to the customer, lines or total is checked again. Status changes (sent, accepted,
        // rejected, expired, converted) must stay possible even if a product or the customer's limit changed later.
        JsonNode stored = storedData(connection, tenant, RecordGuards.QUOTATIONS, recordId);
        if (stored != null && Objects.equals(stored.get("customerId"), quotation.get("customerId"))
                && Objects.equals(stored.get("items"), quotation.get("items"))
                && Objects.equals(stored.get("totalAmount"), quotation.get("totalAmount"))) {
            return;
        }
        String customerId = Sql.text(quotation, "customerId");
        if (customerId == null || customerId.isBlank()) {
            throw ApiException.validation("customerId", "A customer is required for the quotation.");
        }
        JsonNode customer = storedData(connection, tenant, RecordGuards.CUSTOMERS, customerId);
        if (customer == null) throw ApiException.validation("customerId", "The selected customer is unavailable.");
        JsonNode items = quotation.get("items");
        if (items != null && items.isArray()) {
            for (JsonNode line : items) {
                String productId = Sql.text(line, "productId");
                if (productId == null || productId.isBlank()) {
                    throw ApiException.validation("productId", "A product is required for every quotation line.");
                }
                JsonNode product = storedData(connection, tenant, RecordGuards.PRODUCTS, productId);
                if (product == null) throw ApiException.validation("productId", "The selected product is unavailable.");
                String uomId = Sql.text(product, "uomId");
                JsonNode uom = uomId == null ? null : storedData(connection, tenant, RecordGuards.UOMS, uomId);
                if (uom == null) throw ApiException.validation("quantity", "The product's unit of measure is unavailable.");
                RecordGuards.checkSalesLineQuantity(product, uom, line);
            }
        }
        RecordGuards.checkQuotationCreditLimit(customer, quotation);
    }

    /** Role changes: no permissions beyond the caller's own, no self-promotion, roles in use stay, an administrator remains. */
    private void guardRoles(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        if (ORDER_RECORD.equals(recordId)) return;
        Map<String, JsonNode> before = access.roles(connection, tenant);
        boolean hadAdministrator = hasAdministrator(connection, tenant, before);
        Map<String, JsonNode> after = new LinkedHashMap<>(before);
        Set<String> enabledModules = access.enabledModules(connection, tenant);
        if (ALL_RECORD.equals(recordId)) {
            Map<String, JsonNode> incoming = new LinkedHashMap<>();
            if (change.isDelete() || change.data() == null || !change.data().isArray()) {
                throw ApiException.badRequest("The role list is not valid.");
            }
            for (JsonNode role : change.data()) {
                String id = Sql.text(role, "id");
                if (id == null || incoming.put(id, role) != null) throw ApiException.badRequest("Every role needs a unique id.");
            }
            for (Map.Entry<String, JsonNode> entry : incoming.entrySet()) {
                if (!entry.getValue().equals(before.get(entry.getKey()))) {
                    RecordGuards.checkRole(permissions, principal.roleId(), tenant, entry.getKey(), before.get(entry.getKey()), entry.getValue(), enabledModules);
                }
            }
            for (String removed : before.keySet()) {
                if (!incoming.containsKey(removed)) {
                    RecordGuards.checkRole(permissions, principal.roleId(), tenant, removed, before.get(removed), null, enabledModules);
                    requireRoleUnused(connection, tenant, removed);
                }
            }
            after = incoming;
        } else if (isReserved(recordId)) {
            throw ApiException.badRequest("Roles must be saved as a list of role records.");
        } else if (change.isDelete()) {
            RecordGuards.checkRole(permissions, principal.roleId(), tenant, recordId, before.get(recordId), null, enabledModules);
            requireRoleUnused(connection, tenant, recordId);
            after.remove(recordId);
        } else {
            if (!change.data().equals(before.get(recordId))) {
                RecordGuards.checkRole(permissions, principal.roleId(), tenant, recordId, before.get(recordId), change.data(), enabledModules);
            }
            after.put(recordId, change.data());
        }
        if (hadAdministrator && !hasAdministrator(connection, tenant, after)) throw ApiException.conflict(NO_ADMINISTRATOR);
    }

    private void requireRoleUnused(Connection connection, String tenant, String roleId) throws SQLException {
        if (Sql.queryLong(connection, "SELECT COUNT(*) FROM app_users WHERE tenant_id = ? AND role_id = ? AND status <> 'inactive'", tenant, roleId) > 0) {
            throw ApiException.conflict("The role " + roleId + " is assigned to users. Give them another role first.");
        }
    }

    /** True when an active user of the tenant has a role with every permission ("*"). */
    private boolean hasAdministrator(Connection connection, String tenant, Map<String, JsonNode> roles) throws SQLException {
        Set<String> adminRoles = new HashSet<>();
        roles.forEach((id, role) -> {
            if (RecordGuards.rolePermissions(role).contains(Permissions.ALL) && role.path("isActive").asBoolean(true)) adminRoles.add(id);
        });
        if (adminRoles.isEmpty()) return false;
        return Sql.queryLong(connection, "SELECT COUNT(*) FROM app_users WHERE tenant_id = ? AND status = 'active' AND NOT super_admin AND role_id = ANY (?)",
                tenant, adminRoles) > 0;
    }

    private static final String NO_ADMINISTRATOR = "This change would leave the organization without an administrator.";

    /** Keeps login accounts (app_users) in line with the tenant's user records, enforcing who may change what. */
    private void syncUsers(Connection connection, Principal principal, Permissions permissions, String tenant, Change change) throws SQLException {
        String recordId = change.recordId();
        boolean canManage = principal.superAdmin() || AccessRules.canManageUsers(permissions);
        JsonNode stored = storedData(connection, tenant, USERS_COLLECTION, recordId);

        if (ORDER_RECORD.equals(recordId)) {
            if (!canManage && stored != null && !sameIds(stored, change.data())) {
                throw ApiException.forbidden("You do not have permission to manage users.");
            }
            return;
        }
        if (change.isDelete()) {
            if (ALL_RECORD.equals(recordId)) {
                if (!canManage) throw ApiException.forbidden("You do not have permission to manage users.");
                return;
            }
            if (recordId.equals(principal.userId())) throw ApiException.forbidden("You cannot delete your own account.");
            if (!canManage) throw ApiException.forbidden("You do not have permission to manage users.");
            requireManageable(connection, principal, permissions, tenant, recordId);
            Map<String, JsonNode> roles = access.roles(connection, tenant);
            boolean hadAdministrator = hasAdministrator(connection, tenant, roles);
            deleteLoginAccount(connection, tenant, recordId);
            if (hadAdministrator && !hasAdministrator(connection, tenant, roles)) throw ApiException.conflict(NO_ADMINISTRATOR);
            return;
        }

        List<JsonNode> users = new ArrayList<>();
        JsonNode data = change.data();
        if (ALL_RECORD.equals(recordId)) {
            if (data == null || !data.isArray()) throw ApiException.badRequest("The user list must be a list.");
            data.forEach(users::add);
        } else {
            if (data == null || !data.isObject()) throw ApiException.badRequest("A user record must be an object.");
            if (!recordId.equals(Sql.text(data, "id"))) throw ApiException.badRequest("The user record id does not match its content.");
            users.add(data);
        }

        if (!canManage) {
            requireSelfProfileOnly(principal, stored, data);
            for (JsonNode user : users) {
                if (principal.userId().equals(Sql.text(user, "id"))) {
                    upsertUser(connection, principal, permissions, tenant, user, false);
                    break;
                }
            }
            return;
        }

        Map<String, JsonNode> roles = access.roles(connection, tenant);
        boolean hadAdministrator = hasAdministrator(connection, tenant, roles);
        // Entries identical to the saved user list were not changed by this caller and need no checks.
        Map<String, JsonNode> storedById = new HashMap<>();
        if (stored != null && stored.isArray()) stored.forEach(item -> { String id = Sql.text(item, "id"); if (id != null) storedById.putIfAbsent(id, item); });
        else if (stored != null && stored.isObject() && Sql.text(stored, "id") != null) storedById.put(Sql.text(stored, "id"), stored);
        Set<String> seen = new HashSet<>();
        for (JsonNode user : users) {
            String id = Sql.text(user, "id");
            if (id == null || id.isBlank() || !seen.add(id)) continue;
            if (user.equals(storedById.get(id))) continue;
            upsertUser(connection, principal, permissions, tenant, user, true);
        }
        if (ALL_RECORD.equals(recordId)) {
            List<String> missing = new ArrayList<>();
            try (PreparedStatement statement = Sql.prepare(connection,
                    "SELECT id FROM app_users WHERE tenant_id = ? AND status <> 'inactive' AND NOT super_admin", tenant);
                 ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    String id = rows.getString(1);
                    if (!seen.contains(id) && !id.equals(principal.userId())) missing.add(id);
                }
            }
            for (String id : missing) {
                requireManageable(connection, principal, permissions, tenant, id);
                deleteLoginAccount(connection, tenant, id);
            }
        }
        if (hadAdministrator && !hasAdministrator(connection, tenant, roles)) throw ApiException.conflict(NO_ADMINISTRATOR);
    }

    /** Removes the login and its owned sessions; FK cascades remove setup tokens and AI conversations. */
    private void deleteLoginAccount(Connection connection, String tenant, String userId) throws SQLException {
        Sql.update(connection, "DELETE FROM revoked_tokens WHERE user_id IN "
                + "(SELECT id FROM app_users WHERE id = ? AND tenant_id = ? AND NOT super_admin)", userId, tenant);
        Sql.update(connection, "DELETE FROM app_users WHERE id = ? AND tenant_id = ? AND NOT super_admin", userId, tenant);
    }

    /** Users without user-management permission may only change allowed fields of their own record. */
    private void requireSelfProfileOnly(Principal principal, JsonNode stored, JsonNode incoming) {
        if (stored == null || stored.isNull()) throw ApiException.forbidden("You do not have permission to manage users.");
        if (stored.isObject() && incoming.isObject()) {
            if (!principal.userId().equals(Sql.text(incoming, "id")) || !withoutSelfFields(stored).equals(withoutSelfFields(incoming))) {
                throw ApiException.forbidden("You can only change your own name, phone and picture.");
            }
            return;
        }
        if (stored.isArray() && incoming.isArray() && stored.size() == incoming.size()) {
            for (int index = 0; index < stored.size(); index++) {
                JsonNode before = stored.get(index);
                JsonNode after = incoming.get(index);
                if (!Objects.equals(Sql.text(before, "id"), Sql.text(after, "id"))) {
                    throw ApiException.forbidden("You do not have permission to manage users.");
                }
                boolean self = principal.userId().equals(Sql.text(after, "id"));
                if (self ? !withoutSelfFields(before).equals(withoutSelfFields(after)) : !before.equals(after)) {
                    throw ApiException.forbidden("You can only change your own name, phone and picture.");
                }
            }
            return;
        }
        throw ApiException.forbidden("You do not have permission to manage users.");
    }

    private static JsonNode withoutSelfFields(JsonNode user) {
        if (!user.isObject()) return user;
        ObjectNode copy = ((ObjectNode) user).deepCopy();
        copy.remove(SELF_EDITABLE_FIELDS);
        return copy;
    }

    private static boolean sameIds(JsonNode before, JsonNode after) {
        if (before == null || after == null || !before.isArray() || !after.isArray()) return false;
        List<String> left = new ArrayList<>();
        List<String> right = new ArrayList<>();
        before.forEach(item -> left.add(item.asText()));
        after.forEach(item -> right.add(item.asText()));
        left.sort(null);
        right.sort(null);
        return left.equals(right);
    }

    private void requireManageable(Connection connection, Principal principal, Permissions permissions, String tenant, String userId) throws SQLException {
        if (principal.superAdmin() || permissions.isAll()) return;
        String roleId = Sql.queryString(connection, "SELECT role_id FROM app_users WHERE id = ? AND tenant_id = ?", userId, tenant);
        if (roleId != null && !permissions.covers(access.permissionsOfRole(connection, tenant, roleId).granted())) {
            throw ApiException.forbidden("You cannot change the account " + userId + " because it has permissions you do not have.");
        }
    }

    private void upsertUser(Connection connection, Principal principal, Permissions permissions, String tenant, JsonNode user,
                            boolean canManage) throws SQLException {
        String id = Sql.text(user, "id");
        String email = Sql.text(user, "email");
        if (email == null || email.isBlank() || !email.contains("@") || email.length() > 320) {
            throw ApiException.badRequest("User " + id + " needs a valid email address.");
        }
        email = email.trim();
        String status = Sql.text(user, "status");
        if (status == null || !USER_STATUSES.contains(status)) status = "active";
        String roleId = Sql.text(user, "roleId");

        String existingTenant = null;
        boolean existingSuperAdmin = false;
        String existingEmail = null;
        String existingStatus = null;
        String existingRole = null;
        JsonNode existingProfile = null;
        try (PreparedStatement statement = Sql.prepare(connection,
                "SELECT tenant_id, super_admin, email, status, role_id, profile FROM app_users WHERE id = ?", id);
             ResultSet rows = statement.executeQuery()) {
            if (rows.next()) {
                existingTenant = rows.getString("tenant_id");
                existingSuperAdmin = rows.getBoolean("super_admin");
                existingEmail = rows.getString("email");
                existingStatus = rows.getString("status");
                existingRole = rows.getString("role_id");
                existingProfile = Sql.readJson(mapper, rows.getString("profile"));
            }
        }
        if (existingTenant != null && !existingTenant.equals(tenant)) {
            throw ApiException.forbidden("User " + id + " belongs to another organization.");
        }
        if (existingSuperAdmin) throw ApiException.forbidden("Platform accounts cannot be changed here.");

        ObjectNode profile = ((ObjectNode) user).deepCopy();
        profile.put("tenantId", tenant);
        profile.put("email", email);
        profile.put("status", status);
        profile.remove("isSuperAdmin");

        boolean exists = existingTenant != null;
        boolean unchanged = exists && email.equals(existingEmail) && status.equals(existingStatus)
                && Objects.equals(roleId, existingRole) && profile.equals(existingProfile);
        if (unchanged) return;

        boolean self = id.equals(principal.userId());
        if (!canManage) {
            boolean selfProfileOnly = exists && self && status.equals(existingStatus) && Objects.equals(roleId, existingRole) && email.equals(existingEmail);
            if (!selfProfileOnly) throw ApiException.forbidden("You do not have permission to manage users.");
        } else if (!principal.superAdmin()) {
            if (exists) requireManageable(connection, principal, permissions, tenant, id);
            if (self && !Objects.equals(roleId, existingRole)) throw ApiException.forbidden("You cannot change your own role.");
            if (!Objects.equals(roleId, existingRole) || !exists) {
                JsonNode role = roleId == null ? null : access.role(connection, tenant, roleId);
                if (role == null) throw ApiException.badRequest("Choose an existing role for " + email + ".");
                if (!permissions.covers(RecordGuards.rolePermissions(role))) {
                    throw ApiException.forbidden("You cannot give " + email + " a role with permissions you do not have.");
                }
            }
        }
        if (self && !"active".equals(status)) {
            throw ApiException.forbidden("You cannot deactivate your own account.");
        }
        if (Sql.queryLong(connection, "SELECT COUNT(*) FROM app_users WHERE lower(email) = lower(?) AND id <> ?", email, id) > 0) {
            throw ApiException.conflict("The email address " + email + " is already used by another account.");
        }

        // Validate user limits before creating or activating a user
        boolean isNew = !exists;
        boolean isActivating = exists && !"active".equals(existingStatus) && "active".equals(status);
        if ((isNew || isActivating) && "active".equals(status) && !principal.superAdmin()) {
            String tenantProfileJson = Sql.queryString(connection, "SELECT profile FROM tenants WHERE id = ?", tenant);
            if (tenantProfileJson != null) {
                JsonNode tenantProfile = Sql.readJson(mapper, tenantProfileJson);
                JsonNode limits = tenantProfile == null ? null : tenantProfile.path("entitlements").path("limits");
                if (limits != null && limits.has("maxUsers")) {
                    int maxUsers = limits.get("maxUsers").asInt(10);
                    boolean includeAdmin = limits.path("includeAdminInUserLimit").asBoolean(false);
                    String adminEmail = tenantProfile.path("admin").path("email").asText(null);

                    long countedUsers;
                    if (includeAdmin) {
                        countedUsers = Sql.queryLong(connection,
                                "SELECT COUNT(*) FROM app_users WHERE tenant_id = ? AND super_admin = FALSE AND status <> 'inactive'",
                                tenant);
                    } else {
                        countedUsers = Sql.queryLong(connection,
                                "SELECT COUNT(*) FROM app_users WHERE tenant_id = ? AND super_admin = FALSE AND status <> 'inactive' AND role_id <> 'role-001' AND (email <> CAST(? AS text) OR CAST(? AS text) IS NULL)",
                                tenant, adminEmail, adminEmail);
                    }
                    boolean isTargetAdmin = "role-001".equals(roleId) || (adminEmail != null && adminEmail.equalsIgnoreCase(email));
                    if (includeAdmin || !isTargetAdmin) {
                        if (countedUsers >= maxUsers) {
                            throw ApiException.forbidden("User limit of " + maxUsers + " reached for this company. Contact Super Admin to increase your user limit.");
                        }
                    }
                }
            }
        }

        String profileJson = Sql.writeJson(mapper, profile);
        if (exists) {
            // Losing access (deactivation, suspension, email change) also ends the user's open sessions.
            boolean revoke = !status.equals(existingStatus) && !"active".equals(status) || !email.equalsIgnoreCase(existingEmail);
            Sql.update(connection, "UPDATE app_users SET email = ?, status = ?, role_id = ?, profile = CAST(? AS jsonb), updated_at = now()"
                            + (revoke ? ", token_version = token_version + 1" : "") + " WHERE id = ?",
                    email, status, roleId, profileJson, id);
        } else {
            String initial = settings.initialUserPassword();
            // Without an initial password the account can only be opened by a password reset or an administrator.
            String hash = initial == null || initial.isBlank() ? null : hasher.hash(initial);
            Sql.update(connection, "INSERT INTO app_users (id, tenant_id, email, password_hash, status, super_admin, role_id, profile, password_changed_at) "
                            + "VALUES (?, ?, ?, ?, ?, FALSE, ?, CAST(? AS jsonb), NULL)",
                    id, tenant, email, hash, status, roleId, profileJson);
        }
    }

    /** Applies authoritative status, module and resource-limit configuration from the Super Admin console. */
    private void syncTenantConfigurations(Connection connection, JsonNode foundation) throws SQLException {
        JsonNode tenants = foundation == null ? null : foundation.get("tenants");
        if (tenants == null || !tenants.isArray()) throw ApiException.badRequest("Platform tenant configuration is missing.");
        for (JsonNode tenant : tenants) {
            String id = Sql.text(tenant, "id");
            String status = Sql.text(tenant, "status");
            if (id == null || Principal.PLATFORM_TENANT.equals(id)) continue;
            if (!"active".equals(status) && !"suspended".equals(status) && !"pending".equals(status)) {
                throw ApiException.validation("status", "Tenant status must be active, suspended, or pending.");
            }
            ObjectNode entitlements = TenantEntitlementPolicy.validatedEntitlements(mapper, tenant);
            Sql.update(connection, "UPDATE tenants SET status = ?, profile = jsonb_set(jsonb_set(profile, '{status}', "
                            + "to_jsonb(CAST(? AS text)), true), '{entitlements}', CAST(? AS jsonb), true), updated_at = now() WHERE id = ?",
                    status, status, Sql.writeJson(mapper, entitlements), id);
        }
    }
}
