package com.zjgsu.oes;

import java.util.List;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.web.bind.annotation.*;
import tools.jackson.databind.ObjectMapper;

@RestController
@ConditionalOnProperty(name = "messaging.enabled", havingValue = "true")
class CourseNotifications {
    private static final Logger log = LoggerFactory.getLogger(CourseNotifications.class);
    private final JdbcTemplate db;
    private final ObjectMapper json;

    CourseNotifications(JdbcTemplate db, ObjectMapper json) {
        this.db = db;
        this.json = json;
    }

    record Notice(UUID eventId, UUID courseId, UUID ownerId, String title) {}

    @RabbitListener(queues = CourseMessaging.QUEUE)
    public void receive(Message message) {
        try {
            var n = json.readValue(message.getBody(), Notice.class);
            db.update("""
                    INSERT INTO course_notifications(event_id,course_id,owner_id,title) VALUES (?,?,?,?)
                    ON DUPLICATE KEY UPDATE event_id=event_id
                    """, n.eventId().toString(), n.courseId().toString(), n.ownerId().toString(), n.title());
            log.info("Consumed CourseCreated eventId={} courseId={}", n.eventId(), n.courseId());
        } catch (RuntimeException e) {
            log.error("Failed CourseCreated eventId={}", message.getMessageProperties().getMessageId(), e);
            throw e;
        }
    }

    @GetMapping("/api/users/{ownerId}/course-notifications")
    public List<Notice> list(@PathVariable UUID ownerId) {
        return db.query("""
                SELECT event_id,course_id,owner_id,title FROM course_notifications
                WHERE owner_id=? ORDER BY event_id
                """, (rs, index) -> new Notice(UUID.fromString(rs.getString(1)), UUID.fromString(rs.getString(2)),
                        UUID.fromString(rs.getString(3)), rs.getString(4)), ownerId.toString());
    }
}
