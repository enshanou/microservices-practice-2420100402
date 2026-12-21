package com.zjgsu.oes;

import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.stereotype.Component;
import tools.jackson.databind.ObjectMapper;

@Component
@ConditionalOnProperty(name = "messaging.enabled", havingValue = "true")
class LearningEventListener {
    private final NotificationStore notifications;
    private final StatisticsStore statistics;
    private final ObjectMapper json;

    LearningEventListener(NotificationStore notifications, StatisticsStore statistics, ObjectMapper json) {
        this.notifications = notifications;
        this.statistics = statistics;
        this.json = json;
    }

    @RabbitListener(queues = CourseMessaging.NOTIFICATIONS, autoStartup = "${notifications.consumer.enabled:true}")
    public void notifyUser(Message message) {
        notifications.record(parse(message));
    }

    @RabbitListener(queues = CourseMessaging.STATISTICS)
    public void updateStatistics(Message message) {
        statistics.record(parse(message));
    }

    private BusinessEvent parse(Message message) {
        try {
            var event = BusinessEvent.parse(message.getMessageProperties().getReceivedRoutingKey(), message.getBody(), json);
            UserScope.require(event.ownerId());
            return event;
        } catch (RuntimeException e) {
            throw new AmqpRejectAndDontRequeueException("Malformed CourseLens event", e);
        }
    }
}
