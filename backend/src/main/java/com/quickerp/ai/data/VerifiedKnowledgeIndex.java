package com.quickerp.ai.data;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ArrayNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import com.quickerp.ai.AiModels.AccessContext;
import com.quickerp.core.ApiException;
import com.quickerp.core.Permissions;
import java.io.InputStream;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

/** Ranked retrieval over checked-in, versioned and source-attributed knowledge documents. */
public final class VerifiedKnowledgeIndex {
    private final ObjectMapper mapper;
    private final List<JsonNode> platform;
    private final List<JsonNode> tenant;

    public VerifiedKnowledgeIndex(ObjectMapper mapper) {
        this.mapper = mapper;
        this.platform = load("/ai/knowledge/platform-v1.json");
        this.tenant = load("/ai/knowledge/tenant-v1.json");
    }

    private List<JsonNode> load(String path) {
        try (InputStream stream = getClass().getResourceAsStream(path)) {
            if (stream == null) throw new IllegalStateException("Missing AI knowledge resource: " + path);
            JsonNode document = mapper.readTree(stream);
            if (!document.isArray()) throw new IllegalStateException("Invalid AI knowledge resource: " + path);
            List<JsonNode> entries = new ArrayList<>();
            for (JsonNode entry : document) {
                if (!entry.path("topic").isTextual() || !entry.path("excerpt").isTextual()
                        || !entry.path("source").isTextual() || !entry.path("version").isTextual())
                    throw new IllegalStateException("Incomplete AI knowledge resource: " + path);
                entries.add(entry);
            }
            return List.copyOf(entries);
        } catch (java.io.IOException error) { throw new IllegalStateException("Cannot read AI knowledge resource: " + path, error); }
    }

    public ObjectNode search(String audience, String text, AccessContext scope) {
        if (scope == null || !("platform".equals(audience) ? "platform".equals(scope.tenantId())
                && "role-003".equals(scope.roleId()) : !"platform".equals(scope.tenantId())
                && scope.enabledModules().contains("chatbot")))
            throw ApiException.forbidden("Knowledge is unavailable in this scope.");
        if (text == null || text.isBlank() || text.length() > 120) throw ApiException.validation("search", "Enter a short knowledge search.");
        String[] terms = text.toLowerCase(Locale.ROOT).trim().split("\\s+");
        if (terms.length > 16) throw ApiException.validation("search", "Too many search terms.");
        record Match(JsonNode entry, int score) {}
        List<Match> matches = new ArrayList<>();
        for (JsonNode entry : "platform".equals(audience) ? platform : tenant) {
            String module = entry.path("module").asText();
            String permission = entry.path("permission").asText();
            if (!"platform".equals(audience) && !scope.enabledModules().contains(module)
                    && !("inventory".equals(module) && scope.enabledModules().contains("stock"))) continue;
            if (!permission.isBlank() && !Permissions.of(scope.permissions()).matches(permission)) continue;
            String topic = entry.path("topic").asText().toLowerCase(Locale.ROOT);
            String body = entry.path("excerpt").asText().toLowerCase(Locale.ROOT);
            int score = 0;
            for (String raw : terms) {
                String term = raw.replaceAll("[^\\p{L}\\p{N}]", "");
                if (term.endsWith("s") && term.length() > 4) term = term.substring(0, term.length() - 1);
                if (term.length() < 3) continue;
                if (topic.contains(term)) score += 3;
                else if (body.contains(term)) score++;
            }
            if (score > 0) matches.add(new Match(entry, score));
        }
        matches.sort(Comparator.comparingInt(Match::score).reversed());
        ArrayNode data = mapper.createArrayNode();
        for (int i = 0; i < Math.min(matches.size(), 5); i++) {
            JsonNode entry = matches.get(i).entry();
            ObjectNode item = data.addObject();
            for (String key : List.of("topic", "excerpt", "source", "module", "version"))
                item.put(key, entry.path(key).asText());
            item.put("audience", audience);
        }
        ObjectNode result = mapper.createObjectNode().put("operation", "platform".equals(audience) ? "search_platform_knowledge" : "search_erp_knowledge")
                .put("status", data.isEmpty() ? "EMPTY" : "SUCCESS").put("count", data.size())
                .put("generatedAt", Instant.now().toString());
        result.set("data", data); return result;
    }
}
