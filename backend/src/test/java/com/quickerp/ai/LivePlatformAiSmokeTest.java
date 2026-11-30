package com.quickerp.ai;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickerp.ai.AiModels.AccessContext;
import com.quickerp.ai.data.ErpDataGateway;
import com.quickerp.ai.platform.PlatformAiTools;
import com.quickerp.ai.tools.AiToolDispatcher;
import com.quickerp.ai.tools.AiToolRegistry;
import com.quickerp.config.AppProperties;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.condition.EnabledIfEnvironmentVariable;
import static org.junit.jupiter.api.Assertions.*;

/** Optional bounded live provider check using public workflow knowledge and no tenant records. */
@EnabledIfEnvironmentVariable(named = "QUICKERP_LIVE_GEMINI_TEST", matches = "true")
class LivePlatformAiSmokeTest {
    @Test void subscriptionWorkflowUsesPlatformKnowledge() {
        ObjectMapper mapper = new ObjectMapper();
        String key = System.getenv("GEMINI_API_KEY");
        assertNotNull(key, "Set GEMINI_API_KEY for the manual smoke test.");
        AppProperties.Ai settings = new AppProperties.Ai();
        settings.setMaxToolRounds(3); settings.setMaxToolCalls(4); settings.setTotalRequestTimeoutMs(45000);
        var provider = new GeminiClient(mapper, key, System.getenv().getOrDefault("GEMINI_MODEL", "gemini-3.5-flash-lite"), 25, 800);
        var gateway = new ErpDataGateway(null, null, mapper);
        var registry = new AiToolRegistry(gateway, mapper);
        var dispatcher = new AiToolDispatcher(registry, gateway, null, null, new PlatformAiTools(null, mapper));
        var scope = new AccessContext("platform", "synthetic-admin", "role-003", Set.of("*"), Set.of("platform"), List.of(), null);
        var answer = new AiToolOrchestrator(provider, registry, dispatcher, mapper, settings)
                .answer("Explain how Quick ERP subscriptions work.", List.of(), scope);
        assertEquals("erp_tools", answer.operation());
        assertEquals("search_platform_knowledge", answer.data().path("operation").asText());
        assertEquals("SUCCESS", answer.data().path("status").asText());
        assertFalse(answer.text().isBlank());
    }
}
