CREATE TABLE IF NOT EXISTS users (
 id VARCHAR(36) PRIMARY KEY, display_name VARCHAR(100) NOT NULL
);

CREATE TABLE IF NOT EXISTS course_notifications (
 event_id VARCHAR(36) PRIMARY KEY, course_id VARCHAR(36) NOT NULL,
 owner_id VARCHAR(36) NOT NULL, title VARCHAR(200) NOT NULL,
 INDEX idx_course_notifications_owner (owner_id)
);
