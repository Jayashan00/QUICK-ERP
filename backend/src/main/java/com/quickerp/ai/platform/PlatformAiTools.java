package com.quickerp.ai.platform;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.quickerp.ai.AiModels.AccessContext;
import com.quickerp.ai.data.VerifiedKnowledgeIndex;
import com.quickerp.core.ApiException;
import com.quickerp.core.Db;
import com.quickerp.core.SubscriptionService;
import com.quickerp.core.SubscriptionPlanCatalog;
import com.quickerp.core.TenantUsageMetrics;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.time.Instant;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/** Read-only platform metadata tools. No tenant ERP records are read here. */
public final class PlatformAiTools {
    public static final Set<String> NAMES = Set.of("discover_platform_resources", "get_platform_overview",
            "get_platform_tenants", "get_tenant_subscription_summary", "get_subscription_plans",
            "get_platform_usage_summary", "search_platform_knowledge");
    private final Db db;
    private final ObjectMapper mapper;
    private final VerifiedKnowledgeIndex knowledge;

    public PlatformAiTools(Db db, ObjectMapper mapper) { this.db = db; this.mapper = mapper; this.knowledge = new VerifiedKnowledgeIndex(mapper); }

    public JsonNode execute(String name, JsonNode args, AccessContext scope) {
        if (scope == null || !"platform".equals(scope.tenantId()) || !"role-003".equals(scope.roleId()))
            throw ApiException.forbidden("Platform AI requires a Platform Administrator.");
        if (!NAMES.contains(name)) throw ApiException.validation("operation", "Unknown platform tool.");
        if (args != null && !args.isObject()) throw ApiException.validation("arguments", "Tool arguments must be an object.");
        JsonNode input = args == null ? mapper.createObjectNode() : args;
        List<String> allowed = switch (name) {
            case "search_platform_knowledge" -> List.of("search");
            case "get_platform_tenants" -> List.of("name", "status", "limit");
            case "get_tenant_subscription_summary" -> List.of("name", "limit");
            case "get_platform_usage_summary" -> List.of("name", "limit");
            default -> List.of();
        };
        for (var names = input.fieldNames(); names.hasNext();) {
            String key = names.next();
            if (!allowed.contains(key))
                throw ApiException.validation("arguments", "Unknown platform tool argument.");
        }
        String search = bounded(input, "search", 120);
        String tenantName = bounded(input, "name", 120);
        String status = bounded(input, "status", 30);
        int limit = input.has("limit") ? input.path("limit").asInt(-1) : 25;
        if (limit < 1 || limit > 50) throw ApiException.validation("limit", "Limit must be 1 to 50.");
        if (status != null && !List.of("pending", "active", "suspended", "expired").contains(status))
            throw ApiException.validation("status", "Unknown tenant status.");
        ObjectNode result = mapper.createObjectNode().put("operation", name).put("generatedAt", Instant.now().toString());
        if (name.equals("discover_platform_resources")) {
            result.put("status", "SUCCESS"); result.set("data", mapper.valueToTree(NAMES.stream().sorted().toList())); return result;
        }
        if (name.equals("search_platform_knowledge")) return knowledge.search("platform", search, scope);
        if (name.equals("get_subscription_plans")) {
            result.put("status", "SUCCESS");
            ArrayNode plans = mapper.createArrayNode();
            for (String plan : SubscriptionPlanCatalog.NAMES) plans.addObject().put("name", plan);
            result.set("data", plans);
            result.put("limitations", "Plan prices and default limits are configured per tenant; no authoritative global price catalog is available.");
            result.put("source", "SubscriptionPlanCatalog.NAMES"); return result;
        }
        return db.snapshot(connection -> {
            ArrayNode rows = mapper.createArrayNode();
            String sql = "SELECT id,name,status,profile,subscription_plan,subscription_start,subscription_expiry FROM tenants "
                    + "WHERE id NOT IN ('platform','tenant-template') ORDER BY name";
            try (PreparedStatement statement = connection.prepareStatement(sql); ResultSet rs = statement.executeQuery()) {
                while (rs.next()) {
                    JsonNode profile = mapper.readTree(rs.getString("profile"));
                    ObjectNode statusProfile = profile.isObject() ? ((ObjectNode) profile).deepCopy() : mapper.createObjectNode();
                    statusProfile.put("status", rs.getString("status"));
                    if (!statusProfile.path("subscription").path("expiry").isTextual()
                            && rs.getDate("subscription_expiry") != null)
                        statusProfile.with("subscription").put("expiry", rs.getDate("subscription_expiry").toString());
                    String effective = SubscriptionService.resolve(statusProfile).name().toLowerCase(Locale.ROOT);
                    if (status != null && !status.equals(effective)) continue;
                    if (tenantName != null && !rs.getString("name").toLowerCase(Locale.ROOT).contains(tenantName.toLowerCase(Locale.ROOT))) continue;
                    ObjectNode row = rows.addObject().put("id", rs.getString("id")).put("name", rs.getString("name"))
                            .put("status", effective);
                    String plan = profile.path("subscription").path("plan").asText(rs.getString("subscription_plan"));
                    if (plan != null) row.put("plan", plan);
                    String expiry = profile.path("subscription").path("expiry").asText(null);
                    if (expiry == null && rs.getDate("subscription_expiry") != null) expiry = rs.getDate("subscription_expiry").toString();
                    if (expiry != null) row.put("expiry", expiry);
                    if (name.equals("get_tenant_subscription_summary")) {
                        String start = profile.path("subscription").path("start").asText(null);
                        if (start == null && rs.getDate("subscription_start") != null) start = rs.getDate("subscription_start").toString();
                        if (start != null) row.put("start", start);
                        JsonNode limits = profile.path("entitlements").path("limits");
                        if (limits.isObject()) row.set("limits", limits.deepCopy());
                        JsonNode modules = profile.path("entitlements").path("enabledModules");
                        if (modules.isArray()) row.set("enabledModules", modules.deepCopy());
                    }
                    if (name.equals("get_platform_usage_summary")) {
                        JsonNode entitlements = profile.path("entitlements");
                        row.put("currentUsers", TenantUsageMetrics.currentUsers(connection, rs.getString("id"),
                                entitlements, profile.path("admin")));
                        row.put("currentBranches", TenantUsageMetrics.currentBranches(connection, rs.getString("id")));
                        JsonNode limits = entitlements.path("limits");
                        if (limits.path("maxUsers").isNumber()) row.put("maxUsers", limits.path("maxUsers").asLong());
                        if (limits.path("maxBranches").isNumber()) row.put("maxBranches", limits.path("maxBranches").asLong());
                    }
                }
            }
            int total = rows.size();
            if (name.equals("get_platform_overview")) {
                ObjectNode counts = mapper.createObjectNode();
                counts.put("totalTenants", total);
                for (String state : List.of("active", "pending", "suspended", "expired")) {
                    int count = 0; for (JsonNode row : rows) if (state.equals(row.path("status").asText())) count++;
                    counts.put(state + "Tenants", count);
                }
                result.set("data", counts); result.put("status", "SUCCESS");
            } else if (name.equals("get_platform_usage_summary")) {
                long users = 0, branches = 0;
                for (JsonNode row : rows) {
                    users += row.path("currentUsers").asLong();
                    branches += row.path("currentBranches").asLong();
                }
                ObjectNode totals = result.putObject("totals");
                totals.put("tenants", total).put("currentUsers", users).put("currentBranches", branches);
                ArrayNode page = mapper.createArrayNode();
                for (int i = 0; i < Math.min(limit, total); i++) page.add(rows.get(i));
                result.set("data", page); result.put("count", total).put("truncated", total > limit);
                result.put("status", total == 0 ? "EMPTY" : "SUCCESS");
            } else {
                ArrayNode page = mapper.createArrayNode();
                for (int i = 0; i < Math.min(limit, total); i++) page.add(rows.get(i));
                result.set("data", page); result.put("count", total).put("truncated", total > limit);
                result.put("status", total == 0 ? "EMPTY" : "SUCCESS");
            }
            return result;
        });
    }

    private String bounded(JsonNode args, String key, int max) {
        if (!args.has(key)) return null;
        if (!args.get(key).isTextual() || args.get(key).asText().isBlank() || args.get(key).asText().length() > max)
            throw ApiException.validation(key, "Enter a short text value.");
        return args.get(key).asText().trim();
    }

}
