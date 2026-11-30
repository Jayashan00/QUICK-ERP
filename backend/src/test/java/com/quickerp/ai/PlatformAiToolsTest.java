package com.quickerp.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickerp.ai.AiModels.AccessContext;
import com.quickerp.ai.AiModels.HistoryMessage;
import com.quickerp.ai.data.ErpDataGateway;
import com.quickerp.ai.platform.PlatformAiTools;
import com.quickerp.ai.tools.AiToolDispatcher;
import com.quickerp.ai.tools.AiToolRegistry;
import com.quickerp.core.ApiException;
import com.quickerp.config.AppProperties;
import com.fasterxml.jackson.databind.JsonNode;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;

class PlatformAiToolsTest {
    private final ObjectMapper mapper = new ObjectMapper();
    private final AccessContext platform = new AccessContext("platform", "admin", "role-003", Set.of("*"),
            Set.of("platform"), List.of(), null);
    private final AccessContext tenant = new AccessContext("tenant-a", "user", "role-001", Set.of("*"),
            Set.of("chatbot"), List.of(), null);
    private final PlatformAiTools tools = new PlatformAiTools(null, mapper);
    private final ErpDataGateway gateway = new ErpDataGateway(null, null, mapper);
    private final AiToolRegistry registry = new AiToolRegistry(gateway, mapper);
    private final AiToolDispatcher dispatcher = new AiToolDispatcher(registry, gateway, null, null, tools);

    @Test void subscriptionExplanationHasVerifiedSource() {
        var result = dispatcher.execute("search_platform_knowledge", mapper.createObjectNode()
                .put("search", "Explain how Quick ERP subscriptions work"), platform);
        assertEquals("SUCCESS", result.path("status").asText());
        assertTrue(result.path("data").toString().contains("SubscriptionService.resolve"));
    }

    @Test void superAdminSubscriptionQuestionCompletesFunctionCallingLoop() throws Exception {
        var provider = new AiToolCallingProvider() {
            int turn;
            @Override public Turn next(String question, List<HistoryMessage> history, List<JsonNode> active,
                                       AiToolRegistry tools, String instructions, long deadline) {
                try {
                    if (turn++ == 0) return new Turn(mapper.readTree("{\"role\":\"model\",\"parts\":[{\"functionCall\":{\"name\":\"search_platform_knowledge\",\"args\":{\"search\":\"subscriptions\"}}}]}"),
                            List.of(new Call("search_platform_knowledge", mapper.createObjectNode().put("search", "subscriptions"), "")), "", 1, 1);
                    assertTrue(active.get(2).toString().contains("SubscriptionService.resolve"));
                    return new Turn(mapper.readTree("{\"role\":\"model\",\"parts\":[{\"text\":\"Platform Administrators configure a tenant plan and expiry date; an expired subscription blocks tenant access.\"}]}"),
                            List.of(), "Platform Administrators configure a tenant plan and expiry date; an expired subscription blocks tenant access.", 1, 1);
                } catch (Exception error) { throw new IllegalStateException(error); }
            }
            @Override public AiRequestUnderstanding understand(String question, List<HistoryMessage> history) { throw new UnsupportedOperationException(); }
            @Override public String explain(String question, List<HistoryMessage> history) { throw new UnsupportedOperationException(); }
            @Override public String model() { return "fixture"; }
        };
        var answer = new AiToolOrchestrator(provider, registry, dispatcher, mapper, new AppProperties.Ai())
                .answer("Explain how Quick ERP subscriptions work.", List.of(), platform);
        assertEquals("erp_tools", answer.operation());
        assertEquals("SUCCESS", answer.data().path("status").asText());
        assertTrue(answer.text().contains("expired subscription"));
    }

    @Test void audienceToolsAreSeparatedAtDiscoveryAndDispatch() {
        assertTrue(registry.available(platform).containsKey("get_subscription_plans"));
        assertFalse(registry.available(platform).containsKey("query_erp_records"));
        assertFalse(registry.available(tenant).containsKey("get_subscription_plans"));
        assertTrue(registry.available(tenant).containsKey("query_erp_records"));
        assertThrows(ApiException.class, () -> dispatcher.execute("get_subscription_plans", mapper.createObjectNode(), tenant));
        assertThrows(ApiException.class, () -> dispatcher.execute("query_erp_records", mapper.createObjectNode(), platform));
    }

    @Test void platformToolRejectsUntrustedArgumentsAndNonAdministrator() {
        assertThrows(ApiException.class, () -> dispatcher.execute("search_platform_knowledge",
                mapper.createObjectNode().put("search", "subscription").put("tenantId", "tenant-a"), platform));
        var support = new AccessContext("platform", "support", "role-platform-support", Set.of(), Set.of("platform"), List.of(), null);
        assertThrows(ApiException.class, () -> tools.execute("get_subscription_plans", mapper.createObjectNode(), support));
    }
}
