package com.quickerp.core;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.node.ObjectNode;
import java.sql.Connection;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Timestamp;
import java.time.Instant;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Locale;
import java.util.ArrayList;
import java.util.List;
import java.util.UUID;

/** Sign-in, token validation and password management. */
public final class AuthService {

    /** When mfaRequired is true, token is null and challenge must be sent to verifyMfaLogin with a code. */
    public record LoginResult(String token, Instant expiresAt, JsonNode user, JsonNode tenant, boolean mfaRequired, String challenge) {
    }

    public record Identity(JsonNode user, JsonNode tenant) {
    }

    public record LoginActivity(String id, String tenantId, String userId, String userName, String userEmail,
                                String device, String browser, String ipAddress, String location,
                                Instant loginAt, Instant lastActivityAt, String status, boolean isCurrent) {
    }

    private static final int MIN_PASSWORD = 8;
    private static final int MAX_PASSWORD = 128;

    private final Db db;
    private final ObjectMapper mapper;
    private final PasswordHasher hasher;
    private final TokenService tokens;
    private final AccessRules access;
    private final CoreSettings settings;
    private final MfaService mfa;
    private final MaintenanceService maintenanceService;
    private final RateLimiter loginAttempts = new RateLimiter(20, 15 * 60_000L);
    private final String dummyHash;

    public AuthService(Db db, ObjectMapper mapper, PasswordHasher hasher, TokenService tokens, AccessRules access, CoreSettings settings,
                       MfaService mfa) {
        this(db, mapper, hasher, tokens, access, settings, mfa, null);
    }

    public AuthService(Db db, ObjectMapper mapper, PasswordHasher hasher, TokenService tokens, AccessRules access, CoreSettings settings,
                       MfaService mfa, MaintenanceService maintenanceService) {
        this.db = db;
        this.mapper = mapper;
        this.hasher = hasher;
        this.tokens = tokens;
        this.access = access;
        this.settings = settings;
        this.mfa = mfa;
        this.maintenanceService = maintenanceService;
        this.dummyHash = hasher.hash("quick-erp-timing-protection");
    }

    private record UserRow(String id, String tenantId, String email, String passwordHash, String status, boolean superAdmin,
                           String roleId, JsonNode profile, int failedLogins, Instant lockedUntil, String tenantStatus,
                           JsonNode tenantProfile, String tenantName, boolean mfaEnabled, long tokenVersion) {
    }

    private static final String USER_SELECT = "SELECT u.id, u.tenant_id, u.email, u.password_hash, u.status, u.super_admin, u.role_id, "
            + "u.profile, u.failed_logins, u.locked_until, u.mfa_enabled, u.token_version, t.status AS tenant_status, t.profile AS tenant_profile, t.name AS tenant_name "
            + "FROM app_users u JOIN tenants t ON t.id = u.tenant_id ";

    private UserRow findUser(Connection connection, String where, Object value) throws SQLException {
        try (PreparedStatement statement = Sql.prepare(connection, USER_SELECT + where, value); ResultSet rows = statement.executeQuery()) {
            if (!rows.next()) return null;
            Timestamp locked = rows.getTimestamp("locked_until");
            return new UserRow(rows.getString("id"), rows.getString("tenant_id"), rows.getString("email"), rows.getString("password_hash"),
                    rows.getString("status"), rows.getBoolean("super_admin"), rows.getString("role_id"),
                    Sql.readJson(mapper, rows.getString("profile")), rows.getInt("failed_logins"),
                    locked == null ? null : locked.toInstant(), rows.getString("tenant_status"),
                    Sql.readJson(mapper, rows.getString("tenant_profile")), rows.getString("tenant_name"), rows.getBoolean("mfa_enabled"),
                    rows.getLong("token_version"));
        }
    }

    public LoginResult login(String email, String password, String remoteAddress) {
        return login(email, password, remoteAddress, "");
    }

