package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class TestCase implements Serializable {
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
    private TestVector vector;

    @SerializedName("expectedResult")
    private ExpectedResult expectedResult;

    @SerializedName("createdAt")
    private String createdAt;

    public TestCase() {}

    public TestCase(String id, String auditId, String sourceNodeId, String targetId,
                    String protocol, Integer port, TestVector vector, ExpectedResult expectedResult, String createdAt) {
        this.id = id;
        this.auditId = auditId;
        this.sourceNodeId = sourceNodeId;
        this.targetId = targetId;
        this.protocol = protocol;
        this.port = port;
        this.vector = vector;
        this.expectedResult = expectedResult;
        this.createdAt = createdAt;
    }

    public String getId() { return id != null ? id : ""; }
    public void setId(String id) { this.id = id; }

    public String getAuditId() { return auditId != null ? auditId : ""; }
    public void setAuditId(String auditId) { this.auditId = auditId; }

    public String getSourceNodeId() { return sourceNodeId != null ? sourceNodeId : ""; }
    public void setSourceNodeId(String sourceNodeId) { this.sourceNodeId = sourceNodeId; }

    public String getTargetId() { return targetId != null ? targetId : ""; }
    public void setTargetId(String targetId) { this.targetId = targetId; }

    public String getProtocol() { return protocol != null ? protocol : "TCP"; }
    public void setProtocol(String protocol) { this.protocol = protocol; }

    public Integer getPort() { return port; }
    public void setPort(Integer port) { this.port = port; }

    public TestVector getVector() { return vector != null ? vector : TestVector.CONNECTIVITY; }
    public void setVector(TestVector vector) { this.vector = vector; }

    public ExpectedResult getExpectedResult() { return expectedResult != null ? expectedResult : ExpectedResult.ALLOWED; }
    public void setExpectedResult(ExpectedResult expectedResult) { this.expectedResult = expectedResult; }

    public String getCreatedAt() { return createdAt != null ? createdAt : ""; }
    public void setCreatedAt(String createdAt) { this.createdAt = createdAt; }
}
