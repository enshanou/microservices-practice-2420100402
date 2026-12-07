package com.zjgsu.oes;

import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.event.EventListener;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.EnableScheduling;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Component
@EnableScheduling
@ConditionalOnProperty(name = "messaging.enabled", havingValue = "true")
class CourseEventOutbox {
    private static final Logger log = LoggerFactory.getLogger(CourseEventOutbox.class);
    private final JdbcTemplate db;
    private final RabbitTemplate rabbit;
    private final ObjectMapper json;

    CourseEventOutbox(JdbcTemplate db, RabbitTemplate rabbit, ObjectMapper json) {
        this.db = db;
        this.rabbit = rabbit;
        this.json = json;
    }

    @EventListener
    public void record(CourseCreated event) {
        db.update("INSERT INTO course_event_outbox(event_id,payload) VALUES (?,?)",
                event.eventId(), json.writeValueAsString(event));
    }

    @Scheduled(fixedDelay = 1000)
    @Transactional
    public void publishPending() {
        // Two course replicas may publish concurrently. Lock only this batch.
        var rows = db.queryForList("SELECT event_id,payload FROM course_event_outbox LIMIT 10 FOR UPDATE SKIP LOCKED");
        for (var row : rows) {
            String id = row.get("event_id").toString();
            var confirmation = new CorrelationData(id);
            var message = MessageBuilder.withBody(row.get("payload").toString().getBytes(StandardCharsets.UTF_8))
                    .setContentType("application/json").setMessageId(id).setType("CourseCreated")
                    .setDeliveryMode(MessageDeliveryMode.PERSISTENT).build();
            try {
                rabbit.send(CourseMessaging.EXCHANGE, CourseMessaging.KEY, message, confirmation);
                var ack = confirmation.getFuture().get(5, TimeUnit.SECONDS);
                if (!ack.ack() || confirmation.getReturned() != null) {
                    throw new IllegalStateException("Broker rejected or returned event");
                }
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                log.error("Publish failed eventId={}, retained for retry", id, e);
                return;
            }
            db.update("DELETE FROM course_event_outbox WHERE event_id=?", id);
            log.info("Published CourseCreated eventId={} courseId={}", id, json.readTree(message.getBody()).get("courseId").asString());
        }
    }
}
