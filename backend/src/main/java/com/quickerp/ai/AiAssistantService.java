package com.quickerp.ai;

import com.fasterxml.jackson.databind.node.NullNode;
import com.quickerp.config.AppProperties;
import com.quickerp.core.ApiException;
import com.quickerp.core.Principal;
import java.time.Instant;
import java.util.List;
import java.util.Set;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import static com.quickerp.ai.AiModels.ChatResponse;
import static com.quickerp.ai.AiModels.Source;
import static com.quickerp.ai.AiModels.Intent;

/** Validates, scopes, interprets, executes, persists and audits one AI turn. */
public final class AiAssistantService {
    private static final Logger LOG = LoggerFactory.getLogger(AiAssistantService.class);
    private final AiAccessService access;
    private final AiConversationRepository conversations;
    private final AiAuditRepository audit;
    private final AiRateLimitService rateLimit;
    private final AiProvider provider;
    private final AiExecutionGateway gateway;
    private final AiToolOrchestrator toolOrchestrator;
    private final int maxInput;

    public AiAssistantService(AiAccessService access, AiConversationRepository conversations,
            AiAuditRepository audit, AiRateLimitService rateLimit, AiProvider provider,
            AiExecutionGateway gateway, AppProperties.Ai config) {
        this(access, conversations, audit, rateLimit, provider, gateway, config, null);
    }
    public AiAssistantService(AiAccessService access, AiConversationRepository conversations,
            AiAuditRepository audit, AiRateLimitService rateLimit, AiProvider provider,
            AiExecutionGateway gateway, AppProperties.Ai config, AiToolOrchestrator toolOrchestrator) {
        this.access = access; this.conversations = conversations; this.audit = audit;
        this.rateLimit = rateLimit; this.provider = provider; this.gateway = gateway;
        this.toolOrchestrator = toolOrchestrator;
        this.maxInput = Math.max(1, Math.min(config.getMaxInputCharacters(), 10000));
    }

