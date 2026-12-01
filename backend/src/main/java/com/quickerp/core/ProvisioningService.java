package com.quickerp.core;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.fasterxml.jackson.databind.node.TextNode;
import java.sql.Connection;
import java.sql.SQLException;
import java.time.Instant;
import java.time.LocalDate;
import java.time.temporal.ChronoUnit;
import java.util.Iterator;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import java.util.regex.Pattern;

/**
 * Creates a new tenant with a working owner login and administrator role.
 * Operational data and settings are created by the company, not copied from a demo tenant.
 */
public final class ProvisioningService {

    /** The login-less company template seeded on new installations (see seed-data.json). */
    public static final String TEMPLATE_TENANT = "tenant-template";

    public record ProvisionRequest(String name, String ownerName, String ownerEmail, String ownerPassword, String templateTenantId) {
    }

    public record ProvisionResult(JsonNode tenant, JsonNode owner, List<String> copiedCollections) {
    }

    private static final Pattern TENANT_ID = Pattern.compile("^[a-z0-9][a-z0-9-]{1,63}$");

    private final Db db;
    private final ObjectMapper mapper;
    private final PasswordHasher hasher;

    public ProvisioningService(Db db, ObjectMapper mapper, PasswordHasher hasher, CoreSettings settings) {
        this.db = db;
        this.mapper = mapper;
        this.hasher = hasher;
    }

