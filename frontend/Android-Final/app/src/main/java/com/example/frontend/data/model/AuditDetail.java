package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class AuditDetail implements Serializable {
    @SerializedName("auditId")
    private String auditId;

    @SerializedName(value = "cases", alternate = {"testCases"})
    private List<AuditTestCaseDetail> testCases = new ArrayList<>();

    @SerializedName("campaign") private com.google.gson.JsonObject campaign;
    @SerializedName("metrics") private com.google.gson.JsonObject metrics;
    @SerializedName("findings") private com.google.gson.JsonArray findings;
    public String getServerSummary() {
        com.google.gson.JsonObject result = new com.google.gson.JsonObject();
        if (campaign != null) result.add("campaign", campaign);
        if (metrics != null) result.add("metrics", metrics);
        if (findings != null) result.add("findings", findings);
        return new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(result);
    }
    public AuditDetail() {}

    public AuditDetail(String auditId, List<AuditTestCaseDetail> testCases) {
        this.auditId = auditId;
        this.testCases = testCases != null ? testCases : new ArrayList<>();
    }

    public String getAuditId() { return auditId != null ? auditId : campaign != null && campaign.has("auditId") ? campaign.get("auditId").getAsString() : ""; }
    public List<AuditTestCaseDetail> getTestCases() { return testCases; }
}