    public ChatResponse chat(Principal principal, String message, String requestedConversationId, String currentBranchId) {
        return chat(principal, message, requestedConversationId, currentBranchId, null);
    }
    public ChatResponse chat(Principal principal, String message, String requestedConversationId, String currentBranchId,
                             String bearer) {
        String question = message == null ? "" : message.trim();
        if (question.isBlank()) throw ApiException.validation("message", "Enter a question for the AI assistant.");
        if (question.length() > maxInput) throw ApiException.validation("message", "The question is too long.");
        if (requestedConversationId != null && !requestedConversationId.isBlank()
                && !AiConversationRepository.validId(requestedConversationId.trim()))
            throw ApiException.validation("conversationId", "Invalid conversation ID.");
        if (currentBranchId != null && currentBranchId.length() > 100)
            throw ApiException.validation("currentBranchId", "Invalid branch ID.");

        long started = System.nanoTime();
        String requestId = UUID.randomUUID().toString();
        AiModels.AccessContext scope;
        try {
            scope = access.resolve(principal, currentBranchId, Intent.UNSUPPORTED);
            LOG.info("AI request requestId={} audience={} scope={} outcome=authorized", requestId,
                    "platform".equals(scope.tenantId()) ? "platform" : "tenant", scope.tenantId());
        } catch (ApiException denied) {
            if (principal != null) {
                var deniedScope = new AiModels.AccessContext(principal.scopeTenant(), principal.userId(), principal.roleId(),
                        Set.of(), Set.of(), List.of(), null);
                audit.record(null, deniedScope, "access", provider.model(), "denied", denied.getCode(),
                        elapsed(started), question.length(), 0);
            }
            throw denied;
        }
        String conversationId = null;
        String operation = "interpret";
        int outputLength = 0;
        int inputTokens = 0, outputTokens = 0, toolCalls = 0;
        boolean auditAttempted = false;
        try {
            rateLimit.acquire(scope);
            conversationId = conversations.resolveId(requestedConversationId, scope);
            List<AiModels.HistoryMessage> history = conversations.history(conversationId, scope);
            String answer;
            com.fasterxml.jackson.databind.JsonNode data = NullNode.instance;
            String normalized = question.toLowerCase(java.util.Locale.ROOT);
            boolean outOfStock = normalized.matches(".*\\b(out[ -]of[ -]stocks?|zero stock|no stock)\\b.*");
            boolean lowStock = new AiIntentResolver().resolve(question) == Intent.LOW_STOCK;
            boolean definitionQuestion = normalized.matches("^\\s*(what (is|does)|how (does|do)|why|explain|define)\\b.*");
            String stockProduct = requestedStockProduct(question);
            String countResource = new AiIntentResolver().simpleCountResource(question);
            boolean simplePosSales = new AiIntentResolver().isSimplePosSalesQuestion(question);
            String companyProfileField = new AiIntentResolver().currentCompanyProfileField(question);
            boolean profitDefinition = normalized.matches("^(?:what is|explain|define)\\s+(?:a\\s+)?(?:profit|net income|net earnings)(?:\\s+mean)?[?.!]*$");
            if (toolOrchestrator != null && !"platform".equals(scope.tenantId()) && simplePosSales) {
                operation = "get_pos_sales_summary";
                data = gateway.executeStructured(operation, null, scope);
                String currency = data.path("currency").asText("");
                String total = data.path("total").decimalValue().setScale(2, java.math.RoundingMode.HALF_UP).toPlainString();
                answer = "Saved POS sales in your current branch across all dates total "
                        + (currency.isBlank() ? "" : currency + " ") + total + ".";
            } else if (toolOrchestrator != null && !"platform".equals(scope.tenantId()) && countResource != null) {
                operation = "aggregate_erp_data";
                data = gateway.executeStructured(operation,
                        com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode()
                                .put("resource", countResource).put("metric", "count"), scope);
                long count = data.path("data").path(0).path("value").asLong(0);
                String label = countResource.equals("support_tickets") ? "support tickets" : countResource;
                answer = "There " + (count == 1 ? "is " : "are ") + count + " "
                        + (count == 1 ? label.replaceFirst("s$", "") : label)
                        + (countResource.equals("support_tickets") ? " visible to you."
                            : " in your permitted " + (scope.branchId() == null ? "branches" : "branch") + ".");
            } else if (toolOrchestrator != null && !"platform".equals(scope.tenantId())
                    && new AiIntentResolver().isUnfilteredProfitQuestion(question) && !profitDefinition) {
                operation = "get_profit_loss";
                data = gateway.executeStructured(operation, null, scope);
                String currency = data.path("currency").asText("LKR");
                String profit = data.path("profit").decimalValue().setScale(2, java.math.RoundingMode.HALF_UP).toPlainString();
                String revenue = data.path("revenue").decimalValue().setScale(2, java.math.RoundingMode.HALF_UP).toPlainString();
                String expenses = data.path("expenses").decimalValue().setScale(2, java.math.RoundingMode.HALF_UP).toPlainString();
                answer = "Posted profit / loss across your permitted branches for all dates is " + currency + " " + profit
                        + " (revenue " + currency + " " + revenue + " minus costs and expenses " + currency + " " + expenses + ").";
            } else if (toolOrchestrator != null && !"platform".equals(scope.tenantId())
                    && new AiIntentResolver().isCurrentRoleQuestion(question)) {
                operation = "get_current_role";
                data = gateway.executeStructured(operation, null, scope);
                String roleName = data.path("data").path(0).path("name").asText("");
                boolean singlish = normalized.matches(".*\\b(mage|ape|oyage|mokakda|mokkda|mokkd)\\b.*");
                answer = roleName.isBlank() ? "I could not verify your assigned role."
                        : singlish ? "Oyage role eka " + roleName + "." : "Your assigned role is " + roleName + ".";
            } else if (toolOrchestrator != null && !"platform".equals(scope.tenantId())
                    && new AiIntentResolver().isCurrentCompanyNameQuestion(question)) {
                operation = "get_current_company";
                data = gateway.executeStructured(operation, null, scope);
                String name = data.path("data").path(0).path("name").asText("");
                boolean singlish = normalized.matches(".*\\b(ape|mage|oyage|mokakda|mokkda|mokkd)\\b.*");
                answer = name.isBlank() ? "I could not verify your company name from the tenant record."
                        : singlish ? "Ape company name eka " + name + "." : "Your company name is " + name + ".";
            } else if (toolOrchestrator != null && !"platform".equals(scope.tenantId()) && companyProfileField != null) {
                operation = "get_current_company_profile";
                data = gateway.executeStructured(operation, null, scope);
                String value = data.path("data").path(0).path(companyProfileField).asText("");
                String label = companyProfileField.equals("postalCode") ? "postal code"
                        : companyProfileField.equals("registrationNumber") ? "registration number"
                        : companyProfileField.equals("taxNumber") ? "tax number"
                        : companyProfileField.equals("legalName") ? "legal name" : companyProfileField;
                boolean singlish = normalized.matches(".*\\b(ape|mage|oyage|mokakda|mokkda|mokkd)\\b.*");
                answer = value.isBlank() ? "I could not verify the company " + label + " in the saved Company Profile."
                        : singlish ? "Ape company eke " + label + " eka " + value + "."
                        : "Your company's " + label + " is " + value + ".";
            } else if (toolOrchestrator != null && (outOfStock || lowStock) && !definitionQuestion) {
                operation = outOfStock ? "get_out_of_stock_products" : "get_low_stock_products";
                data = gateway.executeStructured(operation, null, scope);
                long count = data.path("count").asLong();
                String label = outOfStock ? "out of stock" : "low or out of stock";
                answer = count == 0 ? "No tracked products are " + label + " in your permitted branch."
                        : count + " tracked product" + (count == 1 ? " is" : "s are")
                        + " " + label + " in your permitted branch."
                        + (data.path("truncated").asBoolean() ? " Showing the first " + data.path("returnedCount").asInt() + "." : "");
            } else if (toolOrchestrator != null && stockProduct != null) {
                operation = "get_product_stock";
                data = gateway.executeStructured(operation,
                        com.fasterxml.jackson.databind.node.JsonNodeFactory.instance.objectNode().put("search", stockProduct), scope);
                long count = data.path("count").asLong();
                if (count == 0) answer = "No permitted product matches \"" + stockProduct + "\".";
                else if (count > 1) answer = "Found " + count + " matching products. Their current branch stock is shown below."
                        + (data.path("truncated").asBoolean() ? " Showing the first " + data.path("returnedCount").asInt() + "." : "");
                else {
                    var item = data.path("data").get(0);
                    answer = !item.path("trackInventory").asBoolean()
                            ? item.path("name").asText() + " is not inventory-tracked."
                            : item.path("name").asText() + " has " + item.path("quantityAvailable").asText()
                            + " available in your permitted branch.";
                }
            } else if (toolOrchestrator != null) {
                var result = toolOrchestrator.answer(question, history, scope, bearer, principal, requestId);
                operation = result.operation(); answer = result.text(); data = result.data();
                inputTokens = result.inputTokens(); outputTokens = result.outputTokens(); toolCalls = result.calls();
            } else {
            AiRequestUnderstanding request = provider.understand(question, history);
            if (request.action()) {
                operation = "action_unavailable";
                answer = "I cannot create, change, approve, post, or delete ERP records through AI yet.";
            } else if (request.clarification()) {
                operation = "clarification";
                answer = request.clarificationQuestion().isBlank() ? "What would you like to know about that?" : request.clarificationQuestion();
            } else if (request.needsData() || request.needsAdditionalCapability()) {
                var result = gateway.execute(request, scope);
                operation = result.operation(); answer = result.answer(); data = result.data();
            } else {
                operation = "explanation";
                answer = provider.explain(question, history);
            }
            }
            if (answer == null || answer.isBlank() || answer.length() > 12000)
                throw ApiException.serviceUnavailable("ai_provider_invalid_response", "The AI provider returned an invalid response.");
            if (!AiGroundingGuard.monetaryClaimsSupported(answer, data)) {
                answer = "I could not verify a monetary figure in the response. Review the verified ERP result below.";
                operation = "grounding_guard";
            }
            if (!scope.equals(access.resolve(principal, currentBranchId, Intent.UNSUPPORTED)))
                throw new ApiException(409, "conversation_scope_changed", "Your AI access changed. Start a new conversation.");
            outputLength = answer.length();
            conversations.appendExchange(conversationId, scope, question, answer, data);
            auditAttempted = true;
            String resultStatus = data.path("status").asText("SUCCESS");
            audit.record(conversationId, scope, operation, provider.model(),
                    "ERROR".equals(resultStatus) ? "error"
                            : "PARTIAL".equals(resultStatus) || "tool_limit".equals(operation) ? "partial" : "success",
                    "ERROR".equals(resultStatus) ? data.path("code").asText("ai_tool_failed") : null,
                    elapsed(started), question.length(), outputLength,
                    inputTokens, outputTokens, toolCalls);
            LOG.info("AI request requestId={} outcome={} operation={} toolCalls={} durationMs={}",
                    requestId, data.path("status").asText("SUCCESS"), operation, toolCalls, elapsed(started));
            return new ChatResponse(answer, conversationId, data, new Source("assistant", operation, Instant.now()));
        } catch (ApiException error) {
            LOG.info("AI request requestId={} outcome=error code={} durationMs={}", requestId, error.getCode(), elapsed(started));
            if (!auditAttempted) audit.record(conversationId, scope, operation, provider.model(), "error", error.getCode(), elapsed(started), question.length(), outputLength,
                    inputTokens, outputTokens, toolCalls);
            throw error;
        } catch (RuntimeException error) {
            LOG.error("AI request requestId={} outcome=internal_error durationMs={}", requestId, elapsed(started));
            if (!auditAttempted) audit.record(conversationId, scope, operation, provider.model(), "error", "ai_internal_error", elapsed(started), question.length(), outputLength,
                    inputTokens, outputTokens, toolCalls);
            throw ApiException.serviceUnavailable("ai_internal_error", "The AI assistant is temporarily unavailable. Try again.");
        }
    }

