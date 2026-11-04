package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public class CreateTestCaseRequest {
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

    public CreateTestCaseRequest(String auditId, String sourceNodeId, String targetId,
                                 String protocol, Integer port, TestVector vector, ExpectedResult expectedResult) {
        this.auditId = auditId;
        this.sourceNodeId = sourceNodeId;
        this.targetId = targetId;
        this.protocol = protocol;
        this.port = port;
        this.vector = vector;
        this.expectedResult = expectedResult;
    }

    public String getAuditId() { return auditId; }
    public String getSourceNodeId() { return sourceNodeId; }
    public String getTargetId() { return targetId; }
    public String getProtocol() { return protocol; }
    public Integer getPort() { return port; }
    public TestVector getVector() { return vector; }
    public ExpectedResult getExpectedResult() { return expectedResult; }
}
