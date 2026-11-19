package com.example.frontend.data.model;

import java.io.Serializable;

public class AuditPath implements Serializable {
    private String originNodeId;
    private String originSegmentId;
    private String targetAssetId;
    private String targetSegmentId;

    public AuditPath() {}

    public AuditPath(String originNodeId, String originSegmentId, String targetAssetId, String targetSegmentId) {
        this.originNodeId = originNodeId;
        this.originSegmentId = originSegmentId;
        this.targetAssetId = targetAssetId;
        this.targetSegmentId = targetSegmentId;
    }

    public String getOriginNodeId() { return originNodeId; }
    public void setOriginNodeId(String originNodeId) { this.originNodeId = originNodeId; }

    public String getOriginSegmentId() { return originSegmentId; }
    public void setOriginSegmentId(String originSegmentId) { this.originSegmentId = originSegmentId; }

    public String getTargetAssetId() { return targetAssetId; }
    public void setTargetAssetId(String targetAssetId) { this.targetAssetId = targetAssetId; }

    public String getTargetSegmentId() { return targetSegmentId; }
    public void setTargetSegmentId(String targetSegmentId) { this.targetSegmentId = targetSegmentId; }
}
