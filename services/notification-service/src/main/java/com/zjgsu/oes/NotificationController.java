package com.zjgsu.oes;

import java.util.List;
import java.util.Map;
import org.springframework.web.bind.annotation.*;

@RestController
@RequestMapping("/api/notifications")
class NotificationController {
    private final NotificationStore store;

    NotificationController(NotificationStore store) { this.store = store; }

    @GetMapping
    List<NotificationStore.Notification> list(@RequestHeader("X-User-Id") String owner) {
        return store.list(UserScope.require(owner));
    }

    @GetMapping("/unread")
    Map<String, Long> unread(@RequestHeader("X-User-Id") String owner) {
        return Map.of("count", store.unread(UserScope.require(owner)));
    }

    @PatchMapping("/{id}/read")
    NotificationStore.Notification read(@RequestHeader("X-User-Id") String owner, @PathVariable String id) {
        return store.markRead(UserScope.require(owner), id);
    }

    @PatchMapping("/read-all")
    Map<String, Integer> readAll(@RequestHeader("X-User-Id") String owner) {
        return Map.of("count", store.markAllRead(UserScope.require(owner)));
    }
}
