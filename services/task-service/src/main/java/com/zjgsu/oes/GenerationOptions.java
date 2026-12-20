package com.zjgsu.oes;

import jakarta.validation.constraints.Pattern;
import jakarta.validation.constraints.Size;

public record GenerationOptions(
        @Pattern(regexp = "brief|balanced|detailed") String detail,
        @Pattern(regexp = "default|deepseek|gpt|claude|kimi") String provider,
        @Size(max = 1000) String glossary,
        Boolean personalize) {
    static final GenerationOptions DEFAULT = new GenerationOptions("balanced", "default", "", true);

    GenerationOptions normalized() {
        return new GenerationOptions(detail == null ? "balanced" : detail, provider == null ? "default" : provider,
            glossary == null ? "" : glossary.strip(), personalize == null || personalize);
    }

}
