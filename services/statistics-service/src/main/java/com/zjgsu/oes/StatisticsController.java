package com.zjgsu.oes;

import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/statistics")
class StatisticsController {
    private final StatisticsStore store;

    StatisticsController(StatisticsStore store) { this.store = store; }

    @GetMapping
    StatisticsStore.Summary progress(@RequestHeader("X-User-Id") String owner,
                                     @RequestParam(defaultValue="7") int days) {
        if (days < 1 || days > 90) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "days must be 1-90");
        }
        return store.summarize(UserScope.require(owner), days);
    }
}
