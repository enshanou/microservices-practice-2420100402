CREATE TABLE IF NOT EXISTS users (
 id VARCHAR(36) PRIMARY KEY, display_name VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS course_notifications (
 event_id VARCHAR(36) PRIMARY KEY, course_id VARCHAR(36) NOT NULL,
 owner_id VARCHAR(36) NOT NULL, title VARCHAR(200) NOT NULL,
 INDEX idx_course_notifications_owner (owner_id)
);

CREATE TABLE IF NOT EXISTS notifications (
 event_id VARCHAR(100) PRIMARY KEY,
 owner_id VARCHAR(36) NOT NULL,
 event_type VARCHAR(32) NOT NULL,
 course_id VARCHAR(36) NOT NULL,
 task_id VARCHAR(36),
 title VARCHAR(200) NOT NULL,
 message VARCHAR(500) NOT NULL,
 created_at BIGINT NOT NULL,
 read_at BIGINT
);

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
