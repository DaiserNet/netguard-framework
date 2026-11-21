package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class AuditHistoryItem implements Serializable {
    @SerializedName("auditId")
    private String auditId;

    @SerializedName("createdAt")
    private String createdAt;

    @SerializedName(value = "sourceNodes", alternate = {"nodeIds"})
    private List<String> nodeIds = new ArrayList<>();

    @SerializedName(value = "totalCases", alternate = {"testCaseCount"})
    private int testCaseCount;

    @SerializedName(value = "totalExecutions", alternate = {"executionCount"})
    private int executionCount;

    @SerializedName(value = "summary", alternate = {"results"})
    private AuditResultsSummary results;

    public AuditHistoryItem() {}

    public AuditHistoryItem(String auditId, String createdAt, List<String> nodeIds,
                            int testCaseCount, int executionCount, AuditResultsSummary results) {
        this.auditId = auditId;
        this.createdAt = createdAt;
        this.nodeIds = nodeIds != null ? nodeIds : new ArrayList<>();
        this.testCaseCount = testCaseCount;
        this.executionCount = executionCount;
        this.results = results != null ? results : new AuditResultsSummary(0, 0, 0);
    }

    public String getAuditId() { return auditId != null ? auditId : ""; }
    public String getCreatedAt() { return createdAt != null ? createdAt : ""; }
    public List<String> getNodeIds() { return nodeIds; }
    public int getTestCaseCount() { return testCaseCount; }
    public int getExecutionCount() { return executionCount; }
    public AuditResultsSummary getResults() { return results != null ? results : new AuditResultsSummary(0,0,0); }
}