    public ProvisionResult provision(Principal principal, String tenantId, ProvisionRequest request) {
        if (!principal.superAdmin()) throw ApiException.forbidden("Only Super Admin users can create tenants.");
        if (tenantId == null || !TENANT_ID.matcher(tenantId).matches() || Principal.PLATFORM_TENANT.equals(tenantId)) {
            throw ApiException.validation("tenantId", "Use 2-64 lowercase letters, digits or hyphens for the tenant id.");
        }
        if (request == null) throw ApiException.badRequest("The request body is missing.");
        String name = required(request.name(), "name", "The organization name is required.");
        String ownerName = required(request.ownerName(), "ownerName", "The owner name is required.");
        String ownerEmail = required(request.ownerEmail(), "ownerEmail", "The owner email is required.");
        if (!ownerEmail.contains("@")) throw ApiException.validation("ownerEmail", "Enter a valid owner email address.");
        AuthService.validatePassword(request.ownerPassword());
        String requestedTemplate = request.templateTenantId() == null || request.templateTenantId().isBlank() ? null : request.templateTenantId().trim();

        String now = Instant.now().toString();
        return db.tx(connection -> {
            Sql.lock(connection, "t:" + tenantId);
            if (requestedTemplate != null) throw ApiException.validation("templateTenantId", "New companies cannot be created from a template.");
            String existingProfileText = Sql.queryString(connection, "SELECT profile FROM tenants WHERE id = ?", tenantId);
            String existingStatus = existingProfileText == null ? null
                    : Sql.queryString(connection, "SELECT status FROM tenants WHERE id = ?", tenantId);
            if (existingProfileText != null && !"pending".equals(existingStatus)) {
                throw ApiException.conflict("Only an existing pending tenant can be provisioned.");
            }
            if (Sql.queryLong(connection,
                    "SELECT COUNT(*) FROM tenants WHERE lower(trim(name)) = lower(trim(?)) AND id <> ?", name, tenantId) > 0) {
                throw ApiException.conflict("A company with this name already exists.");
            }
            if (Sql.queryLong(connection, "SELECT COUNT(*) FROM app_users WHERE lower(email) = lower(?)", ownerEmail) > 0) {
                throw ApiException.conflict("The email address " + ownerEmail + " is already used by another account.");
            }

            ObjectNode tenantProfile = existingProfileText == null
                    ? mapper.createObjectNode()
                    : (ObjectNode) Sql.readJson(mapper, existingProfileText).deepCopy();
            if (existingProfileText != null) {
                JsonNode onboarding = tenantProfile.path("onboarding");
                if (onboarding.path("invoice").path("isOutdated").asBoolean(false)) {
                    throw ApiException.forbidden("Generate an updated invoice before activating tenant access.");
                }
                if (!"paid".equalsIgnoreCase(onboarding.path("payment").path("status").asText())) {
                    throw ApiException.forbidden("Tenant access cannot be activated until invoice payment is fully confirmed as PAID.");
                }
            }
            if (existingProfileText == null) tenantProfile.remove("description");
            tenantProfile.put("id", tenantId);
            tenantProfile.put("name", name);
            if (!tenantProfile.hasNonNull("subdomain") || tenantProfile.path("subdomain").asText().isBlank()) {
                tenantProfile.put("subdomain", tenantId);
            }
            tenantProfile.put("status", "active");
            tenantProfile.put("ownerEmail", ownerEmail);
            tenantProfile.put("contactName", ownerName);
            if (!tenantProfile.hasNonNull("createdAt")) tenantProfile.put("createdAt", now);
            tenantProfile.put("updatedAt", now);

            LocalDate subscriptionStart = LocalDate.now();
            String billingCycle = tenantProfile.path("revenue").path("billingCycle").asText("monthly");
            LocalDate subscriptionExpiry = "yearly".equalsIgnoreCase(billingCycle)
                    ? subscriptionStart.plusYears(1)
                    : subscriptionStart.plusMonths(1);
            ObjectNode subscription = tenantProfile.has("subscription") && tenantProfile.get("subscription").isObject()
                    ? (ObjectNode) tenantProfile.get("subscription")
                    : tenantProfile.putObject("subscription");
            subscription.put("status", "active");
            subscription.put("start", subscriptionStart.toString());
            subscription.put("expiry", subscriptionExpiry.toString());

            ObjectNode admin = tenantProfile.has("admin") && tenantProfile.get("admin").isObject()
                    ? (ObjectNode) tenantProfile.get("admin")
                    : tenantProfile.putObject("admin");
            admin.put("name", ownerName);
            admin.put("email", ownerEmail);
            admin.put("status", "active");

            ObjectNode onboarding = tenantProfile.has("onboarding") && tenantProfile.get("onboarding").isObject()
                    ? (ObjectNode) tenantProfile.get("onboarding")
                    : tenantProfile.putObject("onboarding");
            onboarding.put("stage", "access_activated");
            ObjectNode invitation = onboarding.putObject("invitation");
            invitation.put("token", UUID.randomUUID().toString());
            invitation.put("sentAt", now);
            invitation.put("expiresAt", Instant.now().plus(48, ChronoUnit.HOURS).toString());
            invitation.put("setupUrl", "/login");

            String subscriptionPlan = subscription.path("plan").asText("business");
            if (existingProfileText == null) {
                Sql.update(connection,
                        "INSERT INTO tenants (id, name, status, profile, subscription_plan, subscription_start, subscription_expiry) " +
                                "VALUES (?, ?, 'active', CAST(? AS jsonb), ?, ?, ?)",
                        tenantId, name, Sql.writeJson(mapper, tenantProfile), subscriptionPlan, subscriptionStart, subscriptionExpiry);
            } else {
                Sql.update(connection,
                        "UPDATE tenants SET name = ?, status = 'active', profile = CAST(? AS jsonb), subscription_plan = ?, " +
                                "subscription_start = ?, subscription_expiry = ?, updated_at = now() WHERE id = ?",
                        name, Sql.writeJson(mapper, tenantProfile), subscriptionPlan, subscriptionStart, subscriptionExpiry, tenantId);
            }

            ObjectNode administratorRole = mapper.createObjectNode();
            administratorRole.put("id", "role-001");
            administratorRole.put("scope", "tenant");
            administratorRole.put("name", "Administrator");
            administratorRole.put("code", "admin");
            administratorRole.put("description", "Full system access");
            administratorRole.put("tenantId", tenantId);
            administratorRole.putArray("permissions").add("*");
            administratorRole.put("isSystem", true);
            administratorRole.put("isActive", true);
            administratorRole.put("slug", "admin");
            administratorRole.put("createdAt", now);
            administratorRole.put("updatedAt", now);
            insert(connection, tenantId, "core.roles", "role-001", administratorRole, principal.userId());
            Sql.update(connection, "INSERT INTO erp_collections (tenant_id, collection) VALUES (?, 'core.roles') ON CONFLICT DO NOTHING", tenantId);
            // Mark every collection as known and empty so a browser cannot seed its bundled demo data.
            Sql.update(connection, "INSERT INTO erp_collections (tenant_id, collection) "
                    + "SELECT ?, collection FROM erp_collections WHERE tenant_id IN (?, 'tenant-001') ON CONFLICT DO NOTHING", tenantId, TEMPLATE_TENANT);
            Sql.update(connection, "INSERT INTO erp_collections (tenant_id, collection) VALUES (?, 'core.branches'), (?, 'settings.company') ON CONFLICT DO NOTHING",
                    tenantId, tenantId);
            String ownerId = "usr-" + UUID.randomUUID().toString().substring(0, 8);
            ObjectNode owner = mapper.createObjectNode();
            owner.put("id", ownerId);
            owner.put("name", ownerName);
            owner.put("email", ownerEmail);
            owner.put("roleId", "role-001");
            owner.put("roleName", "Administrator");
            owner.put("tenantId", tenantId);
            owner.putArray("branchIds");
            owner.put("defaultBranchId", "");
            owner.put("status", "active");
            owner.put("jobTitle", "Owner");
            owner.put("createdAt", now);
            owner.put("updatedAt", now);
            Sql.update(connection, "INSERT INTO app_users (id, tenant_id, email, password_hash, status, super_admin, role_id, profile, password_changed_at) "
                            + "VALUES (?, ?, ?, ?, 'active', FALSE, ?, CAST(? AS jsonb), now())",
                    ownerId, tenantId, ownerEmail, hasher.hash(request.ownerPassword()), Sql.text(owner, "roleId"), Sql.writeJson(mapper, owner));
            insert(connection, tenantId, StateStore.USERS_COLLECTION, ownerId, owner, principal.userId());
            ArrayNode order = mapper.createArrayNode().add(ownerId);
            insert(connection, tenantId, StateStore.USERS_COLLECTION, StateStore.ORDER_RECORD, order, principal.userId());
            Sql.update(connection, "INSERT INTO erp_collections (tenant_id, collection) VALUES (?, ?) ON CONFLICT DO NOTHING", tenantId, StateStore.USERS_COLLECTION);
            syncPlatformFoundation(connection, tenantId, tenantProfile, principal.userId());
            Sql.update(connection,
                    "INSERT INTO platform_audit_log (id, actor_id, actor_email, action, entity_type, entity_id, description, created_at) " +
                            "VALUES (?, ?, ?, 'Tenant activated', 'Tenant', ?, ?, now())",
                    "audit-" + UUID.randomUUID(), principal.userId(), principal.email(), tenantId,
                    "Tenant " + name + " activated following confirmed payment; administrator access was issued to " + ownerEmail + ".");
            return new ProvisionResult(tenantProfile, owner, List.of());
        });
    }

