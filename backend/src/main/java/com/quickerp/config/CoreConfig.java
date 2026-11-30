package com.quickerp.config;

import com.quickerp.ai.AiAccessService;
import com.quickerp.ai.AiAssistantService;
import com.quickerp.ai.AiAuditRepository;
import com.quickerp.ai.AiConversationRepository;
import com.quickerp.ai.AiExecutionGateway;
import com.quickerp.ai.AiRateLimitService;
import com.quickerp.ai.AiToolOrchestrator;
import com.quickerp.ai.tools.AiToolRegistry;
import com.quickerp.ai.tools.AiToolDispatcher;
import com.quickerp.ai.platform.PlatformAiTools;
import com.quickerp.ai.mcp.QuickErpMcpClient;
import com.quickerp.ai.data.ErpDataGateway;
import com.quickerp.ai.data.ErpKnowledgeService;
import com.quickerp.ai.data.ErpQueryEngine;
import com.quickerp.ai.GeminiClient;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.quickerp.core.AccessPolicy;
import com.quickerp.core.AccessRules;
import com.quickerp.core.CollectionRule;
import com.quickerp.core.AuthService;
import com.quickerp.core.CoreSettings;
import com.quickerp.core.Db;
import com.quickerp.core.DeliveryNotePdfService;
import com.quickerp.core.CreditNotePdfService;
import com.quickerp.core.FileStore;
import com.quickerp.core.Mailer;
import com.quickerp.core.MfaService;
import com.quickerp.core.PasswordResetService;
import com.quickerp.core.PasswordHasher;
import com.quickerp.core.ProvisioningService;
import com.quickerp.core.QuotationDeliveryService;
import com.quickerp.core.RfqWorkflowService;
import com.quickerp.core.SeedService;
import com.quickerp.core.SalesOrderPdfService;
import com.quickerp.core.SalesInvoicePdfService;
import com.quickerp.core.StateStore;
import com.quickerp.core.TokenService;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import jakarta.mail.MessagingException;
import javax.sql.DataSource;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.ApplicationRunner;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.io.ClassPathResource;
import org.springframework.core.env.Environment;
import org.springframework.mail.javamail.JavaMailSender;
import org.springframework.mail.javamail.MimeMessageHelper;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;

/** Wires the framework-independent core services. */
@Configuration
public class CoreConfig {

    private static final Logger log = LoggerFactory.getLogger(CoreConfig.class);

    @Bean
    public Db db(DataSource dataSource) {
        return new Db(dataSource);
    }

    @Bean
    public PasswordHasher passwordHasher() {
        BCryptPasswordEncoder encoder = new BCryptPasswordEncoder(10);
        return new PasswordHasher() {
            @Override
            public String hash(String rawPassword) {
                return encoder.encode(rawPassword);
            }

            @Override
            public boolean matches(String rawPassword, String hash) {
                if (rawPassword == null || hash == null || hash.isBlank()) return false;
                return encoder.matches(rawPassword, hash);
            }
        };
    }

    @Bean
    public CoreSettings coreSettings(AppProperties properties, @Value("${spring.datasource.password:}") String databasePassword) {
        List<String> problems = ProductionGuard.problems(properties, databasePassword);
        if (!problems.isEmpty()) {
            problems.forEach(problem -> log.error("Unsafe production setting: {}", problem));
            throw new IllegalStateException("Quick ERP will not start in production with unsafe settings:\n - " + String.join("\n - ", problems));
        }
        String secret = properties.getJwt().getSecret();
        if (secret == null || secret.isBlank()) {
            byte[] random = new byte[48];
            new SecureRandom().nextBytes(random);
            secret = Base64.getEncoder().encodeToString(random);
            log.warn("JWT_SECRET is not set. A random secret is used, so everyone must sign in again after each restart. "
                    + "Set JWT_SECRET (at least 32 characters) in production.");
        } else if (secret.getBytes(StandardCharsets.UTF_8).length < 32) {
            throw new IllegalStateException("JWT_SECRET must be at least 32 characters long.");
        }
        return new CoreSettings(
                secret,
                properties.getJwt().getTtlHours(),
                properties.getUsers().getInitialPassword(),
                properties.getSecurity().getMaxLoginFailures(),
                properties.getSecurity().getLockMinutes(),
                properties.getState().getMaxRecordBytes(),
                properties.getState().getMaxBatchChanges(),
                properties.getState().isHistoryEnabled(),
                clean(properties.getState().getSharedCollections()),
                clean(properties.getPublicShop().getReadableCollections()),
                clean(properties.getPublicShop().getWritableCollections()),
                properties.getPublicShop().getWritesPerMinute(),
                List.copyOf(clean(properties.getProvision().getCopyCollections())),
                properties.getMail().getPasswordResetUrl(),
                properties.getFiles().getMaxBytes());
    }

