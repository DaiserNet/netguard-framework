package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class Esp32Node implements Serializable {
    @SerializedName(value="nodeType", alternate={"deviceType"}) private String deviceType;
    @SerializedName(value="architecture", alternate={"agentVersion"}) private String agentVersion;
    @SerializedName("capabilities") private java.util.List<String> capabilities;
    public String getDeviceType() { return deviceType == null ? "ESP32" : deviceType; }
    public String getAgentVersion() { return agentVersion == null ? "No declarado" : agentVersion; }
    public java.util.List<String> getCapabilities() { return capabilities == null ? java.util.Collections.emptyList() : capabilities; }
    @SerializedName(value = "nodeId", alternate = {"node_id"})
    private String nodeId;

    @SerializedName(value = "firmwareVersion", alternate = {"firmware_version"})
    private String firmwareVersion;

    @SerializedName(value = "ip", alternate = {"ipAddress"})
    private String ip;

    @SerializedName(value = "logicalSegment", alternate = {"logical_segment"})
    private String logicalSegment;

    @SerializedName("status")
    private NodeStatus status;

    @SerializedName(value = "lastActivityAt", alternate = {"last_activity_at"})
    private String lastActivityAt;

    @SerializedName(value = "errorReason", alternate = {"error_reason"})
    private String errorReason;

    @SerializedName(value = "registeredAt", alternate = {"registered_at"})
    private String registeredAt;

    public Esp32Node() {}

    public Esp32Node(String nodeId, String firmwareVersion, String ip, String logicalSegment,
                     NodeStatus status, String lastActivityAt, String errorReason, String registeredAt) {
        this.nodeId = nodeId;
        this.firmwareVersion = firmwareVersion;
        this.ip = ip;
        this.logicalSegment = logicalSegment;
        this.status = status;
        this.lastActivityAt = lastActivityAt;
        this.errorReason = errorReason;
        this.registeredAt = registeredAt;
    }

    public String getNodeId() { return nodeId != null ? nodeId : ""; }
    public void setNodeId(String nodeId) { this.nodeId = nodeId; }

    public String getFirmwareVersion() { return firmwareVersion != null ? firmwareVersion : "1.0.0"; }
    public void setFirmwareVersion(String firmwareVersion) { this.firmwareVersion = firmwareVersion; }

    public String getIp() { return ip != null ? ip : ""; }
    public void setIp(String ip) { this.ip = ip; }

    public String getLogicalSegment() { return logicalSegment != null ? logicalSegment : ""; }
    public void setLogicalSegment(String logicalSegment) { this.logicalSegment = logicalSegment; }

    public NodeStatus getStatus() { return status != null ? status : NodeStatus.INACTIVE; }
    public void setStatus(NodeStatus status) { this.status = status; }

    public String getLastActivityAt() { return lastActivityAt != null ? lastActivityAt : ""; }
    public void setLastActivityAt(String lastActivityAt) { this.lastActivityAt = lastActivityAt; }

    public String getErrorReason() { return errorReason; }
    public void setErrorReason(String errorReason) { this.errorReason = errorReason; }

    public String getRegisteredAt() { return registeredAt != null ? registeredAt : ""; }
    public void setRegisteredAt(String registeredAt) { this.registeredAt = registeredAt; }
}
