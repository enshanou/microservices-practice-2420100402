package com.zjgsu.oes;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.List;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.cloud.client.discovery.DiscoveryClient;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

/** HTTP client and result contract for the independently deployed note service. */
@Component
public class ModelNotes {
    public record Section(String title, List<String> points, Integer startSeconds) {
        public Section(String title, List<String> points) { this(title, points, null); }
    }
    public record Result(String summary, List<Section> sections, List<TranscriptParagraphs.Paragraph> paragraphs,
                         NoteAppearance appearance, MindMap mindMap) {
        public Result(String summary, List<Section> sections) { this(summary, sections, null, null, null); }
        public Result(String summary, List<Section> sections, List<TranscriptParagraphs.Paragraph> paragraphs) {
            this(summary, sections, paragraphs, null, null);
        }
    }
    record Choice(String id, String label, String model) {}
    record Configuration(boolean configured, String model, List<Choice> providers) {}
    record Generation(String taskId, String title, String model, String transcript,
                      GenerationOptions options, String style) {}
    record Explanation(String title, String text, String mode, String provider) {}
    record Answer(String answer) {}

    private final ObjectMapper json;
    private final DiscoveryClient discovery;
    private final HttpClient http;
    private final Duration operationTimeout;
    private final String directUrl;

    public ModelNotes(ObjectMapper json, DiscoveryClient discovery,
                      @Value("${NOTE_SERVICE_URL:}") String directUrl,
                      @Value("${NOTE_CONNECT_TIMEOUT_MS:2000}") int connectTimeout,
                      @Value("${NOTE_OPERATION_TIMEOUT_MS:1800000}") long operationTimeout) {
        this.json = json;
        this.discovery = discovery;
        this.http = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(connectTimeout)).build();
        this.operationTimeout = Duration.ofMillis(operationTimeout);
        this.directUrl = directUrl.strip().replaceAll("/+$", "");
    }

    Configuration config() {
        return json.readValue(call("/config", null, Duration.ofSeconds(5), () -> {}), Configuration.class);
    }

    public boolean configured() {
        try {
            return config().configured();
        } catch (ResponseStatusException unavailable) {
            return false;
        }
    }

    String selectedModel(GenerationOptions options) {
        Configuration config = config();
        if (config.configured()) {
            if ("default".equals(options.provider())) return config.model();
            for (Choice choice : config.providers()) {
                if (choice.id().equals(options.provider())) return choice.model();
            }
        }
        throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "所选模型尚未配置，请切换模型或检查配置");
    }

    public String generate(NoteJob job, GenerationOptions options, String style, Runnable progress) {
        var request = new Generation(job.taskId, job.title, job.model, job.transcript(), options, style);
        try {
            String response = call("/generate", request, operationTimeout, progress);
            var result = json.readValue(response, Result.class);
            if (result == null || result.summary() == null || result.sections() == null || result.sections().isEmpty()) {
                throw new IllegalStateException("笔记服务返回无效结果");
            }
            return response;
        } catch (ResponseStatusException error) {
            throw new IllegalStateException(error.getReason());
        }
    }

    public String explain(String title, String text, String mode, String provider) {
        return json.readValue(call("/explain", new Explanation(title, text, mode, provider),
            Duration.ofSeconds(100), () -> {}), Answer.class).answer();
    }

    private URI uri(String path) {
        try {
            String base = directUrl;
            if (base.isBlank()) {
                var instances = discovery.getInstances("note-service");
                if (instances == null || instances.isEmpty()) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "笔记服务尚未上线");
                }
                base = instances.getFirst().getUri().toString().replaceAll("/+$", "");
            }
            return URI.create(base + "/internal/notes" + path);
        } catch (ResponseStatusException error) {
            throw error;
        } catch (RuntimeException error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "笔记服务发现失败");
        }
    }

    private String call(String path, Object body, Duration timeout, Runnable progress) {
        var request = HttpRequest.newBuilder(uri(path)).timeout(timeout);
        if (body == null) request.GET();
        else request.header("Content-Type", "application/json")
            .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)));
        var pending = http.sendAsync(request.build(), HttpResponse.BodyHandlers.ofString());
        long deadline = System.nanoTime() + timeout.toNanos();
        try {
            while (true) {
                long remaining = deadline - System.nanoTime();
                if (remaining <= 0) {
                    throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "笔记服务请求超时");
                }
                try {
                    HttpResponse<String> response = pending.get(Math.min(remaining, TimeUnit.SECONDS.toNanos(30)), TimeUnit.NANOSECONDS);
                    if (response.statusCode() / 100 == 2) return response.body();
                    String reason = "笔记服务返回 HTTP " + response.statusCode();
                    try {
                        reason = json.readTree(response.body()).path("error").asText(reason);
                    } catch (RuntimeException ignored) {
                        // Some infrastructure error responses do not contain JSON.
                    }
                    var status = response.statusCode() == 503 ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.BAD_GATEWAY;
                    throw new ResponseStatusException(status, reason);
                } catch (TimeoutException waiting) {
                    // Long model calls operate remotely while we retain the task lease.
                    progress.run();
                }
            }
        } catch (InterruptedException error) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "笔记服务调用中断");
        } catch (ExecutionException error) {
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE, "笔记服务不可用或请求超时");
        } finally {
            if (!pending.isDone()) pending.cancel(true);
        }
    }
}
