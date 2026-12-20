package com.zjgsu.oes;

import static org.junit.jupiter.api.Assertions.*;
import java.util.UUID;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;

@SpringBootTest
class TaskEventTests {
    @Autowired TaskRepository tasks;
    @Autowired VideoRepository videos;
    @Autowired JdbcTemplate db;

    @Test
    void terminalTransitionCapturesEventInSameCommitAndPreservesVideoDuration() {
        var task = new Task();
        task.id = UUID.randomUUID().toString();
        task.courseId = UUID.randomUUID().toString();
        task.eventOwnerId = UUID.randomUUID().toString();
        task.eventCourseTitle = "微服务";
        task.status = "PENDING";
        task.activeCourseId = task.courseId;
        tasks.saveAndFlush(task);
        var video = new VideoJob();
        video.taskId = task.id;
        video.fileName = "lecture.mp4";
        video.title = "微服务";
        video.queuedAt = System.currentTimeMillis();
        video.durationSeconds = 120L;
        videos.saveAndFlush(video);
        try {
            var persisted = tasks.findById(task.id).orElseThrow();
            assertNotNull(persisted.createdAt);
            assertNull(persisted.finishedAt);
            persisted.status = "SUCCEEDED";
            persisted.activeCourseId = null;
            tasks.saveAndFlush(persisted);
            var metadata = db.queryForMap("SELECT * FROM task_event_metadata WHERE task_id=?", task.id);
            assertNotNull(metadata.get("finished_at"));
            assertTrue(((Number) metadata.get("finished_at")).longValue() >= ((Number) metadata.get("created_at")).longValue());
            assertEquals(task.eventOwnerId, metadata.get("event_owner_id"));
            assertNull(metadata.get("published_at"));
            assertEquals(120L, videos.findById(task.id).orElseThrow().durationSeconds);
        } finally {
            videos.deleteById(task.id);
            tasks.deleteById(task.id);
        }
    }
}
