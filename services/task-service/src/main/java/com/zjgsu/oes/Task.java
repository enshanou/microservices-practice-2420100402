package com.zjgsu.oes;
import jakarta.persistence.*;
@Entity @Table(name="processing_tasks")
@SecondaryTable(name="task_event_metadata", pkJoinColumns=@PrimaryKeyJoinColumn(name="task_id"))
public class Task {
    @Id
    @Column(length=36, nullable=false)
    public String id;
    @Column(length=36, nullable=false)
    public String courseId;
    @Column(length=16, nullable=false)
    public String status;
    @Column(length=36, nullable=true, unique=true)
    public String activeCourseId;
    @Column(length=1000, nullable=true)
    public String failureReason;
    @com.fasterxml.jackson.annotation.JsonIgnore
    @Column(table="task_event_metadata", length=36)
    String eventOwnerId;
    @com.fasterxml.jackson.annotation.JsonIgnore
    @Column(table="task_event_metadata", length=200)
    String eventCourseTitle;
    @com.fasterxml.jackson.annotation.JsonIgnore
    @Column(table="task_event_metadata")
    Long createdAt;
    @com.fasterxml.jackson.annotation.JsonIgnore
    @Column(table="task_event_metadata")
    Long finishedAt;

    @PrePersist
    void captureCreation() {
        createdAt = System.currentTimeMillis();
        captureFinish();
    }

    @PreUpdate
    void captureFinish() {
        if (finishedAt == null && ("SUCCEEDED".equals(status) || "FAILED".equals(status))) {
            finishedAt = System.currentTimeMillis();
        }
    }
}
