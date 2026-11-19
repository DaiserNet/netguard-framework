package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class TopologyNode implements Serializable {
    @SerializedName("id")
    private String id;

    @SerializedName("resourceId")
    private String resourceId;

    @SerializedName("kind")
    private TopologyKind kind;

    @SerializedName("label")
    private String label;

    @SerializedName("type")
    private String type;

    @SerializedName("segmentId")
    private String segmentId;

    @SerializedName("status")
    private NodeStatus status;

    @SerializedName("logicalSegment")
    private String logicalSegment;

    @SerializedName("ip")
    private String ip;

    @SerializedName("cidr")
    private String cidr;

    public TopologyNode() {}

    public TopologyNode(String id, String resourceId, TopologyKind kind, String label,
                        String type, String segmentId, NodeStatus status,
                        String logicalSegment, String ip, String cidr) {
        this.id = id;
        this.resourceId = resourceId;
        this.kind = kind;
        this.label = label;
        this.type = type;
        this.segmentId = segmentId;
        this.status = status;
        this.logicalSegment = logicalSegment;
        this.ip = ip;
        this.cidr = cidr;
    }

    public String getId() { return id != null ? id : ""; }
    public void setId(String id) { this.id = id; }

    public String getResourceId() { return resourceId != null ? resourceId : ""; }
    public void setResourceId(String resourceId) { this.resourceId = resourceId; }

    public TopologyKind getKind() { return kind != null ? kind : TopologyKind.ASSET; }
    public void setKind(TopologyKind kind) { this.kind = kind; }

    public String getLabel() { return label != null ? label : ""; }
    public void setLabel(String label) { this.label = label; }

    public String getType() { return type; }
    public void setType(String type) { this.type = type; }

    public String getSegmentId() { return segmentId; }
    public void setSegmentId(String segmentId) { this.segmentId = segmentId; }

    public NodeStatus getStatus() { return status; }
    public void setStatus(NodeStatus status) { this.status = status; }

    public String getLogicalSegment() { return logicalSegment; }
    public void setLogicalSegment(String logicalSegment) { this.logicalSegment = logicalSegment; }

    public String getIp() { return ip; }
    public void setIp(String ip) { this.ip = ip; }

    public String getCidr() { return cidr; }
    public void setCidr(String cidr) { this.cidr = cidr; }
}