    public LoginResult login(String email, String password, String remoteAddress, String userAgent) {
        if (email == null || email.isBlank() || password == null || password.isEmpty()) {
            throw ApiException.unauthorized("Invalid email or password.");
        }
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        if (!loginAttempts.tryAcquire(remoteAddress + "|" + normalized)) {
            throw ApiException.tooManyRequests("Too many sign-in attempts. Wait a few minutes and try again.");
        }
        return db.tx(connection -> {
            UserRow user = findUser(connection, "WHERE lower(u.email) = ?", normalized);
            if (maintenanceService != null && maintenanceService.isMaintenanceActive() && (user == null || !user.superAdmin())) {
                MaintenanceService.MaintenanceConfig config = maintenanceService.getConfig();
                throw ApiException.platformMaintenance(config.message(), config.startAt(), config.endAt());
            }
            if (user == null || user.passwordHash() == null) {
                hasher.matches(password, dummyHash);
                throw ApiException.unauthorized("Invalid email or password.");
            }
            if (user.lockedUntil() != null && user.lockedUntil().isAfter(Instant.now())) {
                throw ApiException.tooManyRequests("This account is temporarily locked after repeated failed sign-ins. Try again later.");
            }
            if (!hasher.matches(password, user.passwordHash())) {
                int failures = user.failedLogins() + 1;
                if (failures >= settings.maxLoginFailures()) {
                    OffsetDateTime until = OffsetDateTime.now(ZoneOffset.UTC).plusMinutes(settings.lockMinutes());
                    Sql.update(connection, "UPDATE app_users SET failed_logins = 0, locked_until = ? WHERE id = ?", until, user.id());
                } else {
                    Sql.update(connection, "UPDATE app_users SET failed_logins = ? WHERE id = ?", failures, user.id());
                }
                recordSecurityAudit(connection, user, "Login failed", "A sign-in attempt failed for this user account.");
                recordLoginActivity(connection, user, null, remoteAddress, userAgent, "failed");
                // Commit the failure counter, then report the failure.
                connection.commit();
                throw ApiException.unauthorized("Invalid email or password.");
            }
            if (!"active".equals(user.status())) {
                throw ApiException.forbidden("This account is inactive. Contact your administrator.");
            }
            if (!"active".equals(user.tenantStatus())) {
                if ("pending".equals(user.tenantStatus())) {
                    throw ApiException.forbidden("Your organization is pending activation. Please complete invoice payment and await Super Admin activation.");
                }
                throw ApiException.forbidden("Your organization's account is not active. Contact Quick ERP support.");
            }
            Sql.update(connection, "UPDATE app_users SET failed_logins = 0, locked_until = NULL, last_login_at = now() WHERE id = ?", user.id());
            loginAttempts.reset(remoteAddress + "|" + normalized);
            if (user.mfaEnabled()) {
                TokenService.Issued challenge = tokens.issueChallenge(user.id(), user.tenantId(), user.superAdmin(), user.tokenVersion());
                return new LoginResult(null, null, userView(user), tenantView(user), true, challenge.token());
            }
            recordSecurityAudit(connection, user, "Logged in", "The user signed in successfully.");
            TokenService.Issued issued = tokens.issue(user.id(), user.tenantId(), user.superAdmin(), user.tokenVersion());
            recordLoginActivity(connection, user, issued, remoteAddress, userAgent, "active");
            return new LoginResult(issued.token(), issued.expiresAt(), userView(user), tenantView(user), false, null);
        });
    }

    /** Second sign-in step for users with two-factor authentication. */
    public LoginResult verifyMfaLogin(String challenge, String code) {
        return verifyMfaLogin(challenge, code, "", "");
    }