    private static Set<String> clean(List<String> values) {
        Set<String> result = new LinkedHashSet<>();
        if (values != null) values.stream().filter(value -> value != null && !value.isBlank()).map(String::trim).forEach(result::add);
        return Set.copyOf(result);
    }

    @Bean
    public TokenService tokenService(CoreSettings settings, ObjectMapper mapper) {
        return new TokenService(settings.jwtSecret(), settings.tokenTtlHours(), mapper);
    }

    @Bean
    public AccessRules accessRules(ObjectMapper mapper) {
        return new AccessRules(mapper);
    }

    /** Who may read and write each collection (app.access in application.yml). */
    @Bean
    public AccessPolicy accessPolicy(AppProperties properties) {
        List<CollectionRule> rules = properties.getAccess().getRules().stream()
                .map(rule -> new CollectionRule(rule.getCollection(), rule.getRead(), rule.getWrite(), rule.isAppendOnly(),
                        rule.getRedactFields(), rule.getRedactUnless(), rule.isPlatformOnly()))
                .toList();
        AccessPolicy policy = new AccessPolicy(rules, clean(properties.getAccess().getServerSeededCollections()),
                clean(properties.getAccess().getDefaultCreatableCollections()));
        log.info("Loaded {} collection access rules.", rules.size());
        return policy;
    }

    @Bean
    public MfaService mfaService(Db db, ObjectMapper mapper, AccessRules access) {
        return new MfaService(db, mapper, access);
    }

    @Bean
    public AuthService authService(Db db, ObjectMapper mapper, PasswordHasher hasher, TokenService tokens, AccessRules access,
                                   CoreSettings settings, MfaService mfaService, ObjectProvider<com.quickerp.core.MaintenanceService> maintenanceServiceProvider) {
        return new AuthService(db, mapper, hasher, tokens, access, settings, mfaService, maintenanceServiceProvider.getIfAvailable());
    }

