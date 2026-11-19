package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum ExpectedResult {
    @SerializedName("ALLOWED")
    ALLOWED,

    @SerializedName("BLOCKED")
    BLOCKED,

    @SerializedName("UNREACHABLE")
    UNREACHABLE;

    public static ExpectedResult fromString(String val) {
        if (val == null) return UNREACHABLE;
        try {
            return ExpectedResult.valueOf(val.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            return UNREACHABLE;
        }
    }
}
