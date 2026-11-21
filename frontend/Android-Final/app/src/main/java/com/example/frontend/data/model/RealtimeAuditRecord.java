package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class RealtimeAuditRecord implements Serializable {
    @SerializedName("executionId")
    private String executionId;

    @SerializedName("auditId")
    private String auditId;

    @SerializedName("testCaseId")
    private String testCaseId;

    @SerializedName("nodeId")
    private String nodeId;

    @SerializedName("sourceNodeId")
    private String sourceNodeId;

    @SerializedName("targetId")
    private String targetId;

    @SerializedName("expectedResult")
    private ExpectedResult expectedResult;

    @SerializedName("observedResult")
    private ExpectedResult observedResult;

    @SerializedName("executionStatus")
    private ExecutionStatus executionStatus;

    @SerializedName("evaluation")
    private EvaluationResult evaluation;

    @SerializedName("timestamp")
    private String timestamp;

    public RealtimeAuditRecord() {}

    public RealtimeAuditRecord(String executionId, String auditId, String testCaseId, String nodeId,
                               String sourceNodeId, String targetId, ExpectedResult expectedResult,
                               ExpectedResult observedResult, ExecutionStatus executionStatus,
                               EvaluationResult evaluation, String timestamp) {
        this.executionId = executionId;
        this.auditId = auditId;
        this.testCaseId = testCaseId;
        this.nodeId = nodeId;
        this.sourceNodeId = sourceNodeId;
        this.targetId = targetId;
        this.expectedResult = expectedResult;
        this.observedResult = observedResult;
        this.executionStatus = executionStatus;
        this.evaluation = evaluation;
        this.timestamp = timestamp;
    }

    public String getExecutionId() { return executionId != null ? executionId : ""; }
    public String getAuditId() { return auditId != null ? auditId : ""; }
    public String getTestCaseId() { return testCaseId != null ? testCaseId : ""; }
    public String getNodeId() { return nodeId != null ? nodeId : ""; }
    public String getSourceNodeId() { return sourceNodeId != null ? sourceNodeId : nodeId; }
    public String getTargetId() { return targetId != null ? targetId : ""; }
    public ExpectedResult getExpectedResult() { return expectedResult; }
    public ExpectedResult getObservedResult() { return observedResult; }
    public ExecutionStatus getExecutionStatus() { return executionStatus != null ? executionStatus : ExecutionStatus.PENDING; }
    public EvaluationResult getEvaluation() { return evaluation; }
    public String getTimestamp() { return timestamp != null ? timestamp : ""; }

    public void setExecutionStatus(ExecutionStatus executionStatus) { this.executionStatus = executionStatus; }
    public void setObservedResult(ExpectedResult observedResult) { this.observedResult = observedResult; }
    public void setEvaluation(EvaluationResult evaluation) { this.evaluation = evaluation; }
    public void setTimestamp(String timestamp) { this.timestamp = timestamp; }
}
