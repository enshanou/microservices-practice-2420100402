package com.zjgsu.oes;

import io.micrometer.core.instrument.Gauge;
import io.micrometer.core.instrument.MeterRegistry;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

@Component
class TaskMetrics {
    private final JdbcTemplate jdbc;
    private final Map<String, AtomicLong> counts = Map.of(
        "PENDING", new AtomicLong(), "RUNNING", new AtomicLong(),
        "SUCCEEDED", new AtomicLong(), "FAILED", new AtomicLong());

    TaskMetrics(JdbcTemplate jdbc, MeterRegistry registry) {
        this.jdbc = jdbc;
        counts.forEach((status, value) ->
            Gauge.builder("courselens.tasks", value, AtomicLong::get)
                .description("Tasks persisted in this state, across all replicas")
                .tag("status", status).register(registry));
    }

    @Scheduled(initialDelay = 2000, fixedDelay = 5000)
    void refresh() {
        var snapshot = new java.util.HashMap<String, Long>();
        jdbc.query("SELECT status, COUNT(*) FROM processing_tasks GROUP BY status",
            (org.springframework.jdbc.core.RowCallbackHandler) row ->
                snapshot.put(row.getString(1), row.getLong(2)));
        counts.forEach((status, value) -> value.set(snapshot.getOrDefault(status, 0L)));
    }
}
