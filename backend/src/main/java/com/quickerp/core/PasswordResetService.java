package com.quickerp.core;

import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.Locale;

/** Self-service password reset by email link. */
public final class PasswordResetService {

    private static final int TOKEN_MINUTES = 30;

    private final Db db;
    private final PasswordHasher hasher;
    private final Mailer mailer;
    private final CoreSettings settings;
    private final RateLimiter requests = new RateLimiter(5, 60 * 60_000L);

    public PasswordResetService(Db db, PasswordHasher hasher, Mailer mailer, CoreSettings settings) {
        this.db = db;
        this.hasher = hasher;
        this.mailer = mailer;
        this.settings = settings;
    }

    public boolean emailConfigured() {
        return mailer.configured();
    }

    /** Always succeeds, so the response does not reveal which emails have accounts. */
    public void request(String email, String remoteAddress) {
        if (email == null || email.isBlank()) return;
        String normalized = email.trim().toLowerCase(Locale.ROOT);
        if (!requests.tryAcquire(remoteAddress + "|" + normalized)) {
            throw ApiException.tooManyRequests("Too many reset requests. Wait an hour and try again.");
        }
        String[] target = db.tx(connection -> {
            String userId = Sql.queryString(connection,
                    "SELECT u.id FROM app_users u JOIN tenants t ON t.id = u.tenant_id WHERE lower(u.email) = ? AND u.status = 'active' AND t.status = 'active'",
                    normalized);
            if (userId == null) return null;
            String token = Hashing.randomToken(32);
            Sql.update(connection, "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                    Hashing.sha256(token), userId, OffsetDateTime.now(ZoneOffset.UTC).plusMinutes(TOKEN_MINUTES));
            String address = Sql.queryString(connection, "SELECT email FROM app_users WHERE id = ?", userId);
            return new String[] {address, token};
        });
        if (target == null) return;
        String link = settings.passwordResetUrl() + (settings.passwordResetUrl().contains("?") ? "&" : "?") + "token=" + target[1];
        mailer.send(target[0], "Reset your Quick ERP password",
                "A password reset was requested for your Quick ERP account.\n\n"
                        + "Open this link within " + TOKEN_MINUTES + " minutes to choose a new password:\n" + link + "\n\n"
                        + "If you did not request this, you can ignore this email.", Mailer.Sender.PLATFORM);
    }

    private static final int WELCOME_HOURS = 72;

    /**
     * Emails a newly activated company's administrator a welcome message with a one-time link (valid 72 hours)
     * to choose their password. Returns false, without sending anything, when email is not configured.
     */
    public boolean inviteCompanyAdministrator(String userId, String companyName) {
        if (userId == null || userId.isBlank() || !mailer.configured()) return false;
        String[] target = db.tx(connection -> {
            String email = Sql.queryString(connection,
                    "SELECT u.email FROM app_users u JOIN tenants t ON t.id = u.tenant_id "
                            + "WHERE u.id = ? AND u.status = 'active' AND t.status = 'active'",
                    userId);
            if (email == null) throw ApiException.badRequest("Only an active user can receive a password setup email.");
            String token = Hashing.randomToken(32);
            Sql.update(connection, "UPDATE password_reset_tokens SET used_at = now() WHERE user_id = ? AND used_at IS NULL", userId);
            Sql.update(connection, "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                    Hashing.sha256(token), userId, OffsetDateTime.now(ZoneOffset.UTC).plusHours(WELCOME_HOURS));
            return new String[] {email, token};
        });
        String resetUrl = settings.passwordResetUrl();
        String link = resetUrl + (resetUrl.contains("?") ? "&" : "?") + "token=" + target[1];
        String signIn = resetUrl.replaceFirst("/reset-password.*$", "/login");
        mailer.send(target[0], "Welcome to Vyro ERP: set up your password",
                "Your company \"" + companyName + "\" now has access to Vyro ERP, and you are its administrator.\n\n"
                        + "1. Open this one-time link within " + WELCOME_HOURS + " hours to choose your password:\n" + link + "\n\n"
                        + "2. Then sign in at " + signIn + " with this email address (" + target[0] + ").\n\n"
                        + "If you were not expecting this, contact the Vyro ERP team.", Mailer.Sender.PLATFORM);
        return true;
    }

    /** Sends a new tenant team member a 72-hour password setup link, if email is available. */
    public boolean inviteTeamMember(String userId) {
        if (userId == null || userId.isBlank() || !mailer.configured()) return false;
        String[] target = db.tx(connection -> {
            String[] account = null;
            try (var statement = Sql.prepare(connection,
                    "SELECT u.email, t.name FROM app_users u JOIN tenants t ON t.id = u.tenant_id "
                            + "WHERE u.id = ? AND NOT u.super_admin AND u.status = 'active' AND t.status = 'active'", userId);
                 var rows = statement.executeQuery()) {
                if (rows.next()) account = new String[] { rows.getString(1), rows.getString(2) };
            }
            if (account == null) return null;
            String token = Hashing.randomToken(32);
            Sql.update(connection, "UPDATE password_reset_tokens SET used_at = now() WHERE user_id = ? AND used_at IS NULL", userId);
            Sql.update(connection, "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                    Hashing.sha256(token), userId, OffsetDateTime.now(ZoneOffset.UTC).plusHours(WELCOME_HOURS));
            return new String[] {account[0], account[1], token};
        });
        if (target == null) return false;
        String resetUrl = settings.passwordResetUrl();
        String link = resetUrl + (resetUrl.contains("?") ? "&" : "?") + "token=" + target[2];
        String signIn = resetUrl.replaceFirst("/reset-password.*$", "/login");
        mailer.send(target[0], "Welcome to Vyro ERP: set up your password",
                "You were added to \"" + target[1] + "\" in Vyro ERP.\n\n"
                        + "1. Open this one-time link within " + WELCOME_HOURS + " hours to choose your password:\n" + link + "\n\n"
                        + "2. Then sign in at " + signIn + " with this email address (" + target[0] + ").\n\n"
                        + "If you were not expecting this, contact your company administrator.", Mailer.Sender.PLATFORM);
        return true;
    }

    /** Sends a one-time password setup link for a newly-created account. */
    public void invite(String userId) {
        if (userId == null || userId.isBlank()) throw ApiException.notFound("User not found.");
        String[] target = db.tx(connection -> {
            String email = Sql.queryString(connection,
                    "SELECT u.email FROM app_users u JOIN tenants t ON t.id = u.tenant_id "
                            + "WHERE u.id = ? AND u.status = 'active' AND t.status = 'active'",
                    userId);
            if (email == null) throw ApiException.badRequest("Only an active user can receive a password setup email.");
            String token = Hashing.randomToken(32);
            Sql.update(connection, "UPDATE password_reset_tokens SET used_at = now() WHERE user_id = ? AND used_at IS NULL", userId);
            Sql.update(connection, "INSERT INTO password_reset_tokens (token_hash, user_id, expires_at) VALUES (?, ?, ?)",
                    Hashing.sha256(token), userId, OffsetDateTime.now(ZoneOffset.UTC).plusMinutes(TOKEN_MINUTES));
            return new String[] {email, token};
        });
        String link = settings.passwordResetUrl() + (settings.passwordResetUrl().contains("?") ? "&" : "?") + "token=" + target[1];
        mailer.send(target[0], "Set up your Quick ERP password",
                "A Quick ERP platform account was created for you.\n\n"
                        + "Open this one-time link within " + TOKEN_MINUTES + " minutes to choose your password:\n" + link + "\n\n"
                        + "If you were not expecting this account, contact your platform administrator.", Mailer.Sender.PLATFORM);
    }

    public void confirm(String token, String newPassword) {
        AuthService.validatePassword(newPassword);
        if (token == null || token.isBlank()) throw ApiException.badRequest("This password reset link is invalid or expired.");
        db.tx(connection -> {
            String userId = Sql.queryString(connection,
                    "SELECT user_id FROM password_reset_tokens WHERE token_hash = ? AND used_at IS NULL AND expires_at > now() FOR UPDATE",
                    Hashing.sha256(token.trim()));
            if (userId == null) throw ApiException.badRequest("This password reset link is invalid or expired.");
            Sql.update(connection, "UPDATE app_users SET password_hash = ?, password_changed_at = now(), failed_logins = 0, locked_until = NULL, "
                    + "token_version = token_version + 1, updated_at = now() WHERE id = ?", hasher.hash(newPassword), userId);
            Sql.update(connection, "UPDATE password_reset_tokens SET used_at = now() WHERE user_id = ? AND used_at IS NULL", userId);
            return null;
        });
    }
}
