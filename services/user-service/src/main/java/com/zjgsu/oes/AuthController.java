package com.zjgsu.oes;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import java.util.Map;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/auth")
@ConditionalOnProperty(name = "auth.enabled", havingValue = "true")
public class AuthController {
    private final AuthService auth;

    private final UserService users;
    private final boolean finalMode;
    private final String finalUserId;
    private final String finalAdminId;

    AuthController(AuthService auth, UserService users,
                   @Value("${auth.final-enabled:false}") boolean finalMode,
                   @Value("${auth.final-user-id:11111111-1111-4111-8111-111111111111}") String finalUserId,
                   @Value("${auth.final-admin-id:22222222-2222-4222-8222-222222222222}") String finalAdminId) {
        this.auth = auth;
        this.users = users;
        this.finalMode = finalMode;
        this.finalUserId = finalUserId;
        this.finalAdminId = finalAdminId;
        if (finalMode && (finalUserId.equals(finalAdminId)
                || !finalUserId.matches("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}")
                || !finalAdminId.matches("[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}"))) {
            throw new IllegalArgumentException("Final account UUIDs must be different valid UUIDs");
        }
    }

    public record Login(@NotBlank @Size(max = 64) String username,
                        @NotBlank @Size(max = 128) String password) {}

    @PostMapping("/login")
    ResponseEntity<AuthService.LoginResult> login(@Valid @RequestBody Login request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(auth.login(request.username(), request.password()));
    }

    @GetMapping("/me")
    ResponseEntity<Map<String, String>> me(
            @RequestHeader(value = "X-Auth-User", defaultValue = "") String user,
            @RequestHeader(value = "X-Auth-Role", defaultValue = "") String role) {
        if (user.isBlank() || (!role.equals("USER") && !role.equals("ADMIN"))) {
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Gateway identity required");
        }
        if (finalMode) {
            boolean admin = user.equals("week09-admin") && role.equals("ADMIN");
            boolean learner = user.equals("week09-user") && role.equals("USER");
            if (!admin && !learner) {
                throw new ResponseStatusException(HttpStatus.UNAUTHORIZED, "Unknown gateway identity");
            }
            User profile = users.ensureAuthProfile(admin ? finalAdminId : finalUserId,
                    admin ? "管理员" : "学习用户");
            return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                    .body(Map.of("username", user, "role", role, "userId", profile.id,
                            "displayName", profile.displayName));
        }
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .body(Map.of("username", user, "role", role));
    }
}
