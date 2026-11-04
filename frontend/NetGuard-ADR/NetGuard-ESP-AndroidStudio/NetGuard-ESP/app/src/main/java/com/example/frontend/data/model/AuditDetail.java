package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class AuditDetail implements Serializable {
    @SerializedName("auditId")
    private String auditId;

    @SerializedName("testCases")
    private List<AuditTestCaseDetail> testCases = new ArrayList<>();

    public AuditDetail() {}

    public AuditDetail(String auditId, List<AuditTestCaseDetail> testCases) {
        this.auditId = auditId;
        this.testCases = testCases != null ? testCases : new ArrayList<>();
    }

    public String getAuditId() { return auditId != null ? auditId : ""; }
    public List<AuditTestCaseDetail> getTestCases() { return testCases; }
}
