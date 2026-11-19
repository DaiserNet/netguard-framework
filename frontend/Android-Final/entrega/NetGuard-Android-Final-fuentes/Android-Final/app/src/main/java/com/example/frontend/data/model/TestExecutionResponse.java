package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public class TestExecutionResponse {
    @SerializedName("executionId")
    private String executionId;

    @SerializedName("testCaseId")
    private String testCaseId;

    @SerializedName("nodeId")
    private String nodeId;

    @SerializedName("status")
    private ExecutionStatus status;

    @SerializedName("createdAt")
    private String createdAt;

    @SerializedName("sentAt")
    private String sentAt;

    public TestExecutionResponse() {}

    public TestExecutionResponse(String executionId, String testCaseId, String nodeId,
                                 ExecutionStatus status, String createdAt, String sentAt) {
        this.executionId = executionId;
        this.testCaseId = testCaseId;
        this.nodeId = nodeId;
        this.status = status;
        this.createdAt = createdAt;
        this.sentAt = sentAt;
    }

    public String getExecutionId() { return executionId != null ? executionId : ""; }
    public String getTestCaseId() { return testCaseId != null ? testCaseId : ""; }
    public String getNodeId() { return nodeId != null ? nodeId : ""; }
    public ExecutionStatus getStatus() { return status != null ? status : ExecutionStatus.PENDING; }
    public String getCreatedAt() { return createdAt; }
    public String getSentAt() { return sentAt; }
}
