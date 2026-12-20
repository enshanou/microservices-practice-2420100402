package com.zjgsu.oes;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.net.http.*;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class NotificationTests {
    private static final String OWNER = "11111111-1111-1111-1111-111111111111";
    private static final String OTHER = "22222222-2222-2222-2222-222222222222";
    @Autowired NotificationStore store;
    @Autowired ObjectMapper json;
    @LocalServerPort int port;

    @Test
    void consumesOriginalCourseAndTaskEventsOnceAndScopesReadActions() throws Exception {
        var course = BusinessEvent.parse("course.created.v1", json.writeValueAsBytes(java.util.Map.of(
            "eventId","created-1","courseId",OWNER,"ownerId",OWNER,"title","微服务")), json);
        var task = BusinessEvent.parse("task.finished.v1", json.writeValueAsBytes(java.util.Map.of(
            "eventId","finished-1","taskId",OTHER,"courseId",OWNER,"ownerId",OWNER,"title","微服务",
            "status","SUCCEEDED","processingMs",2500L,"videoSeconds",120L,"occurredAt",System.currentTimeMillis())), json);
        store.record(course);
        store.record(course);
        store.record(task);
        store.record(task);
        assertEquals(2, json.readTree(request("GET", "/api/notifications", OWNER).body()).size());
        assertEquals(2, json.readTree(request("GET", "/api/notifications/unread", OWNER).body()).path("count").asInt());
        assertEquals(0, json.readTree(request("GET", "/api/notifications", OTHER).body()).size());
        assertEquals(404, request("PATCH","/api/notifications/created-1/read",OTHER).statusCode());
        assertTrue(json.readTree(request("PATCH","/api/notifications/created-1/read",OWNER).body()).path("read").asBoolean());
        store.record(course);
        assertEquals(1, store.unread(OWNER));
        assertEquals(1, json.readTree(request("PATCH","/api/notifications/read-all",OWNER).body()).path("count").asInt());
        assertEquals(0, store.unread(OWNER));
        assertEquals(400, request("GET","/api/notifications","invalid").statusCode());
    }

    private HttpResponse<String> request(String method, String path, String owner) throws Exception {
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:"+port+path))
            .header("X-User-Id",owner).method(method,HttpRequest.BodyPublishers.noBody()).build(),HttpResponse.BodyHandlers.ofString());
    }
}
