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