    /** Sends email through the configured SMTP server (spring.mail.*); without one, the message is written to the log. */
    @Bean
    public Mailer mailer(ObjectProvider<JavaMailSender> senders, AppProperties properties, Environment environment) {
        return new Mailer() {
            private JavaMailSender sender() {
                return senders.getIfAvailable();
            }

            @Override
            public boolean configured() {
                String host = environment.getProperty("spring.mail.host", "");
                return sender() != null && !host.isBlank();
            }

            @Override
            public void send(String to, String subject, String body) {
                send(to, subject, body, Mailer.Sender.PLATFORM);
            }

            /** The platform address (MAIL_FROM) with the sender's display name, and Reply-To when given. */
            private void applySender(MimeMessageHelper helper, Mailer.Sender from) throws MessagingException {
                Mailer.Sender who = from == null ? Mailer.Sender.PLATFORM : from;
                try {
                    helper.setFrom(properties.getMail().getFrom(), who.displayName());
                } catch (java.io.UnsupportedEncodingException error) {
                    helper.setFrom(properties.getMail().getFrom());
                }
                if (who.replyTo() != null) helper.setReplyTo(who.replyTo());
            }

            @Override
            public void send(String to, String subject, String body, Mailer.Sender from) {
                JavaMailSender sender = sender();
                if (!configured() || sender == null) {
                    if (properties.isProduction()) {
                        // Never write message bodies (they can contain password reset links) to production logs.
                        log.error("Email is not configured (set SPRING_MAIL_HOST). The message \"{}\" to {} was not sent.", subject, to);
                    } else {
                        log.warn("Email is not configured (set SPRING_MAIL_HOST). Message for {} - {}:\n{}", to, subject, body);
                    }
                    return;
                }
                try {
                    var message = sender.createMimeMessage();
                    MimeMessageHelper helper = new MimeMessageHelper(message, false, StandardCharsets.UTF_8.name());
                    applySender(helper, from);
                    helper.setTo(to);
                    helper.setSubject(subject);
                    helper.setText(body, false);
                    sender.send(message);
                } catch (MessagingException error) {
                    throw new IllegalStateException("The email could not be prepared.", error);
                }
            }

            @Override
            public void sendWithAttachment(String to, String subject, String body, String attachmentName,
                                           String attachmentContentType, byte[] attachment) {
                sendWithAttachment(to, subject, body, attachmentName, attachmentContentType, attachment, Mailer.Sender.PLATFORM);
            }

            @Override
            public void sendWithAttachment(String to, String subject, String body, String attachmentName,
                                           String attachmentContentType, byte[] attachment, Mailer.Sender from) {
                JavaMailSender sender = sender();
                if (!configured() || sender == null) {
                    throw new IllegalStateException("Email is not configured. Set SPRING_MAIL_HOST and SMTP credentials.");
                }
                try {
                    var message = sender.createMimeMessage();
                    MimeMessageHelper helper = new MimeMessageHelper(message, true, StandardCharsets.UTF_8.name());
                    applySender(helper, from);
                    helper.setTo(to);
                    helper.setSubject(subject);
                    helper.setText(body, false);
                    helper.addAttachment(attachmentName, new ByteArrayResource(attachment), attachmentContentType);
                    sender.send(message);
                } catch (MessagingException | RuntimeException error) {
                    log.error("Could not deliver email attachment to {}", to, error);
                    throw new IllegalStateException("The quotation email could not be delivered.", error);
                }
            }
        };
    }

    @Bean
    public PasswordResetService passwordResetService(Db db, PasswordHasher hasher, Mailer mailer, CoreSettings settings) {
        return new PasswordResetService(db, hasher, mailer, settings);
    }

    @Bean
    public QuotationDeliveryService quotationDeliveryService(Db db, ObjectMapper mapper, AccessRules access, Mailer mailer) {
        return new QuotationDeliveryService(db, mapper, access, mailer);
    }

    @Bean
    public RfqWorkflowService rfqWorkflowService(Db db, ObjectMapper mapper, AccessRules access, Mailer mailer,
                                                 AppProperties properties) {
        return new RfqWorkflowService(db, mapper, access, mailer, properties.getMail().getSupplierRfqUrl());
    }

    @Bean
    public SalesOrderPdfService salesOrderPdfService(Db db, ObjectMapper mapper, AccessRules access) {
        return new SalesOrderPdfService(db, mapper, access);
    }

    @Bean
    public DeliveryNotePdfService deliveryNotePdfService(Db db, ObjectMapper mapper, AccessRules access) {
        return new DeliveryNotePdfService(db, mapper, access);
    }

    @Bean
    public SalesInvoicePdfService salesInvoicePdfService(Db db, ObjectMapper mapper, AccessRules access, Mailer mailer) {
        return new SalesInvoicePdfService(db, mapper, access, mailer);
    }

    @Bean
    public CreditNotePdfService creditNotePdfService(Db db, ObjectMapper mapper, AccessRules access) {
        return new CreditNotePdfService(db, mapper, access);
    }

    @Bean
    public FileStore fileStore(Db db, CoreSettings settings) {
        return new FileStore(db, settings.maxFileBytes());
    }

    @Bean
    public StateStore stateStore(Db db, ObjectMapper mapper, CoreSettings settings, PasswordHasher hasher, AccessRules access,
                                 AccessPolicy accessPolicy) {
        return new StateStore(db, mapper, settings, hasher, access, accessPolicy);
    }