    public void clear(Principal principal, String conversationId, String currentBranchId) {
        var scope = access.resolve(principal, currentBranchId, Intent.UNSUPPORTED);
        conversations.clear(conversationId, scope);
    }
    public String createConversation(Principal principal, String currentBranchId) {
        return conversations.create(access.resolve(principal, currentBranchId, Intent.UNSUPPORTED));
    }
    public List<AiModels.ConversationSummary> listConversations(Principal principal, String currentBranchId, int limit, int offset) {
        return conversations.list(access.resolve(principal, currentBranchId, Intent.UNSUPPORTED), limit, offset);
    }
    public AiModels.ConversationDetail conversation(Principal principal, String currentBranchId, String id, int limit) {
        return conversation(principal, currentBranchId, id, limit, null);
    }
    public AiModels.ConversationDetail conversation(Principal principal, String currentBranchId, String id, int limit, Long beforeId) {
        return conversations.detail(id, access.resolve(principal, currentBranchId, Intent.UNSUPPORTED), limit, beforeId);
    }
    private static long elapsed(long started) { return (System.nanoTime() - started) / 1_000_000; }

    private static String requestedStockProduct(String question) {
        String text = question.toLowerCase(java.util.Locale.ROOT).trim().replaceAll("[?!.]+$", "").trim();
        String[] patterns = {
                "^how (?:many|much) (.+?) (?:are )?in (?:the )?stock$",
                "^how (?:many|much) (?:units? of )?(.+?) (?:do we have|are available)(?: in stock)?$",
                "^(?:what is|what's|show me|tell me) (?:the )?(?:available )?stock (?:of|for) (.+)$",
                "^stock (?:of|for) (.+)$"
        };
        for (String pattern : patterns) {
            var match = java.util.regex.Pattern.compile(pattern).matcher(text);
            if (!match.matches()) continue;
            String term = match.group(1).replaceFirst("^(?:units? of|products? of|items? of) ", "")
                    .replaceFirst(" (?:units?|products?|items?)$", "").trim();
            if (!term.isBlank() && term.length() <= 100) return term;
        }
        return null;
    }
}