    public LoginResult verifyMfaLogin(String challenge, String code, String remoteAddress, String userAgent) {
        TokenService.Claims claims = tokens.verifyChallenge(challenge);
        if (claims == null) throw ApiException.unauthorized("The sign-in request has expired. Sign in again.");
        if (maintenanceService != null && maintenanceService.isMaintenanceActive() && !claims.superAdmin()) {
            MaintenanceService.MaintenanceConfig config = maintenanceService.getConfig();
            throw ApiException.platformMaintenance(config.message(), config.startAt(), config.endAt());
        }
        return db.tx(connection -> {
            UserRow user = findUser(connection, "WHERE u.id = ?", claims.userId());
            if (user == null || !"active".equals(user.status()) || !"active".equals(user.tenantStatus())
                    || user.tokenVersion() != claims.version()) {
                throw ApiException.unauthorized("The sign-in request has expired. Sign in again.");
            }
            if (!mfa.verifyForLogin(connection, user.id(), code)) {
                recordLoginActivity(connection, user, null, remoteAddress, userAgent, "failed");
                connection.commit();
                throw ApiException.validation("code", "The verification code is invalid or has already been used.");
            }
            Sql.update(connection, "UPDATE app_users SET last_login_at = now() WHERE id = ?", user.id());
            recordSecurityAudit(connection, user, "Logged in", "The user completed multi-factor authentication and signed in.");
            TokenService.Issued issued = tokens.issue(user.id(), user.tenantId(), user.superAdmin(), user.tokenVersion());
            recordLoginActivity(connection, user, issued, remoteAddress, userAgent, "active");
            return new LoginResult(issued.token(), issued.expiresAt(), userView(user), tenantView(user), false, null);
        });
    }

    /** Validates a bearer token and returns the caller, or throws 401. */
    public Principal authenticate(String token) {
        TokenService.Claims claims = tokens.verify(token);
        if (claims == null) throw ApiException.unauthorized("Your session has expired. Sign in again.");
        Principal principal = db.snapshot(connection -> {
            UserRow user = findUser(connection, "WHERE u.id = ?", claims.userId());
            if (user == null || !user.tenantId().equals(claims.tenantId()) || user.superAdmin() != claims.superAdmin()
                    || !"active".equals(user.status()) || !"active".equals(user.tenantStatus())
                    || user.tokenVersion() != claims.version()) {
                throw ApiException.unauthorized("Your session is no longer valid. Sign in again.");
            }
            if (claims.tokenId() != null
                    && Sql.queryLong(connection, "SELECT COUNT(*) FROM revoked_tokens WHERE token_id = ?", claims.tokenId()) > 0) {
                throw ApiException.unauthorized("You have signed out. Sign in again.");
            }
            return new Principal(user.id(), user.tenantId(), user.superAdmin(), user.roleId(), user.email(),
                    claims.tokenId(), claims.expiresAt());
        });
        if (principal.tokenId() != null) db.tx(connection -> {
            Sql.update(connection, "UPDATE login_activity SET last_activity_at = now() WHERE id = ? AND status = 'active' "
                    + "AND last_activity_at < now() - interval '1 minute'", principal.tokenId());
            return null;
        });
        return principal;
    }

    public Identity me(Principal principal) {
        return db.snapshot(connection -> {
            UserRow user = findUser(connection, "WHERE u.id = ?", principal.userId());
            if (user == null) throw ApiException.unauthorized("Your session is no longer valid. Sign in again.");
            return new Identity(userView(user), tenantView(user));
        });
    }

    /**
     * Changes the caller's password and signs out every other session. Returns a new
     * token for the current device, so the caller stays signed in.
     */
    public TokenService.Issued changePassword(Principal principal, String currentPassword, String newPassword) {
        return changePassword(principal, currentPassword, newPassword, "", "");
    }

