package com.quickerp.ai;

import com.quickerp.ai.AiModels.AccessContext;
import com.quickerp.ai.AiModels.HistoryMessage;
import com.quickerp.config.AppProperties;
import com.quickerp.core.ApiException;
import com.quickerp.core.Principal;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.util.List;
import java.util.Set;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.ArgumentMatchers.*;
import static org.mockito.Mockito.*;

class AiOrchestrationTest {
    private final Principal principal = new Principal("user-a", "tenant-a", false, "role-a", "a@example.test");
    private final AccessContext scope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("sales.view"),
            Set.of("chatbot", "sales"), List.of("branch-a"), "branch-a");
    private final AiAccessService access = mock(AiAccessService.class);
    private final AiConversationRepository conversations = mock(AiConversationRepository.class);
    private final AiAuditRepository audit = mock(AiAuditRepository.class);
    private final AiRateLimitService limits = mock(AiRateLimitService.class);
    private final AiProvider provider = mock(AiProvider.class);
    private final AiExecutionGateway gateway = new AiExecutionGateway.StepOne();

    private AiAssistantService service() {
        when(access.resolve(eq(principal), eq("branch-a"), eq(AiModels.Intent.UNSUPPORTED))).thenReturn(scope);
        when(conversations.resolveId(any(), eq(scope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", scope)).thenReturn(List.of(new HistoryMessage("user", "Sales this month")));
        when(provider.model()).thenReturn("test-model");
        return new AiAssistantService(access, conversations, audit, limits, provider, gateway, new AppProperties.Ai());
    }

    @Test void validationHappensBeforeProviderAndDatabaseAccess() {
        var subject = service();
        assertEquals("validation_failed", assertThrows(ApiException.class, () -> subject.chat(principal, " ", null, "branch-a")).getCode());
        assertEquals("validation_failed", assertThrows(ApiException.class, () -> subject.chat(principal, "x".repeat(2001), null, "branch-a")).getCode());
        assertEquals("validation_failed", assertThrows(ApiException.class, () -> subject.chat(principal, "Sales", "bad/id", "branch-a")).getCode());
        verifyNoInteractions(provider, limits);
    }

    @Test void lowStocksQuestionUsesVerifiedQueryWithoutModelRounds() {
        var inventoryScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("inventory.stock.view"),
                Set.of("chatbot", "inventory"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_low_stock_products")
                .put("status", "SUCCESS").put("count", 1).put("returnedCount", 1).put("truncated", false);
        result.putArray("data").addObject().put("name", "Widget").put("quantityAvailable", 2).put("reorderLevel", 5);
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(inventoryScope);
        when(conversations.resolveId(any(), eq(inventoryScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", inventoryScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_low_stock_products"), isNull(), eq(inventoryScope))).thenReturn(result);
        var subject = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator);
        var answer = subject.chat(principal, "what are the low stocks products", null, "branch-a");
        assertEquals("get_low_stock_products", answer.source().tool());
        assertEquals(1, answer.data().path("count").asInt());
        assertTrue(answer.message().contains("1 tracked product"));
        verifyNoInteractions(orchestrator);
    }

    @Test void simpleRecordCountsUseAuthorizedAggregateWithoutModelRounds() {
        var hrScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("hr.employees.view"),
                Set.of("chatbot", "hr"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "aggregate_erp_data")
                .put("status", "SUCCESS").put("resource", "employees");
        result.putArray("data").addObject().put("value", 3);
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(hrScope);
        when(conversations.resolveId(any(), eq(hrScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", hrScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("aggregate_erp_data"), any(), eq(hrScope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "employeesla kiyk innwd", null, "branch-a");
        assertEquals("aggregate_erp_data", answer.source().tool());
        assertTrue(answer.message().contains("3 employees"));
        verify(dataGateway).executeStructured(eq("aggregate_erp_data"),
                argThat(args -> "employees".equals(args.path("resource").asText())
                        && "count".equals(args.path("metric").asText())), eq(hrScope));
        verifyNoInteractions(orchestrator);
    }

    @Test void simpleSupportTicketCountUsesAuthorizedAggregate() {
        var supportScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("support.view"),
                Set.of("chatbot"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "aggregate_erp_data")
                .put("status", "SUCCESS").put("resource", "support_tickets");
        result.putArray("data").addObject().put("value", 1);
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(supportScope);
        when(conversations.resolveId(any(), eq(supportScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", supportScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("aggregate_erp_data"), any(), eq(supportScope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "how many supports tickets", null, "branch-a");
        assertEquals("aggregate_erp_data", answer.source().tool());
        assertTrue(answer.message().contains("1 support ticket"));
        assertTrue(answer.message().contains("visible to you"));
        verify(dataGateway).executeStructured(eq("aggregate_erp_data"),
                argThat(args -> "support_tickets".equals(args.path("resource").asText())
                        && "count".equals(args.path("metric").asText())), eq(supportScope));
        verifyNoInteractions(orchestrator);
    }

    @Test void simplePosSalesQuestionUsesVerifiedReceiptTotalWithoutModelRounds() {
        var posScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("pos.view"),
                Set.of("chatbot", "pos"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_pos_sales_summary")
                .put("status", "SUCCESS").put("currency", "LKR").put("total", 140500).put("count", 2);
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(posScope);
        when(conversations.resolveId(any(), eq(posScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", posScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured("get_pos_sales_summary", null, posScope)).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "pos sales kiyd", null, "branch-a");
        assertEquals("get_pos_sales_summary", answer.source().tool());
        assertTrue(answer.message().contains("LKR 140500.00"));
        assertTrue(AiGroundingGuard.monetaryClaimsSupported(answer.message(), answer.data()));
        verifyNoInteractions(orchestrator);
    }

    @Test void simpleCountRoutingLeavesFilteredQuestionsForToolReasoning() {
        var resolver = new AiIntentResolver();
        assertEquals("employees", resolver.simpleCountResource("How many employees are there?"));
        assertEquals("suppliers", resolver.simpleCountResource("suppliersla kiyak innawada"));
        assertEquals("customers", resolver.simpleCountResource("Customer count"));
        assertNull(resolver.simpleCountResource("How many employees joined last month?"));
    }

    @Test void profitQuestionUsesPostedLedgerWithoutModelRounds() {
        var financialScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("finance.reports.view"),
                Set.of("chatbot", "finance"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_profit_loss")
                .put("status", "SUCCESS").put("currency", "LKR").put("revenue", 1500)
                .put("expenses", 0).put("profit", 1500);
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(financialScope);
        when(conversations.resolveId(any(), eq(financialScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", financialScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_profit_loss"), isNull(), eq(financialScope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "tell me total profit of the company", null, "branch-a");
        assertEquals("get_profit_loss", answer.source().tool());
        assertTrue(answer.message().contains("LKR 1500.00"));
        verifyNoInteractions(orchestrator);
    }

    @Test void outOfStockQuestionUsesProductLevelQuery() {
        var inventoryScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("inventory.stock.view", "products.view"),
                Set.of("chatbot", "inventory", "products"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_out_of_stock_products")
                .put("status", "SUCCESS").put("count", 3).put("returnedCount", 3).put("truncated", false);
        result.putArray("data");
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(inventoryScope);
        when(conversations.resolveId(any(), eq(inventoryScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", inventoryScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_out_of_stock_products"), isNull(), eq(inventoryScope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "how many products are out of stocks", null, "branch-a");
        assertEquals("get_out_of_stock_products", answer.source().tool());
        assertTrue(answer.message().contains("3 tracked products are out of stock"));
        verifyNoInteractions(orchestrator);
    }

    @Test void namedStockQuestionReturnsQuantityWithoutModelRounds() {
        var inventoryScope = new AccessContext("tenant-a", "user-a", "role-a", Set.of("inventory.stock.view", "products.view"),
                Set.of("chatbot", "inventory", "products"), List.of("branch-a"), "branch-a");
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_product_stock")
                .put("status", "SUCCESS").put("count", 1).put("returnedCount", 1).put("truncated", false);
        result.putArray("data").addObject().put("name", "Line Interactive UPS")
                .put("trackInventory", true).put("quantityAvailable", 18);
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(inventoryScope);
        when(conversations.resolveId(any(), eq(inventoryScope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", inventoryScope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_product_stock"), any(), eq(inventoryScope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "how many ups in the stock", null, "branch-a");
        assertEquals("get_product_stock", answer.source().tool());
        assertTrue(answer.message().contains("18 available"));
        verify(dataGateway).executeStructured(eq("get_product_stock"), argThat(args -> "ups".equals(args.path("search").asText())), eq(inventoryScope));
        verifyNoInteractions(orchestrator);
    }

    @Test void singlishCompanyNameQuestionUsesTenantRecord() {
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_current_company").put("status", "SUCCESS");
        result.putArray("data").addObject().put("name", "Quick Solutions");
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(scope);
        when(conversations.resolveId(any(), eq(scope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", scope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_current_company"), isNull(), eq(scope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "ape company name ek mokkd", null, "branch-a");
        assertEquals("get_current_company", answer.source().tool());
        assertTrue(answer.message().contains("Quick Solutions"));
        verifyNoInteractions(orchestrator);
    }

    @Test void singlishRoleQuestionUsesAssignedRoleInsteadOfCompanyData() {
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_current_role").put("status", "SUCCESS");
        result.putArray("data").addObject().put("name", "Administrator");
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(scope);
        when(conversations.resolveId(any(), eq(scope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", scope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_current_role"), isNull(), eq(scope))).thenReturn(result);
        var answer = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator).chat(principal, "mage role ek mokkd", null, "branch-a");
        assertEquals("get_current_role", answer.source().tool());
        assertTrue(answer.message().contains("Administrator"));
        verify(dataGateway, never()).executeStructured(eq("get_current_company"), any(), any());
        verifyNoInteractions(orchestrator);
    }

    @Test void singlishCompanyAddressQuestionsUseSavedProfile() {
        var dataGateway = mock(AiExecutionGateway.class);
        var orchestrator = mock(AiToolOrchestrator.class);
        var result = new ObjectMapper().createObjectNode().put("operation", "get_current_company_profile")
                .put("status", "SUCCESS").put("count", 1);
        result.putArray("data").addObject().put("address", "7 Main Street, Colombo, 00100, Sri Lanka");
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(scope);
        when(conversations.resolveId(any(), eq(scope))).thenReturn("conversation-a");
        when(conversations.history("conversation-a", scope)).thenReturn(List.of());
        when(provider.model()).thenReturn("test-model");
        when(dataGateway.executeStructured(eq("get_current_company_profile"), isNull(), eq(scope))).thenReturn(result);
        var subject = new AiAssistantService(access, conversations, audit, limits, provider, dataGateway,
                new AppProperties.Ai(), orchestrator);
        for (String question : List.of("company eke addrees ek mokkd", "company eke headquarters eke addrees ek mokkd")) {
            var answer = subject.chat(principal, question, null, "branch-a");
            assertEquals("get_current_company_profile", answer.source().tool());
            assertTrue(answer.message().contains("7 Main Street"));
        }
        verifyNoInteractions(orchestrator);
    }

    @Test void followupUsesAuthorizedHistoryAndDoesNotInventData() {
        when(provider.understand(eq("What about last month?"), anyList())).thenReturn(
                new AiRequestUnderstanding("Compare last month sales", List.of("sales"), true, false, false, false, "", "monthly_sales", true));
        var answer = service().chat(principal, "What about last month?", "conversation-a", "branch-a");
        assertTrue(answer.message().contains("cannot retrieve"));
        assertEquals("capability_unavailable", answer.source().tool());
        verify(provider).understand(eq("What about last month?"), eq(List.of(new HistoryMessage("user", "Sales this month"))));
        verify(provider, never()).explain(anyString(), anyList());
    }

    @Test void actionsNeverReachBusinessExecution() {
        when(provider.understand(anyString(), anyList())).thenReturn(
                new AiRequestUnderstanding("Approve invoice", List.of("invoice"), false, false, true, false, "", "approve", false));
        var answer = service().chat(principal, "Approve invoice", null, "branch-a");
        assertTrue(answer.message().contains("cannot create"));
        verify(provider, never()).explain(anyString(), anyList());
    }

    @Test void rateLimitStopsProvider() {
        doThrow(ApiException.tooManyRequests("limit")).when(limits).acquire(scope);
        assertEquals(429, assertThrows(ApiException.class, () -> service().chat(principal, "Sales", null, "branch-a")).getStatus());
        verify(provider, never()).understand(anyString(), anyList());
    }

    @Test void fingerprintChangesWithBranchAndPermission() {
        String original = AiConversationRepository.fingerprint(scope);
        assertNotEquals(original, AiConversationRepository.fingerprint(new AccessContext("tenant-a", "user-a", "role-a", Set.of(),
                Set.of("chatbot", "sales"), List.of("branch-a"), "branch-a")));
        assertNotEquals(original, AiConversationRepository.fingerprint(new AccessContext("tenant-a", "user-a", "role-a", Set.of("sales.view"),
                Set.of("chatbot", "sales"), List.of("branch-a"), null)));
    }

    @Test void missingProviderKeyHasExplicitError() {
        GeminiClient client = new GeminiClient(new ObjectMapper(), "", "gemini-3.5-flash-lite");
        assertEquals("ai_configuration_error", assertThrows(ApiException.class,
                () -> client.understand("Sales", List.of())).getCode());
    }

    @Test void providerFailureDoesNotPersistAConversation() {
        when(provider.understand(anyString(), anyList())).thenThrow(
                ApiException.serviceUnavailable("ai_provider_timeout", "Timed out"));
        assertEquals("ai_provider_timeout", assertThrows(ApiException.class,
                () -> service().chat(principal, "Sales", null, "branch-a")).getCode());
        verify(conversations, never()).appendExchange(anyString(), any(), anyString(), anyString(), any());
    }

    @Test void revokedAccessBeforeResponseCannotPersistOrReturnAssistantData() {
        var subject = service();
        var revoked = new AccessContext(scope.tenantId(), scope.userId(), scope.roleId(), Set.of(),
                scope.enabledModules(), scope.allowedBranchIds(), scope.branchId());
        when(access.resolve(principal, "branch-a", AiModels.Intent.UNSUPPORTED)).thenReturn(scope, revoked);
        when(provider.understand(anyString(), anyList())).thenReturn(
                new AiRequestUnderstanding("Explain", List.of(), false, true, false, false, "", "", false));
        when(provider.explain(anyString(), anyList())).thenReturn("Sensitive answer");
        assertEquals("conversation_scope_changed", assertThrows(ApiException.class,
                () -> subject.chat(principal, "Explain", null, "branch-a")).getCode());
        verify(conversations, never()).appendExchange(anyString(), any(), anyString(), anyString(), any());
    }
}
