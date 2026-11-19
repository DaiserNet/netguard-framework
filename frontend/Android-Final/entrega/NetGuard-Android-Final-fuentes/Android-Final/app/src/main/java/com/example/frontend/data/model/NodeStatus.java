package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum NodeStatus {
    @SerializedName("ACTIVE")
    ACTIVE,

    @SerializedName("INACTIVE")
    INACTIVE,

    @SerializedName("EXECUTING")
    EXECUTING,

    @SerializedName("ERROR")
    ERROR;

    public static NodeStatus fromString(String status) {
        if (status == null) return INACTIVE;
        try {
            return NodeStatus.valueOf(status.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (IllegalArgumentException e) {
            return INACTIVE;
        }
    }
}