    @Bean
    public ErpDataGateway erpDataGateway(Db db, ObjectMapper mapper, AppProperties properties) {
        return new ErpDataGateway(new ErpQueryEngine(db, mapper, properties.getAi()), new ErpKnowledgeService(mapper), mapper);
    }
    @Bean public AiAccessService aiAccessService(Db db, ObjectMapper mapper, AccessRules rules, AppProperties properties) {
        return new AiAccessService(db, mapper, rules, properties.getAi().isEnabled());
    }
    @Bean public AiToolRegistry aiToolRegistry(ErpDataGateway gateway, ObjectMapper mapper) {
        return new AiToolRegistry(gateway, mapper);
    }
    @Bean public PlatformAiTools platformAiTools(Db db, ObjectMapper mapper) {
        return new PlatformAiTools(db, mapper);
    }
    @Bean public AiToolDispatcher aiToolDispatcher(AiToolRegistry registry, ErpDataGateway gateway,
                                                   AiAccessService access, AuthService auth, PlatformAiTools platform) {
        return new AiToolDispatcher(registry, gateway, access, auth, platform);
    }
    @Bean public QuickErpMcpClient quickErpMcpClient(AppProperties properties, ObjectMapper mapper, AiToolRegistry registry) {
        return new QuickErpMcpClient(properties.getAi(), mapper, registry);
    }

    @Bean
    public AiAssistantService aiAssistantService(Db db, ObjectMapper mapper, AiAccessService access, AppProperties properties,
                                                  ErpDataGateway dataGateway, AiToolRegistry registry, AiToolDispatcher dispatcher,
                                                  QuickErpMcpClient mcpClient) {
        AiConversationRepository conversations = new AiConversationRepository(db, mapper, properties.getAi().getMaxHistoryMessages());
        AiAuditRepository audit = new AiAuditRepository(db);
        GeminiClient gemini = new GeminiClient(mapper, properties.getAi().getGeminiApiKey(), properties.getAi().getGeminiModel(),
                properties.getAi().getProviderTimeoutSeconds(), properties.getAi().getMaxOutputTokens());
        AiToolOrchestrator orchestrator = new AiToolOrchestrator(gemini, registry,
                dispatcher, mcpClient, mapper, properties.getAi());
        return new AiAssistantService(access, conversations, audit, new AiRateLimitService(db, properties.getAi()),
                gemini, dataGateway, properties.getAi(), orchestrator);
    }

    @Bean
    public ProvisioningService provisioningService(Db db, ObjectMapper mapper, PasswordHasher hasher, CoreSettings settings) {
        return new ProvisioningService(db, mapper, hasher, settings);
    }

    @Bean
    public SeedService seedService(Db db, ObjectMapper mapper, PasswordHasher hasher) {
        return new SeedService(db, mapper, hasher);
    }

    /** Creates the starter tenant, its users and its data the first time the application starts on an empty database. */
    @Bean
    public ApplicationRunner starterDataRunner(AppProperties properties, SeedService seedService) {
        return arguments -> {
            if (!properties.getSeed().isEnabled()) return;
            ClassPathResource starter = new ClassPathResource("seed/starter-data.json");
            try (InputStream accounts = new ClassPathResource("seed/seed-data.json").getInputStream();
                 InputStream data = starter.exists() ? starter.getInputStream() : null) {
                SeedService.Result result = seedService.seedIfEmpty(accounts, data, properties.getSeed().getDefaultPassword(),
                        properties.getSeed().isDemoData(), properties.getProvision().getCopyCollections());
                if (result.users() > 0) {
                    log.warn("Created {} starter users (for example admin@quickerp.test and superadmin@quickerp.test) and {} starter "
                            + "collections ({} data). Change the starter passwords before going live.", result.users(), result.collections(),
                            properties.getSeed().isDemoData() ? "demo" : "configuration only");
                }
            }
        };
    }
}
