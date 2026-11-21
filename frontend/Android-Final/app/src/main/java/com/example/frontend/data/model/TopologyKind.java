package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum TopologyKind {
    @SerializedName("SEGMENT")
    SEGMENT,

    @SerializedName("ASSET")
    ASSET,

    @SerializedName("ESP32")
    ESP32;

    public static TopologyKind fromString(String val) {
        if (val == null) return ASSET;
        try {
            return TopologyKind.valueOf(val.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            return ASSET;
        }
    }
}
