package com.zjgsu.oes;

import io.micrometer.core.instrument.MeterRegistry;
import java.util.List;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.RowMapper;
import org.springframework.stereotype.Service;
import org.springframework.web.server.ResponseStatusException;

@Service
class NotificationStore {
    record Notification(String id, String type, String courseId, String taskId, String title,
                        String message, long createdAt, boolean read) {}

    private static final RowMapper<Notification> ROW = (rs, i) -> new Notification(
        rs.getString("event_id"), rs.getString("event_type"), rs.getString("course_id"),
        rs.getString("task_id"), rs.getString("title"), rs.getString("message"),
        rs.getLong("created_at"), rs.getObject("read_at") != null);

    private final JdbcTemplate db;
    private final MeterRegistry metrics;

    NotificationStore(JdbcTemplate db, MeterRegistry metrics) {
        this.db = db;
        this.metrics = metrics;
    }

    void record(BusinessEvent event) {
        String message = switch (event.type()) {
            case "COURSE_CREATED" -> "课程已创建，可以开始学习。";
            case "TASK_SUCCEEDED" -> "学习处理任务已完成，请查看结果。";
            case "TASK_FAILED" -> "学习处理任务未完成，请前往任务记录查看原因。";
            default -> throw new IllegalArgumentException("Unsupported event type");
        };
        try {
            db.update("""
                INSERT INTO notifications(event_id,owner_id,event_type,course_id,task_id,title,message,created_at)
                VALUES (?,?,?,?,?,?,?,?)
                """, event.eventId(), UserScope.require(event.ownerId()), event.type(), event.courseId(), event.taskId(),
                event.title(), message, event.occurredAt());
        } catch (DuplicateKeyException ignored) {
            // The existing row retains its original data and read state on redelivery.
            return;
        }
        metrics.counter("courselens.events.consumed", "service", "notification", "event_type", event.type()).increment();
    }

    List<Notification> list(String owner) {
        return db.query("SELECT * FROM notifications WHERE owner_id=? ORDER BY created_at DESC,event_id", ROW, owner);
    }

    long unread(String owner) {
        return db.queryForObject("SELECT COUNT(*) FROM notifications WHERE owner_id=? AND read_at IS NULL", Long.class, owner);
    }

    Notification markRead(String owner, String id) {
        db.update("UPDATE notifications SET read_at=? WHERE owner_id=? AND event_id=? AND read_at IS NULL",
            System.currentTimeMillis(), owner, id);
        return db.query("SELECT * FROM notifications WHERE owner_id=? AND event_id=?", ROW, owner, id)
            .stream().findFirst().orElseThrow(() -> new ResponseStatusException(HttpStatus.NOT_FOUND, "通知不存在"));
    }

    int markAllRead(String owner) {
        return db.update("UPDATE notifications SET read_at=? WHERE owner_id=? AND read_at IS NULL",
            System.currentTimeMillis(), owner);
    }
}