    public TokenService.Issued changePassword(Principal principal, String currentPassword, String newPassword,
                                              String remoteAddress, String userAgent) {
        validatePassword(newPassword);
        if (newPassword.equals(currentPassword)) {
            throw ApiException.validation("newPassword", "The new password must be different from the current password.");
        }
        return db.tx(connection -> {
            UserRow user = findUser(connection, "WHERE u.id = ?", principal.userId());
            if (user == null || user.passwordHash() == null || currentPassword == null || !hasher.matches(currentPassword, user.passwordHash())) {
                throw ApiException.validation("currentPassword", "The current password is incorrect.");
            }
            Sql.update(connection, "UPDATE app_users SET password_hash = ?, password_changed_at = now(), "
                    + "token_version = token_version + 1, updated_at = now() WHERE id = ?", hasher.hash(newPassword), user.id());
            recordSecurityAudit(connection, user, "Password changed", "The user changed their account password.");
            Sql.update(connection, "UPDATE login_activity SET status = 'revoked' WHERE user_id = ? AND status = 'active'", user.id());
            TokenService.Issued issued = tokens.issue(user.id(), user.tenantId(), user.superAdmin(), user.tokenVersion() + 1);
            recordLoginActivity(connection, user, issued, remoteAddress, userAgent, "active");
            Sql.update(connection, "UPDATE login_activity SET token_version = ? WHERE id = ?", user.tokenVersion() + 1,
                    tokens.verify(issued.token()).tokenId());
            return issued;
        });
    }

