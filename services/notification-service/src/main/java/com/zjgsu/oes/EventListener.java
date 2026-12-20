package com.zjgsu.oes;

import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.*;
import org.springframework.amqp.rabbit.annotation.RabbitListener;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import tools.jackson.databind.ObjectMapper;

@Configuration
@ConditionalOnProperty(name = "messaging.enabled", havingValue = "true")
class EventListener {
    static final String QUEUE = "courselens.notifications.events";
    private final NotificationStore store;
    private final ObjectMapper json;

    EventListener(NotificationStore store, ObjectMapper json) {
        this.store = store;
        this.json = json;
    }

    @Bean
    Declarables eventTopology() {
        var exchange = new DirectExchange("courselens.events");
        var queue = new Queue(QUEUE, true);
        return new Declarables(exchange, queue,
            BindingBuilder.bind(queue).to(exchange).with("course.created.v1"),
            BindingBuilder.bind(queue).to(exchange).with("task.finished.v1"));
    }

    @RabbitListener(queues = QUEUE)
    public void consume(Message message) {
        BusinessEvent event;
        try {
            event = BusinessEvent.parse(message.getMessageProperties().getReceivedRoutingKey(), message.getBody(), json);
            UserScope.require(event.ownerId());
        } catch (RuntimeException e) {
            throw new AmqpRejectAndDontRequeueException("Malformed CourseLens event", e);
        }
        // A failed database write throws back to the container, and RabbitMQ redelivers.
        store.record(event);
    }
}
