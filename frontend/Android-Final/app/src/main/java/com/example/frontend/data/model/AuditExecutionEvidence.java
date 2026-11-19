package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class AuditExecutionEvidence implements Serializable {
    @SerializedName("telemetryId")
    private String telemetryId;

    @SerializedName("eventId")
    private String eventId;

    @SerializedName("auditId")
    private String auditId;

    @SerializedName("executionId")
    private String executionId;

    @SerializedName("testCaseId")
    private String testCaseId;

    @SerializedName("nodeId")
    private String nodeId;

    @SerializedName("sourceNodeId")
    private String sourceNodeId;

    @SerializedName("targetId")
    private String targetId;

    @SerializedName("protocol")
    private String protocol;

    @SerializedName("port")
    private Integer port;

    @SerializedName("vector")
    private String vector;

    @SerializedName("expectedResult")
    private ExpectedResult expectedResult;

    @SerializedName("observedResult")
    private ExpectedResult observedResult;

    @SerializedName("durationMs")
    private long durationMs;

    @SerializedName("timestamp")
    private String timestamp;

    public AuditExecutionEvidence() {}

    public String getTelemetryId() { return telemetryId; }
    public String getEventId() { return eventId; }
    public String getAuditId() { return auditId; }
    public String getExecutionId() { return executionId; }
    public String getTestCaseId() { return testCaseId; }
    public String getNodeId() { return nodeId; }
    public String getSourceNodeId() { return sourceNodeId; }
    public String getTargetId() { return targetId; }
    public String getProtocol() { return protocol; }
    public Integer getPort() { return port; }
    public String getVector() { return vector; }
    public ExpectedResult getExpectedResult() { return expectedResult; }
    public ExpectedResult getObservedResult() { return observedResult; }
    public long getDurationMs() { return durationMs; }
    public String getTimestamp() { return timestamp; }
}