    /** Ends the caller's current session ("Sign out"). Other devices stay signed in. */
    public void logout(Principal principal) {
        if (principal.tokenId() == null || principal.tokenExpiresAt() == null) return;
        db.tx(connection -> {
            Sql.update(connection, "DELETE FROM revoked_tokens WHERE expires_at < now()");
            Sql.update(connection, "INSERT INTO revoked_tokens (token_id, user_id, expires_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                    principal.tokenId(), principal.userId(), OffsetDateTime.ofInstant(principal.tokenExpiresAt(), ZoneOffset.UTC));
            Sql.update(connection, "UPDATE login_activity SET status = 'revoked' WHERE id = ? AND user_id = ?", principal.tokenId(), principal.userId());
            recordSecurityAudit(connection, principal, "Logged out", "The user ended the current session.");
            return null;
        });
    }

    /** Signs the caller out on every device. */
    public void logoutEverywhere(Principal principal) {
        db.tx(connection -> {
            int changed = Sql.update(connection, "UPDATE app_users SET token_version = token_version + 1, updated_at = now() WHERE id = ?",
                    principal.userId());
            Sql.update(connection, "UPDATE login_activity SET status = 'revoked' WHERE user_id = ? AND status = 'active'", principal.userId());
            recordSecurityAudit(connection, principal, "Sessions revoked", "The user signed out all active sessions.");
            return changed;
        });
    }

    /** Lets an administrator set another user's password. */
    public void setPassword(Principal principal, String userId, String newPassword) {
        validatePassword(newPassword);
        db.tx(connection -> {
            if (!access.canManageUsers(connection, principal)) throw ApiException.forbidden("You do not have permission to manage users.");
            UserRow user = findUser(connection, "WHERE u.id = ?", userId);
            if (user == null || (!principal.superAdmin() && !user.tenantId().equals(principal.tenantId()))) {
                throw ApiException.notFound("User not found.");
            }
            if (user.superAdmin() && !principal.superAdmin()) throw ApiException.notFound("User not found.");
            if (!access.canManageAccount(connection, principal, user.tenantId(), user.roleId())) {
                throw ApiException.forbidden("You cannot change the password of an account with more permissions than yours.");
            }
            Sql.update(connection, "UPDATE app_users SET password_hash = ?, password_changed_at = now(), failed_logins = 0, locked_until = NULL, "
                    + "token_version = token_version + 1, updated_at = now() WHERE id = ?", hasher.hash(newPassword), user.id());
            Sql.update(connection, "UPDATE login_activity SET status = 'revoked' WHERE user_id = ? AND status = 'active'", user.id());
            recordSecurityAudit(connection, principal, "User password reset", "An administrator reset the password for " + user.email() + ".");
            return null;
        });
    }

    private void recordLoginActivity(Connection connection, UserRow user, TokenService.Issued issued,
                                     String remoteAddress, String userAgent, String status) throws SQLException {
        if (user.superAdmin()) return;
        String id = issued == null ? UUID.randomUUID().toString() : tokens.verify(issued.token()).tokenId();
        String address = remoteAddress == null || remoteAddress.isBlank() ? "Unavailable" : remoteAddress;
        String agent = userAgent == null ? "" : userAgent;
        Sql.update(connection, "INSERT INTO login_activity(id, tenant_id, user_id, token_version, status, ip_address, user_agent, expires_at) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?, ?)", id, user.tenantId(), user.id(),
                issued == null ? null : user.tokenVersion(), status,
                address.substring(0, Math.min(address.length(), 100)), agent.substring(0, Math.min(agent.length(), 512)),
                issued == null ? null : OffsetDateTime.ofInstant(issued.expiresAt(), ZoneOffset.UTC));
    }

    private void requireLoginActivityPermission(Connection connection, Principal principal, boolean edit) throws SQLException {
        if (principal.superAdmin() || Principal.PLATFORM_TENANT.equals(principal.tenantId())) {
            throw ApiException.forbidden("Tenant login activity is unavailable in platform scope.");
        }
        Permissions permissions = access.permissions(connection, principal);
        boolean allowed = edit
                ? permissions.matchesAny(List.of("settings.login_activity.delete", "settings.login_activity.configure"))
                : permissions.matches("settings.login_activity.view");
        if (!allowed) throw ApiException.forbidden("You do not have permission to access login activity.");
    }

    /** Adds a token issued before session tracking was installed when its owner opens the page. */
    public void observeCurrentLogin(Principal principal, String token, String remoteAddress, String userAgent) {
        TokenService.Claims claims = tokens.verify(token);
        if (claims == null || claims.tokenId() == null || principal.superAdmin()
                || !claims.tokenId().equals(principal.tokenId()) || !claims.userId().equals(principal.userId())
                || !claims.tenantId().equals(principal.tenantId())) return;
        db.tx(connection -> {
            requireLoginActivityPermission(connection, principal, false);
            String address = remoteAddress == null || remoteAddress.isBlank() ? "Unavailable" : remoteAddress;
            String agent = userAgent == null ? "" : userAgent;
            Sql.update(connection, "INSERT INTO login_activity(id, tenant_id, user_id, token_version, status, ip_address, user_agent, "
                            + "login_at, last_activity_at, expires_at) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, now(), ?) ON CONFLICT DO NOTHING",
                    claims.tokenId(), principal.tenantId(), principal.userId(), claims.version(),
                    address.substring(0, Math.min(address.length(), 100)), agent.substring(0, Math.min(agent.length(), 512)),
                    OffsetDateTime.ofInstant(claims.issuedAt(), ZoneOffset.UTC), OffsetDateTime.ofInstant(claims.expiresAt(), ZoneOffset.UTC));
            return null;
        });
    }

    public List<LoginActivity> loginActivity(Principal principal) {
        return db.snapshot(connection -> {
            requireLoginActivityPermission(connection, principal, false);
            List<LoginActivity> result = new ArrayList<>();
            String sql = "SELECT a.*, u.email, u.status AS account_status, COALESCE(NULLIF(u.profile->>'name', ''), u.email) AS user_name, u.token_version AS current_version "
                    + "FROM login_activity a JOIN app_users u ON u.id = a.user_id AND u.tenant_id = a.tenant_id "
                    + "WHERE a.tenant_id = ? ORDER BY a.login_at DESC LIMIT 1000";
            try (PreparedStatement statement = Sql.prepare(connection, sql, principal.tenantId());
                 ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    String agent = rows.getString("user_agent");
                    String device = agent.contains("Android") ? "Android device" : agent.contains("iPhone") ? "iPhone"
                            : agent.contains("Windows") ? "Windows computer" : agent.contains("Macintosh") ? "Mac computer" : "Unknown device";
                    String browser = agent.contains("Edg/") ? "Edge" : agent.contains("Chrome/") ? "Chrome"
                            : agent.contains("Firefox/") ? "Firefox" : agent.contains("Safari/") ? "Safari" : "Unknown browser";
                    String status = rows.getString("status");
                    Timestamp expires = rows.getTimestamp("expires_at");
                    Long version = (Long) rows.getObject("token_version");
                    if ("active".equals(status) && (!"active".equals(rows.getString("account_status"))
                            || version == null || version != rows.getLong("current_version"))) status = "revoked";
                    else if ("active".equals(status) && (expires == null || !expires.toInstant().isAfter(Instant.now()))) status = "expired";
                    String id = rows.getString("id");
                    result.add(new LoginActivity(id, principal.tenantId(), rows.getString("user_id"), rows.getString("user_name"),
                            rows.getString("email"), device, browser, rows.getString("ip_address"), "Not collected",
                            rows.getTimestamp("login_at").toInstant(), rows.getTimestamp("last_activity_at").toInstant(),
                            status, id.equals(principal.tokenId()) && "active".equals(status)));
                }
            }
            return result;
        });
    }

