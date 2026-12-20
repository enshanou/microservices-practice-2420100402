CREATE TABLE IF NOT EXISTS learning_events (
 event_id VARCHAR(100) PRIMARY KEY,
 owner_id VARCHAR(36) NOT NULL,
 event_type VARCHAR(32) NOT NULL,
 course_id VARCHAR(36) NOT NULL,
 task_id VARCHAR(36),
 processing_ms BIGINT,
 video_seconds BIGINT,
 event_date VARCHAR(10) NOT NULL,
 occurred_at BIGINT NOT NULL
);
