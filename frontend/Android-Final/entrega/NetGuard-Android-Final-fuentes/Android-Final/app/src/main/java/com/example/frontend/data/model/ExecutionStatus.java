package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum ExecutionStatus {
    @SerializedName("PENDING")
    PENDING,

    @SerializedName("SENT")
    SENT,

    @SerializedName("RECEIVED")
    RECEIVED,

    @SerializedName("RUNNING")
    RUNNING,

    @SerializedName("COMPLETED")
    COMPLETED,

    @SerializedName("ERROR")
    ERROR;

    public static ExecutionStatus fromString(String val) {
        if (val == null) return PENDING;
        try {
            return ExecutionStatus.valueOf(val.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            return PENDING;
        }
    }
}
