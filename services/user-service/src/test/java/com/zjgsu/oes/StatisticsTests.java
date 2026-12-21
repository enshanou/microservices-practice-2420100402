package com.zjgsu.oes;

import static org.junit.jupiter.api.Assertions.*;
import java.net.URI;
import java.net.http.*;
import java.time.Instant;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment=SpringBootTest.WebEnvironment.RANDOM_PORT)
class StatisticsTests {
    private static final String OWNER = "11111111-1111-1111-1111-111111111111";
    private static final String OTHER = "22222222-2222-2222-2222-222222222222";
    @Autowired StatisticsStore store;
    @Autowired ObjectMapper json;
    @LocalServerPort int port;

    @Test
    void aggregatesDeduplicatedEventsAndFillsMissingDaysPerUser() throws Exception {
        var course = BusinessEvent.parse("course.created.v1", json.writeValueAsBytes(Map.of(
            "eventId","created-1","courseId",OWNER,"ownerId",OWNER,"title","微服务")), json);
        var task = BusinessEvent.parse("task.finished.v1", json.writeValueAsBytes(Map.of(
            "eventId","finished-1","taskId",OTHER,"courseId",OWNER,"ownerId",OWNER,"title","微服务",
            "status","SUCCEEDED","processingMs",2500L,"videoSeconds",120L,"occurredAt",System.currentTimeMillis())), json);
        var priorFailure = new BusinessEvent("failed-2","TASK_FAILED",OWNER,OWNER,"",OWNER,"FAILED",
            500L,null,Instant.now().minusSeconds(86400).toEpochMilli());
        store.record(course);
        store.record(course);
        store.record(task);
        store.record(task);
        store.record(priorFailure);
        var result = json.readTree(request("/api/statistics?days=7",OWNER).body());
        assertEquals(1,result.path("coursesCreated").asLong());
        assertEquals(2,result.path("totalTasks").asLong());
        assertEquals(1,result.path("succeededTasks").asLong());
        assertEquals(1,result.path("failedTasks").asLong());
        assertEquals(1500.0,result.path("averageProcessingMs").asDouble());
        assertEquals(120,result.path("totalVideoSeconds").asLong());
        assertEquals(7,result.path("trend").size());
        assertEquals(1,result.path("trend").get(5).path("failedTasks").asLong());
        assertEquals(0,result.path("trend").get(0).path("totalTasks").asLong());
        var isolated = json.readTree(request("/api/statistics",OTHER).body());
        assertEquals(0,isolated.path("totalTasks").asLong());
        assertTrue(isolated.path("averageProcessingMs").isNull());
        assertEquals(400, request("/api/statistics?days=0",OWNER).statusCode());
        assertEquals(200, request("/api/statistics?days=90",OWNER).statusCode());
        assertEquals(400, request("/api/statistics?days=91",OWNER).statusCode());
    }

    private HttpResponse<String> request(String path, String owner) throws Exception {
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://localhost:"+port+path))
            .header("X-User-Id",owner).GET().build(),HttpResponse.BodyHandlers.ofString());
    }
}
