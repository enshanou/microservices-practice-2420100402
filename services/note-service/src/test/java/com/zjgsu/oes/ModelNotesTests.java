package com.zjgsu.oes;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import org.junit.jupiter.api.Test;
import static org.junit.jupiter.api.Assertions.*;
import org.springframework.mock.env.MockEnvironment;
import tools.jackson.databind.ObjectMapper;

class ModelNotesTests {
    @Test void realProviderContractKeepsChunksCorrectionsAndSelectedText() throws Exception {
        var json = new ObjectMapper();
        var prompts = new CopyOnWriteArrayList<String>();
        var instructions = new CopyOnWriteArrayList<String>();
        var unavailable = new java.util.concurrent.atomic.AtomicBoolean(false);
        HttpServer upstream = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        upstream.createContext("/chat/completions", exchange -> {
            try (exchange) {
                if (unavailable.get()) {
                    exchange.sendResponseHeaders(503, -1);
                    return;
                }
                var request = json.readTree(exchange.getRequestBody());
                String prompt = request.path("messages").get(1).path("content").asText();
                prompts.add(prompt);
                instructions.add(request.path("messages").get(0).path("content").asText());
                String content;
                if (prompt.contains("选段：")) {
                    content = "例如查询注册中心。";
                } else {
                    var first = json.readTree(prompt.substring(prompt.indexOf("字幕段落：") + "字幕段落：".length()).strip()).get(0);
                    content = json.writeValueAsString(new ModelNotes.Generated("摘要",
                        List.of(new ModelNotes.Section("要点", List.of("示例"), first.path("startSeconds").asInt())),
                        List.of(new ModelNotes.Correction(0, first.path("text").asText().replace('。', '！'), false))));
                }
                byte[] response = json.writeValueAsBytes(Map.of("choices", List.of(
                    Map.of("finish_reason", "stop", "message", Map.of("content", content)))));
                exchange.sendResponseHeaders(200, response.length);
                exchange.getResponseBody().write(response);
            }
        });
        upstream.start();
        try {
            var env = new MockEnvironment().withProperty("NOTES_API_BASE_URL", "http://127.0.0.1:" + upstream.getAddress().getPort())
                .withProperty("NOTES_API_KEY", "test-key").withProperty("NOTES_MODEL", "test-model");
            var metrics = new io.micrometer.core.instrument.simple.SimpleMeterRegistry();
            var model = new ModelNotes(json, new ModelProfiles(env), metrics);
            var options = new GenerationOptions("detailed", "default", "纳科斯 → Nacos", true);
            String transcript = ("[00:00:01] " + "微服务课程。".repeat(50) + "\n").repeat(30)
                + "[00:20:00] " + "任务恢复。".repeat(50);
            var request = new NoteOperations.Generation("test-id", "微服务", "test-model", transcript, options, "保留课程例子");
            var output = json.readValue(model.generate(request), ModelNotes.Result.class);
            assertTrue(prompts.size() > 1);
            assertTrue(instructions.stream().allMatch(s -> s.contains("简体中文") && s.contains("公式")
                && s.contains("ε") && s.contains("不要猜")));
            assertTrue(prompts.getLast().contains("1200"));
            assertTrue(prompts.getFirst().contains("Nacos"));
            assertEquals(prompts.size(), output.sections().size());
            assertTrue(output.paragraphs().getFirst().text().contains("！"));
            assertFalse(output.paragraphs().getFirst().needsReview());
            assertEquals("例如查询注册中心。", model.explain("微服务", "注册中心", "example", "default"));
            assertTrue(prompts.getLast().contains("选段：注册中心"));
            assertFalse(prompts.getLast().contains("字幕段落"));
            assertEquals(prompts.size(), metrics.get("note.model.http").tag("outcome", "success").timer().count());
            assertEquals(0, metrics.get("note.model.mock.enabled").gauge().value());
            unavailable.set(true);
            assertThrows(IllegalStateException.class, () -> model.explain("微服务", "注册中心", "example", "default"));
            assertEquals(1, metrics.get("note.model.http").tag("outcome", "failure").timer().count());
        } finally {
            upstream.stop(0);
        }
    }
}
