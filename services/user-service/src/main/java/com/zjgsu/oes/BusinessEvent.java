package com.zjgsu.oes;

import java.util.Set;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

record BusinessEvent(String eventId, String type, String courseId, String ownerId, String title,
                     String taskId, String status, Long processingMs, Long videoSeconds, long occurredAt) {
    static BusinessEvent parse(String route, byte[] payload, ObjectMapper json) {
        JsonNode body = json.readTree(payload);
        String eventId = required(body, "eventId", 100);
        String courseId = required(body, "courseId", 36);
        String ownerId = required(body, "ownerId", 36);
        String title = body.path("title").asText("");
        if (title.length() > 200) throw new IllegalArgumentException("Invalid title");
        if ("course.created.v1".equals(route)) {
            return new BusinessEvent(eventId, "COURSE_CREATED", courseId, ownerId, title,
                null, null, null, null, System.currentTimeMillis());
        }
        if (!"task.finished.v1".equals(route)) throw new IllegalArgumentException("Unexpected routing key");
        String status = required(body, "status", 16);
        if (!Set.of("SUCCEEDED", "FAILED").contains(status)) throw new IllegalArgumentException("Not terminal");
        long occurredAt = body.path("occurredAt").asLong();
        if (occurredAt <= 0) throw new IllegalArgumentException("Invalid timestamp");
        return new BusinessEvent(eventId, "TASK_" + status, courseId, ownerId, title,
            required(body, "taskId", 36), status, nonnegative(body, "processingMs"),
            nonnegative(body, "videoSeconds"), occurredAt);
    }

    private static String required(JsonNode body, String field, int max) {
        String value = body.path(field).asText("");
        if (value.isBlank() || value.length() > max) throw new IllegalArgumentException("Invalid " + field);
        return value;
    }

    private static Long nonnegative(JsonNode body, String field) {
        JsonNode node = body.path(field);
        if (node.isNull() || node.isMissingNode()) return null;
        if (!node.isIntegralNumber() || node.asLong() < 0) throw new IllegalArgumentException("Invalid " + field);
        return node.asLong();
    }
}
