package com.zjgsu.oes;

import static org.junit.jupiter.api.Assertions.*;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.amqp.AmqpRejectAndDontRequeueException;
import org.springframework.amqp.core.Message;
import org.springframework.amqp.core.MessageProperties;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class LearningEventTests {
    private static final String OWNER = "55555555-5555-4555-8555-555555555555";
    @Autowired NotificationStore notifications;
    @Autowired StatisticsStore statistics;
    @Autowired ObjectMapper json;

    @Test
    void independentConsumersCanCatchUpAndPreserveReadState() {
        var listener = new LearningEventListener(notifications, statistics, json);
        var headers = new MessageProperties();
        headers.setReceivedRoutingKey("course.created.v1");
        var message = new Message(json.writeValueAsBytes(Map.of("eventId","created-5","courseId",OWNER,
            "ownerId",OWNER,"title","课程")),headers);
        listener.updateStatistics(message);
        listener.updateStatistics(message);
        assertEquals(1,statistics.summarize(OWNER,7).coursesCreated());
        assertEquals(0,notifications.unread(OWNER));
        listener.notifyUser(message);
        assertEquals(1,notifications.unread(OWNER));
        notifications.markRead(OWNER,"created-5");
        listener.notifyUser(message);
        assertEquals(0,notifications.unread(OWNER));
        assertEquals(1,notifications.list(OWNER).size());
        headers.setReceivedRoutingKey("invalid");
        assertThrows(AmqpRejectAndDontRequeueException.class,()->listener.updateStatistics(message));
        assertThrows(AmqpRejectAndDontRequeueException.class,()->listener.notifyUser(message));
    }
}
