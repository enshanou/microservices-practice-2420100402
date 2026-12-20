package com.zjgsu.oes;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import tools.jackson.databind.ObjectMapper;

@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT, properties = {
    "NOTES_MOCK_ENABLED=true",
    "spring.cloud.nacos.discovery.enabled=false",
    "spring.cloud.service-registry.auto-registration.enabled=false"
})
class NoteApiTests {
    @LocalServerPort int port;
    private final ObjectMapper json = new ObjectMapper();

    private HttpResponse<String> post(String path, Object value) throws Exception {
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(value))).build(),
            HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> get(String path) throws Exception {
        return HttpClient.newHttpClient().send(HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path))
            .GET().build(), HttpResponse.BodyHandlers.ofString());
    }

    @Test void localModelGeneratesReviewsExplainsAndExportsMetrics() throws Exception {
        var configuration = get("/internal/notes/config");
        assertEquals(200, configuration.statusCode(), configuration.body());
        assertEquals("local-transcript-mock", json.readTree(configuration.body()).path("model").asText());
        String transcript = "[00:00:01] " + "服务发现。".repeat(50) + "\n";
        transcript = transcript.repeat(80) + "[00:20:00] 网关处理请求。";
        var request = new NoteOperations.Generation("11111111-1111-1111-1111-111111111111", "微服务",
            "local-transcript-mock", transcript, GenerationOptions.DEFAULT, "");
        var generated = post("/internal/notes/generate", request);
        assertEquals(200, generated.statusCode(), generated.body());
        var result = json.readValue(generated.body(), ModelNotes.Result.class);
        assertTrue(result.sections().size() > 2);
        assertEquals(1200, result.paragraphs().getLast().startSeconds());
        assertTrue(result.paragraphs().getFirst().needsReview());
        assertTrue(result.paragraphs().getLast().text().contains("网关"));
        assertNotNull(result.mindMap());
        assertEquals(generated.body(), post("/internal/notes/generate", request).body());
        var invalid = new NoteOperations.Generation(request.taskId(), request.title(), "wrong-model",
            transcript, request.options(), "");
        assertEquals(502, post("/internal/notes/generate", invalid).statusCode());

        var answer = post("/internal/notes/explain", new NoteOperations.Explanation("微服务", "注册中心", "example", "default"));
        assertEquals(200, answer.statusCode(), answer.body());
        assertTrue(json.readTree(answer.body()).path("answer").asText().contains("注册中心"));

        var metrics = get("/actuator/prometheus");
        assertEquals(200, metrics.statusCode());
        assertTrue(metrics.body().lines().anyMatch(line -> line.startsWith("note_operations_seconds_count") && line.contains("generate") && line.contains("success") && (line.endsWith(" 2") || line.endsWith(" 2.0"))), metrics.body());
        assertTrue(metrics.body().lines().anyMatch(line -> line.startsWith("note_operations_seconds_count") && line.contains("generate") && line.contains("failure") && (line.endsWith(" 1") || line.endsWith(" 1.0"))), metrics.body());
        assertTrue(metrics.body().contains("note_generation_cache_hits_total 1.0"), metrics.body());
        assertTrue(metrics.body().contains("note_model_mock_enabled 1.0"), metrics.body());
        assertFalse(metrics.body().contains("note_model_http_seconds_count"), metrics.body());
    }
}
