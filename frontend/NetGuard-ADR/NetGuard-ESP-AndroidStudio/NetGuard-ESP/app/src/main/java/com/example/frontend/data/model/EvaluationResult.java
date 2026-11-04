package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum EvaluationResult {
    @SerializedName("PASS")
    PASS,

    @SerializedName("FAIL")
    FAIL,

    @SerializedName("ERROR")
    ERROR;

    public static EvaluationResult fromString(String val) {
        if (val == null) return null;
        try {
            return EvaluationResult.valueOf(val.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            return null;
        }
    }
}
