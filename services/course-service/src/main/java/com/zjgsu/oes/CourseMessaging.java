package com.zjgsu.oes;

import org.springframework.amqp.core.*;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

@Configuration
@ConditionalOnProperty(name = "messaging.enabled", havingValue = "true")
class CourseMessaging {
    static final String EXCHANGE = "courselens.events";
    static final String QUEUE = "courselens.user.course-notifications";
    static final String KEY = "course.created.v1";

    @Bean
    Declarables courseTopology() {
        var exchange = new DirectExchange(EXCHANGE);
        var queue = new Queue(QUEUE, true);
        var notifications = new Queue("courselens.notifications.events", true);
        var statistics = new Queue("courselens.statistics.events", true);
        return new Declarables(exchange, queue, BindingBuilder.bind(queue).to(exchange).with(KEY),
                notifications, BindingBuilder.bind(notifications).to(exchange).with(KEY),
                statistics, BindingBuilder.bind(statistics).to(exchange).with(KEY));
    }
}
