package com.zjgsu.oes;

import io.micrometer.core.instrument.MeterRegistry;
import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneOffset;
import java.util.ArrayList;
import java.util.List;
import java.util.HashMap;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;

@Service
class StatisticsStore {
    record Day(String date, long coursesCreated, long totalTasks, long succeededTasks,
               long failedTasks, long totalVideoSeconds) {}
    record Summary(long coursesCreated, long totalTasks, long succeededTasks, long failedTasks,
                   Double averageProcessingMs, long totalVideoSeconds, List<Day> trend) {}

    private static final String COUNTS = """
        COALESCE(SUM(CASE WHEN event_type='COURSE_CREATED' THEN 1 ELSE 0 END),0) AS courses,
        COALESCE(SUM(CASE WHEN event_type='TASK_SUCCEEDED' THEN 1 ELSE 0 END),0) AS succeeded,
        COALESCE(SUM(CASE WHEN event_type='TASK_FAILED' THEN 1 ELSE 0 END),0) AS failed,
        COALESCE(SUM(video_seconds),0) AS seconds
        """;

    private final JdbcTemplate db;
    private final MeterRegistry metrics;

    StatisticsStore(JdbcTemplate db, MeterRegistry metrics) {
        this.db = db;
        this.metrics = metrics;
    }

    void record(BusinessEvent event) {
        String date = Instant.ofEpochMilli(event.occurredAt()).atZone(ZoneOffset.UTC).toLocalDate().toString();
        try {
            db.update("""
                INSERT INTO learning_events(event_id,owner_id,event_type,course_id,task_id,processing_ms,video_seconds,event_date,occurred_at)
                VALUES (?,?,?,?,?,?,?,?,?)
                """, event.eventId(), UserScope.require(event.ownerId()), event.type(), event.courseId(), event.taskId(),
                event.processingMs(), event.videoSeconds(), date, event.occurredAt());
        } catch (DuplicateKeyException ignored) {
            return;
        }
        metrics.counter("courselens.events.consumed", "service", "statistics", "event_type", event.type()).increment();
    }

    Summary summarize(String owner, int days) {
        LocalDate last = LocalDate.now(ZoneOffset.UTC);
        LocalDate first = last.minusDays(days - 1L);
        var byDate = new HashMap<String, Day>();
        db.query("SELECT event_date, " + COUNTS + " FROM learning_events WHERE owner_id=? AND event_date>=? AND event_date<=? GROUP BY event_date",
            rs -> {
                String date = rs.getString("event_date");
                long succeeded = rs.getLong("succeeded");
                long failed = rs.getLong("failed");
                byDate.put(date, new Day(date, rs.getLong("courses"), succeeded + failed, succeeded, failed, rs.getLong("seconds")));
            }, owner, first.toString(), last.toString());
        var trend = new ArrayList<Day>();
        for (LocalDate date = first; !date.isAfter(last); date = date.plusDays(1)) {
            String key = date.toString();
            trend.add(byDate.getOrDefault(key, new Day(key, 0, 0, 0, 0, 0)));
        }
        return db.queryForObject("SELECT " + COUNTS + ", AVG(processing_ms) AS average_ms FROM learning_events WHERE owner_id=?",
            (rs, i) -> {
                long succeeded = rs.getLong("succeeded");
                long failed = rs.getLong("failed");
                return new Summary(rs.getLong("courses"), succeeded + failed, succeeded, failed,
                    rs.getObject("average_ms", Double.class), rs.getLong("seconds"), trend);
            }, owner);
    }
}
