package com.zjgsu.oes;

import io.micrometer.core.instrument.MeterRegistry;
import io.micrometer.core.instrument.Timer;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;
import tools.jackson.databind.ObjectMapper;

@RestController
@RequestMapping("/internal/notes")
class NoteOperations {
    record Configuration(boolean configured, String model, List<ModelProfiles.Choice> providers) {}
    record Generation(@NotBlank @Size(max = 36) String taskId, @NotBlank @Size(max = 200) String title,
                      @NotBlank @Size(max = 150) String model, @NotNull String transcript,
                      @NotNull @Valid GenerationOptions options, @NotNull @Size(max = 500) String style) {}
    record Explanation(@NotBlank @Size(max = 200) String title, @NotBlank @Size(max = 2400) String text,
                       @NotBlank @Pattern(regexp = "rephrase|example") String mode,
                       @NotBlank @Pattern(regexp = "default|deepseek|gpt|claude|kimi") String provider) {}
    record Answer(String answer) {}

    private final ModelNotes model;
    private final ObjectMapper json;
    private final MeterRegistry metrics;
    private final GenerationCache cache = new GenerationCache();

    NoteOperations(ModelNotes model, ObjectMapper json, MeterRegistry metrics) {
        this.model = model;
        this.json = json;
        this.metrics = metrics;
    }

    @GetMapping("/config")
    Configuration config() {
        return new Configuration(model.configured(), model.configured() ? model.model() : "", model.choices());
    }

    @PostMapping("/generate")
    ModelNotes.Result generate(@Valid @RequestBody Generation request) {
        return measure("generate", () -> {
            String key = fingerprint(request);
            String generated = cache.get(key);
            if (generated != null) {
                metrics.counter("note.generation.cache.hits").increment();
                return json.readValue(generated, ModelNotes.Result.class);
            }
            generated = model.generate(request);
            ModelNotes.Result result = json.readValue(generated, ModelNotes.Result.class);
            cache.put(key, generated);
            return result;
        });
    }

    @PostMapping("/explain")
    Answer explain(@Valid @RequestBody Explanation request) {
        return measure("explain", () -> new Answer(
            model.explain(request.title(), request.text(), request.mode(), request.provider())));
    }

    private <T> T measure(String operation, Supplier<T> call) {
        Timer.Sample sample = Timer.start(metrics);
        String outcome = "failure";
        try {
            T value = call.get();
            outcome = "success";
            return value;
        } catch (IllegalStateException failure) {
            throw new ResponseStatusException(HttpStatus.BAD_GATEWAY, failure.getMessage());
        } finally {
            sample.stop(Timer.builder("note.operations").tag("operation", operation)
                .tag("outcome", outcome).register(metrics));
        }
    }

    private String fingerprint(Generation request) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256").digest(json.writeValueAsBytes(request)));
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException(impossible);
        }
    }

    // A bounded per-instance cache for completed generation requests. The task
    // service remains the durable owner of accepted results and user revisions.
    private static final class GenerationCache {
        private static final int MAX_ENTRIES = 32;
        private static final int MAX_CHARS = 8_000_000;
        private final LinkedHashMap<String, String> entries = new LinkedHashMap<>(16, 0.75f, true);
        private int chars;

        synchronized String get(String key) {
            return entries.get(key);
        }

        synchronized void put(String key, String value) {
            if (value.length() > MAX_CHARS) return;
            String previous = entries.put(key, value);
            chars += value.length() - (previous == null ? 0 : previous.length());
            while (chars > MAX_CHARS || entries.size() > MAX_ENTRIES) {
                var eldest = entries.pollFirstEntry();
                chars -= eldest.getValue().length();
            }
        }
    }
}

@RestControllerAdvice
class NoteErrors {
    @ExceptionHandler(ResponseStatusException.class)
    org.springframework.http.ResponseEntity<Map<String, String>> business(ResponseStatusException error) {
        return org.springframework.http.ResponseEntity.status(error.getStatusCode())
            .body(Map.of("error", error.getReason() == null ? "笔记服务调用失败" : error.getReason()));
    }
}
