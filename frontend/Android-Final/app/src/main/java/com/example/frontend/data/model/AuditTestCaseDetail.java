package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class AuditTestCaseDetail implements Serializable {
    @SerializedName("id")
    private String id;

    @SerializedName("auditId")
    private String auditId;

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

    @SerializedName("createdAt")
    private String createdAt;

    @SerializedName("executions")
    private List<AuditExecutionDetail> executions = new ArrayList<>();

    @SerializedName("latestExecution")
    private com.google.gson.JsonObject latestExecution;
    public com.google.gson.JsonObject getLatestExecution() { return latestExecution; }
    public AuditTestCaseDetail() {}

    public String getId() { return id != null ? id : ""; }
    public String getAuditId() { return auditId; }
    public String getSourceNodeId() { return sourceNodeId; }
    public String getTargetId() { return targetId; }
    public String getProtocol() { return protocol; }
    public Integer getPort() { return port; }
    public String getVector() { return vector; }
    public ExpectedResult getExpectedResult() { return expectedResult; }
    public String getCreatedAt() { return createdAt; }
    public List<AuditExecutionDetail> getExecutions() { return executions; }
}
