package com.zjgsu.oes;

record TaskFinished(String eventId, String taskId, String courseId, String ownerId,
                    String title, String status, Long processingMs, Long videoSeconds,
                    long occurredAt) {}
