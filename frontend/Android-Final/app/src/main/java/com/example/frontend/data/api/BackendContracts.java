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
        if (Arrays.asList("execution.status.changed","audit.evaluated","evidence.stored").contains(event)) {
            JsonObject value=data.deepCopy();
            if(data.has("payload")&&data.get("payload").isJsonObject())for(Map.Entry<String,JsonElement> field:data.getAsJsonObject("payload").entrySet())value.add(field.getKey(),field.getValue());
            String verdict=value(value,"verdict",value(value,"evaluation",""));
            return new RealtimeAuditRecord(value(value,"executionId",""),value(value,"auditId",previous==null?"":previous.getAuditId()),value(value,"testCaseId",""),value(value,"nodeId",""),value(value,"sourceNodeId",value(value,"nodeId","")),value(value,"targetId",previous==null?"":previous.getTargetId()),
                value.has("expectedResult")&&!value.get("expectedResult").isJsonNull()?new Gson().fromJson(value.get("expectedResult"),ExpectedResult.class):previous==null?null:previous.getExpectedResult(),
                value.has("observedResult")&&!value.get("observedResult").isJsonNull()?new Gson().fromJson(value.get("observedResult"),ExpectedResult.class):previous==null?null:previous.getObservedResult(),
                ExecutionStatus.fromString(value(value,"status",previous==null?"PENDING":previous.getExecutionStatus().name())),
                verdict.isEmpty()?(previous==null?null:previous.getEvaluation()):EvaluationResult.valueOf(verdict),value(data,"occurredAt",timestamp));
        }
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
