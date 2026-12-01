package com.quickerp.web;

import com.quickerp.core.AuthService;
import com.quickerp.core.AccessRules;
import com.quickerp.core.ApiException;
import com.quickerp.core.Db;
import com.quickerp.core.Hashing;
import com.quickerp.core.MfaService;
import com.quickerp.core.PasswordResetService;
import com.quickerp.core.Principal;
import com.quickerp.core.ProvisioningService;
import com.quickerp.core.StateStore;
import com.quickerp.core.Sql;
import com.fasterxml.jackson.databind.JsonNode;
import jakarta.servlet.http.HttpServletRequest;
import java.util.List;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RestController;

/** Administration endpoints: set a user's password and create tenants. */
@RestController
public class AdminController {

    public record SetPasswordRequest(String password) {
    }

    public record TeamMemberAccess(JsonNode user, String temporaryPassword, String emailedTo, String emailError, long version, long cursor) {
    }

    public record TeamMemberDeletion(long version, long cursor) {
    }

    public record TeamMemberInvitation(String emailedTo) {
    }

    private final AuthService authService;
    private final ProvisioningService provisioningService;
    private final MfaService mfaService;
    private final StateStore stateStore;
    private final PasswordResetService passwordResetService;
    private final Db db;
    private final AccessRules accessRules;

    public AdminController(AuthService authService, ProvisioningService provisioningService, MfaService mfaService,
                           StateStore stateStore, PasswordResetService passwordResetService, Db db, AccessRules accessRules) {
        this.authService = authService;
        this.provisioningService = provisioningService;
        this.mfaService = mfaService;
        this.stateStore = stateStore;
        this.passwordResetService = passwordResetService;
        this.db = db;
        this.accessRules = accessRules;
    }

    /** Creates a tenant team member and returns a temporary password once to the administrator. */
    @PostMapping("/users/onboard")
    public TeamMemberAccess onboardTeamMember(@RequestBody JsonNode user, HttpServletRequest request) {
        Principal principal = AuthInterceptor.principal(request);
        if (principal.superAdmin()) throw ApiException.forbidden("Create team members from their company account.");
        String userId = user == null ? "" : user.path("id").asText("");
        if (userId.isBlank() || !principal.tenantId().equals(user.path("tenantId").asText())) {
            throw ApiException.badRequest("The team member must belong to your company.");
        }
        StateStore.BatchResult saved = stateStore.applyBatch(principal,
                new StateStore.BatchRequest("server:team-onboarding",
                        List.of(new StateStore.Change(StateStore.USERS_COLLECTION, userId, user, false, 0L)), List.of()));
        if (!saved.rejected().isEmpty()) throw ApiException.badRequest(saved.rejected().get(0).message());
        if (!saved.conflicts().isEmpty() || saved.applied() != 1) throw ApiException.conflict("This team member already exists.");
        String temporaryPassword = Hashing.randomToken(16);
        authService.setPassword(principal, userId, temporaryPassword);
        String emailedTo = null;
        String emailError = null;
        if (!passwordResetService.emailConfigured()) {
            emailError = "Email is not configured. Set the SMTP host and credentials, then resend the sign-in email.";
        } else {
            try {
                if (passwordResetService.inviteTeamMember(userId)) emailedTo = user.path("email").asText();
                else emailError = "The sign-in email could not be sent to this account.";
            } catch (RuntimeException emailFailure) {
                emailError = "Email delivery failed. Check the SMTP settings and resend the sign-in email.";
            }
        }
        long version = saved.versions().stream()
                .filter(item -> StateStore.USERS_COLLECTION.equals(item.collection()) && userId.equals(item.recordId()))
                .mapToLong(StateStore.SavedVersion::version).findFirst().orElse(1L);
        return new TeamMemberAccess(user, temporaryPassword, emailedTo, emailError, version, saved.cursor());
    }

