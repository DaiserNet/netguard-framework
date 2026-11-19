package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class AuditExecutionDetail implements Serializable {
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

    @SerializedName("expectedResult")
    private ExpectedResult expectedResult;

    @SerializedName("observedResult")
    private ExpectedResult observedResult;

    @SerializedName("durationMs")
    private Long durationMs;

    @SerializedName("updatedAt")
    private String updatedAt;

    @SerializedName("evaluation")
    private EvaluationResult evaluation;

    @SerializedName("evaluatedAt")
    private String evaluatedAt;

    @SerializedName("status")
    private ExecutionStatus status;

    @SerializedName("createdAt")
    private String createdAt;

    @SerializedName("sentAt")
    private String sentAt;

    @SerializedName("evidence")
    private List<AuditExecutionEvidence> evidence = new ArrayList<>();

    public AuditExecutionDetail() {}

    public String getExecutionId() { return executionId != null ? executionId : ""; }
    public String getTestCaseId() { return testCaseId; }
    public String getNodeId() { return nodeId; }
    public String getSourceNodeId() { return sourceNodeId; }
    public String getTargetId() { return targetId; }
    public ExpectedResult getExpectedResult() { return expectedResult; }
    public ExpectedResult getObservedResult() { return observedResult; }
    public Long getDurationMs() { return durationMs; }
    public String getUpdatedAt() { return updatedAt; }
    public EvaluationResult getEvaluation() { return evaluation; }
    public String getEvaluatedAt() { return evaluatedAt; }
    public ExecutionStatus getStatus() { return status != null ? status : ExecutionStatus.PENDING; }
    public String getCreatedAt() { return createdAt; }
    public String getSentAt() { return sentAt; }
    public List<AuditExecutionEvidence> getEvidence() { return evidence; }
}
