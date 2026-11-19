package com.example.frontend.data.api;

import com.example.frontend.data.model.*;
import com.google.gson.*;
import java.util.*;

/** Translation of the checked-in NestJS DTOs, independent of Android views. */
public final class BackendContracts {
    private BackendContracts() {}
    public static AuditHistoryResponse history(List<AuditHistoryItem> source, int page, int size,
            String from, String to, String node, String evaluation) {
        List<AuditHistoryItem> filtered = new ArrayList<>();
        for (AuditHistoryItem item : source) {
            if (node != null && !node.isEmpty() && !item.getNodeIds().contains(node)) continue;
            if ("PASS".equals(evaluation) && item.getResults().getPass() == 0) continue;
            if ("FAIL".equals(evaluation) && item.getResults().getFail() == 0) continue;
            if ("ERROR".equals(evaluation) && item.getResults().getError() == 0) continue;
            if (from != null && java.time.Instant.parse(item.getCreatedAt()).isBefore(java.time.Instant.parse(from))) continue;
            if (to != null && java.time.Instant.parse(item.getCreatedAt()).isAfter(java.time.Instant.parse(to))) continue;
            filtered.add(item);
        }
        int start = Math.min(filtered.size(), Math.max(0, page - 1) * size);
        return new AuditHistoryResponse(new ArrayList<>(filtered.subList(start, Math.min(filtered.size(), start + size))), filtered.size(), page, size);
    }
    public static RealtimeAuditRecord event(String event, JsonObject data, String timestamp, RealtimeAuditRecord previous) {
        if (!"execution:completed".equals(event) && !"execution:dispatched".equals(event)) return null;
        JsonObject command = data.has("command") && data.get("command").isJsonObject() ? data.getAsJsonObject("command") : data;
        String verdict = value(data, "verdict", "");
        boolean complete = "execution:completed".equals(event);
        return new RealtimeAuditRecord(value(data, "executionId", ""), value(command, "auditId", previous == null ? "" : previous.getAuditId()),
                value(data, "testCaseId", ""), value(data, "nodeId", ""), value(data, "nodeId", ""),
                value(command, "targetId", previous == null ? "" : previous.getTargetId()),
                command.has("expectedResult") ? new Gson().fromJson(command.get("expectedResult"), ExpectedResult.class) : previous == null ? null : previous.getExpectedResult(),
                data.has("observedResult") ? new Gson().fromJson(data.get("observedResult"), ExpectedResult.class) : null,
                complete ? ("ERROR".equals(verdict) ? ExecutionStatus.ERROR : ExecutionStatus.COMPLETED) : ExecutionStatus.SENT,
                verdict.isEmpty() ? null : new Gson().fromJson(new JsonPrimitive(verdict), EvaluationResult.class), timestamp);
    }
    private static String value(JsonObject object, String key, String fallback) {
        return object.has(key) && !object.get(key).isJsonNull() ? object.get(key).getAsString() : fallback;
    }
}