    public void revokeLoginActivity(Principal principal, String sessionId) {
        db.tx(connection -> {
            requireLoginActivityPermission(connection, principal, true);
            if (sessionId == null || sessionId.equals(principal.tokenId())) {
                throw ApiException.badRequest("The current session cannot be revoked from this page.");
            }
            String sql = "SELECT a.user_id, a.expires_at, u.role_id FROM login_activity a JOIN app_users u ON u.id = a.user_id "
                    + "WHERE a.id = ? AND a.tenant_id = ? AND a.status = 'active' FOR UPDATE OF a";
            try (PreparedStatement statement = Sql.prepare(connection, sql, sessionId, principal.tenantId());
                 ResultSet rows = statement.executeQuery()) {
                if (!rows.next() || !rows.getTimestamp("expires_at").toInstant().isAfter(Instant.now())) {
                    throw ApiException.notFound("Active session not found.");
                }
                if (!principal.userId().equals(rows.getString("user_id"))
                        && !access.canManageAccount(connection, principal, principal.tenantId(), rows.getString("role_id"))) {
                    throw ApiException.forbidden("You cannot revoke this account's session.");
                }
                Sql.update(connection, "INSERT INTO revoked_tokens(token_id, user_id, expires_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                        sessionId, rows.getString("user_id"), rows.getObject("expires_at"));
                Sql.update(connection, "UPDATE login_activity SET status = 'revoked' WHERE id = ?", sessionId);
            }
            recordSecurityAudit(connection, principal, "Session revoked", "An administrator revoked a login session.");
            return null;
        });
    }

    public int revokeOtherLoginActivity(Principal principal) {
        return db.tx(connection -> {
            requireLoginActivityPermission(connection, principal, true);
            String sql = "SELECT id, expires_at FROM login_activity WHERE tenant_id = ? AND user_id = ? AND id <> ? "
                    + "AND status = 'active' AND expires_at > now() FOR UPDATE";
            int count = 0;
            try (PreparedStatement statement = Sql.prepare(connection, sql, principal.tenantId(), principal.userId(), principal.tokenId());
                 ResultSet rows = statement.executeQuery()) {
                while (rows.next()) {
                    String id = rows.getString("id");
                    Sql.update(connection, "INSERT INTO revoked_tokens(token_id, user_id, expires_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
                            id, principal.userId(), rows.getObject("expires_at"));
                    Sql.update(connection, "UPDATE login_activity SET status = 'revoked' WHERE id = ?", id);
                    count++;
                }
            }
            if (count > 0) recordSecurityAudit(connection, principal, "Sessions revoked", "The user revoked other login sessions.");
            return count;
        });
    }

    private void recordSecurityAudit(Connection connection, UserRow user, String action, String description) throws SQLException {
        recordSecurityAudit(connection, new Principal(user.id(), user.tenantId(), user.superAdmin(), user.roleId(), user.email()), action, description);
    }

    private void recordSecurityAudit(Connection connection, Principal principal, String action, String description) throws SQLException {
        if (principal.superAdmin() || Principal.PLATFORM_TENANT.equals(principal.tenantId())) return;
        String actorName = Sql.queryString(connection,
                "SELECT COALESCE(NULLIF(profile->>'name', ''), NULLIF(email, ''), id) FROM app_users WHERE id = ? AND tenant_id = ?",
                principal.userId(), principal.tenantId());
        ObjectNode event = mapper.createObjectNode();
        String id = "security-audit-" + UUID.randomUUID();
        event.put("id", id);
        event.put("tenantId", principal.tenantId());
        String branchId = Sql.queryString(connection, "SELECT profile->>'defaultBranchId' FROM app_users WHERE id = ? AND tenant_id = ?",
                principal.userId(), principal.tenantId());
        if (branchId != null && !branchId.isBlank()) event.put("branchId", branchId);
        event.put("actorId", principal.userId());
        event.put("actorName", actorName == null ? principal.email() : actorName);
        event.put("module", "security");
        event.put("entityType", "User Session");
        event.put("entityId", principal.userId());
        event.put("reference", principal.email() == null ? principal.userId() : principal.email());
        event.put("action", action);
        event.put("description", description);
        event.put("createdAt", Instant.now().toString());
        event.put("relatedRoute", "/settings/login-activity");
        event.put("sensitivity", "security");
        Sql.update(connection,
                "INSERT INTO erp_records(tenant_id,collection,record_id,data,deleted,version,change_seq,updated_by,client_id) "
                        + "VALUES(?,?,?,CAST(? AS jsonb),FALSE,1,nextval('erp_change_seq'),?,'server:auth')",
                principal.tenantId(), StateStore.AUDIT_COLLECTION, id, Sql.writeJson(mapper, event), principal.userId());
        Sql.update(connection, "INSERT INTO erp_collections(tenant_id,collection) VALUES(?,?) ON CONFLICT DO NOTHING",
                principal.tenantId(), StateStore.AUDIT_COLLECTION);
    }

    public static void validatePassword(String password) {
        if (password == null || password.length() < MIN_PASSWORD) {
            throw ApiException.validation("newPassword", "The password must be at least " + MIN_PASSWORD + " characters long.");
        }
        if (password.length() > MAX_PASSWORD) {
            throw ApiException.validation("newPassword", "The password must be at most " + MAX_PASSWORD + " characters long.");
        }
    }

    private JsonNode userView(UserRow user) {
        ObjectNode view = user.profile() != null && user.profile().isObject()
                ? ((ObjectNode) user.profile()).deepCopy()
                : mapper.createObjectNode();
        view.put("id", user.id());
        view.put("email", user.email());
        view.put("status", user.status());
        view.put("tenantId", user.tenantId());
        if (user.roleId() != null) view.put("roleId", user.roleId());
        if (!view.has("name")) view.put("name", user.email());
        if (!view.has("branchIds")) view.putArray("branchIds");
        if (!view.has("defaultBranchId")) view.put("defaultBranchId", "");
        if (!view.has("roleName")) view.put("roleName", "");
        String now = Instant.now().toString();
        if (!view.has("createdAt")) view.put("createdAt", now);
        if (!view.has("updatedAt")) view.put("updatedAt", now);
        if (user.superAdmin()) view.put("isSuperAdmin", true);
        else view.remove("isSuperAdmin");
        return view;
    }

    private JsonNode tenantView(UserRow user) {
        if (user.superAdmin() || Principal.PLATFORM_TENANT.equals(user.tenantId())) return null;
        // Start with an empty node — do NOT expose the entire raw profile to the client.
        ObjectNode view = mapper.createObjectNode();
        view.put("id", user.tenantId());
        view.put("name", user.tenantName());
        view.put("status", user.tenantStatus());
        // Forward the entitlements and subscription blocks so the frontend can enforce
        // module access, subscription status and limits on the client side.
        // The backend still validates all of these independently on every request.
        JsonNode tenantProfile = user.tenantProfile();
        if (tenantProfile != null && tenantProfile.isObject()) {
            JsonNode entitlements = tenantProfile.path("entitlements");
            if (entitlements.isObject()) view.set("entitlements", entitlements.deepCopy());
            JsonNode subscription = tenantProfile.path("subscription");
            if (subscription.isObject()) view.set("subscription", subscription.deepCopy());
        }
        return view;
    }
}
