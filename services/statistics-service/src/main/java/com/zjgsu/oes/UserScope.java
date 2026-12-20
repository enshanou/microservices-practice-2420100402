package com.zjgsu.oes;

import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

final class UserScope {
    private UserScope() {}

    static String require(String ownerId) {
        if (!ownerId.matches("(?i)[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Invalid user identity");
        }
        return ownerId.toLowerCase(java.util.Locale.ROOT);
    }
}