    private static String required(String value, String field, String message) {
        if (value == null || value.isBlank()) throw ApiException.validation(field, message);
        return value.trim();
    }

    private void insert(Connection connection, String tenant, String collection, String recordId, JsonNode data, String userId) throws SQLException {
        Sql.update(connection, "INSERT INTO erp_records (tenant_id, collection, record_id, data, deleted, version, change_seq, updated_by) "
                        + "VALUES (?, ?, ?, CAST(? AS jsonb), FALSE, 1, nextval('erp_change_seq'), ?)",
                tenant, collection, recordId, Sql.writeJson(mapper, data), userId);
    }

    private void syncPlatformFoundation(Connection connection, String tenantId, ObjectNode tenantProfile, String userId) throws SQLException {
        String foundationText = Sql.queryString(connection,
                "SELECT data FROM erp_records WHERE tenant_id = 'platform' AND collection = 'platform.foundation' " +
                        "AND record_id = '__value__' AND NOT deleted");
        if (foundationText == null) return;
        JsonNode root = Sql.readJson(mapper, foundationText);
        if (!root.isObject() || !root.path("tenants").isArray()) return;
        ArrayNode tenants = (ArrayNode) root.path("tenants");
        boolean found = false;
        for (int index = 0; index < tenants.size(); index++) {
            if (tenantId.equals(Sql.text(tenants.get(index), "id"))) {
                tenants.set(index, tenantProfile);
                found = true;
                break;
            }
        }
        if (!found) tenants.add(tenantProfile);
        Sql.update(connection,
                "UPDATE erp_records SET data = CAST(? AS jsonb), version = version + 1, change_seq = nextval('erp_change_seq'), " +
                        "updated_at = now(), updated_by = ?, client_id = 'server:provisioning' " +
                        "WHERE tenant_id = 'platform' AND collection = 'platform.foundation' AND record_id = '__value__'",
                Sql.writeJson(mapper, root), userId);
    }

    /** Returns a copy in which every string equal to the template tenant id is replaced. */
    static JsonNode replaceTenant(JsonNode node, String from, String to) {
        if (node.isTextual()) return from.equals(node.asText()) ? TextNode.valueOf(to) : node;
        if (node.isArray()) {
            ArrayNode copy = ((ArrayNode) node).arrayNode();
            node.forEach(item -> copy.add(replaceTenant(item, from, to)));
            return copy;
        }
        if (node.isObject()) {
            ObjectNode copy = ((ObjectNode) node).objectNode();
            Iterator<Map.Entry<String, JsonNode>> fields = node.fields();
            while (fields.hasNext()) {
                Map.Entry<String, JsonNode> field = fields.next();
                copy.set(field.getKey(), replaceTenant(field.getValue(), from, to));
            }
            return copy;
        }
        return node;
    }
}
