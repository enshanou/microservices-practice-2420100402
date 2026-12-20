package com.zjgsu.oes;

import io.micrometer.core.instrument.MeterRegistry;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.connection.CorrelationData;
import org.springframework.amqp.rabbit.core.RabbitTemplate;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.transaction.annotation.Transactional;
import tools.jackson.databind.ObjectMapper;

@Configuration
@ConditionalOnProperty(name = "messaging.enabled", havingValue = "true")
class TaskEventMessaging {
    static final String EXCHANGE = "courselens.events";
    static final String KEY = "task.finished.v1";
    private static final Logger log = LoggerFactory.getLogger(TaskEventMessaging.class);
    private final JdbcTemplate db;
    private final RabbitTemplate rabbit;
    private final ObjectMapper json;
    private final MeterRegistry metrics;

    TaskEventMessaging(JdbcTemplate db, RabbitTemplate rabbit, ObjectMapper json, MeterRegistry metrics) {
        this.db = db;
        this.rabbit = rabbit;
        this.json = json;
        this.metrics = metrics;
        metrics.counter("courselens.task.finished", "outcome", "FAILED");
        metrics.counter("courselens.task.finished", "outcome", "SUCCEEDED");
    }

    @Bean
    Declarables taskEventTopology() {
        var exchange = new DirectExchange(EXCHANGE);
        var notifications = new Queue("courselens.notifications.events", true);
        var statistics = new Queue("courselens.statistics.events", true);
        return new Declarables(exchange, notifications, statistics,
            BindingBuilder.bind(notifications).to(exchange).with(KEY),
            BindingBuilder.bind(statistics).to(exchange).with(KEY));
    }

    // The metadata row is persisted by Hibernate in the same transaction as the terminal transition.
    // Lock batches so multiple task replicas can safely share the relay.
    @Scheduled(initialDelay = 3000, fixedDelay = 2000)
    @Transactional
    public void publishPending() {
        var ids = db.queryForList("""
            SELECT task_id FROM task_event_metadata
            WHERE finished_at IS NOT NULL AND published_at IS NULL AND event_owner_id IS NOT NULL
            ORDER BY finished_at LIMIT 10 FOR UPDATE SKIP LOCKED
            """, String.class);
        for (String id : ids) {
            TaskFinished event = db.queryForObject("""
                SELECT t.id, t.course_id, t.status, m.event_owner_id, m.event_course_title,
                    m.created_at, m.finished_at, COALESCE(v.duration_seconds, source_metrics.duration_seconds) AS video_seconds
                FROM processing_tasks t JOIN task_event_metadata m ON m.task_id = t.id
                LEFT JOIN video_job_metrics v ON v.task_id = t.id
                LEFT JOIN note_job_sources s ON s.task_id = t.id
                LEFT JOIN video_job_metrics source_metrics ON source_metrics.task_id = s.source_video_task_id
                WHERE t.id = ?
                """, (rs, row) -> {
                    Long createdAt = rs.getObject("created_at", Long.class);
                    long finishedAt = rs.getLong("finished_at");
                    String eventId = java.util.UUID.nameUUIDFromBytes(("task.finished:" + id).getBytes(StandardCharsets.UTF_8)).toString();
                    return new TaskFinished(eventId, id, rs.getString("course_id"),
                        rs.getString("event_owner_id"), rs.getString("event_course_title"),
                        rs.getString("status"), createdAt == null ? null : Math.max(0, finishedAt - createdAt),
                        rs.getObject("video_seconds", Long.class), finishedAt);
                }, id);
            var confirmation = new CorrelationData(event.eventId());
            var message = MessageBuilder.withBody(json.writeValueAsString(event).getBytes(StandardCharsets.UTF_8))
                .setContentType("application/json").setMessageId(event.eventId()).setType("TaskFinished")
                .setDeliveryMode(MessageDeliveryMode.PERSISTENT).build();
            try {
                rabbit.send(EXCHANGE, KEY, message, confirmation);
                var ack = confirmation.getFuture().get(5, TimeUnit.SECONDS);
                if (!ack.ack() || confirmation.getReturned() != null) {
                    throw new IllegalStateException("Broker rejected or returned a task event");
                }
            } catch (Exception e) {
                if (e instanceof InterruptedException) Thread.currentThread().interrupt();
                log.warn("Task event {} retained for retry", id, e);
                return;
            }
            db.update("UPDATE task_event_metadata SET published_at=? WHERE task_id=?", System.currentTimeMillis(), id);
            metrics.counter("courselens.task.events.published").increment();
            metrics.counter("courselens.task.finished", "outcome", event.status()).increment();
            log.info("Published TaskFinished taskId={}", id);
        }
    }
}