    /** Deletes the tenant account before the UI reports success. */
    @DeleteMapping("/users/{userId}")
    public TeamMemberDeletion deleteTeamMember(@PathVariable("userId") String userId, HttpServletRequest request) {
        Principal principal = AuthInterceptor.principal(request);
        if (principal.superAdmin()) throw ApiException.forbidden("Delete team members from their company account.");
        StateStore.BatchResult saved = stateStore.applyBatch(principal,
                new StateStore.BatchRequest("server:team-deletion",
                        List.of(new StateStore.Change(StateStore.USERS_COLLECTION, userId, null, true)), List.of()));
        if (!saved.rejected().isEmpty()) throw ApiException.badRequest(saved.rejected().get(0).message());
        if (saved.applied() != 1) throw ApiException.notFound("Team member was already deleted.");
        long version = saved.versions().stream()
                .filter(item -> StateStore.USERS_COLLECTION.equals(item.collection()) && userId.equals(item.recordId()))
                .mapToLong(StateStore.SavedVersion::version).findFirst().orElse(1L);
        return new TeamMemberDeletion(version, saved.cursor());
    }

    /** Issues a new setup link to an active team member, after checking company and role scope. */
    @PostMapping("/users/{userId}/invitation")
    public TeamMemberInvitation resendTeamMemberInvitation(@PathVariable("userId") String userId, HttpServletRequest request) {
        Principal principal = AuthInterceptor.principal(request);
        if (principal.superAdmin()) throw ApiException.forbidden("Manage team member invitations from their company account.");
        String email = db.snapshot(connection -> {
            try (var statement = Sql.prepare(connection,
                    "SELECT email, role_id, status FROM app_users WHERE id = ? AND tenant_id = ? AND NOT super_admin",
                    userId, principal.tenantId()); var rows = statement.executeQuery()) {
                if (!rows.next()) throw ApiException.notFound("Team member not found.");
                if (!accessRules.canManageAccount(connection, principal, principal.tenantId(), rows.getString("role_id"))) {
                    throw ApiException.forbidden("You do not have permission to manage this team member.");
                }
                if (!"active".equals(rows.getString("status"))) {
                    throw ApiException.badRequest("Activate this team member before sending a sign-in email.");
                }
                return rows.getString("email");
            }
        });
        if (!passwordResetService.emailConfigured()) {
            throw ApiException.serviceUnavailable("email_not_configured", "Email is not configured. Set the SMTP host and credentials, then resend.");
        }
        try {
            if (!passwordResetService.inviteTeamMember(userId)) {
                throw ApiException.badRequest("This team member can no longer receive a sign-in email.");
            }
        } catch (ApiException error) {
            throw error;
        } catch (RuntimeException deliveryError) {
            throw ApiException.serviceUnavailable("email_delivery_failed", "The sign-in email could not be sent. Check the SMTP settings and try again.");
        }
        return new TeamMemberInvitation(email);
    }

    /** Turns off two-factor sign-in for a user who lost their authenticator app. */
    @PostMapping("/users/{userId}/mfa/reset")
    public ResponseEntity<Void> resetMfa(@PathVariable("userId") String userId, HttpServletRequest request) {
        mfaService.adminReset(AuthInterceptor.principal(request), userId);
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/users/{userId}/password")
    public ResponseEntity<Void> setPassword(@PathVariable("userId") String userId, @RequestBody SetPasswordRequest body,
                                            HttpServletRequest request) {
        authService.setPassword(AuthInterceptor.principal(request), userId, body.password());
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/platform/tenants/{tenantId}/provision")
    public ResponseEntity<ProvisioningService.ProvisionResult> provision(@PathVariable("tenantId") String tenantId,
                                                                         @RequestBody ProvisioningService.ProvisionRequest body,
                                                                         HttpServletRequest request) {
        return ResponseEntity.status(201).body(provisioningService.provision(AuthInterceptor.principal(request), tenantId, body));
    }
}
