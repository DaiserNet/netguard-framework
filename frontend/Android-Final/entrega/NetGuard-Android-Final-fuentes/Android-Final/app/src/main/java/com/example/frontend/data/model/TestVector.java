package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum TestVector {
    @SerializedName("CONNECTIVITY")
    CONNECTIVITY,

    @SerializedName("RECONNAISSANCE")
    RECONNAISSANCE,

    @SerializedName("HID")
    HID;

    public static TestVector fromString(String val) {
        if (val == null) return CONNECTIVITY;
        try {
            return TestVector.valueOf(val.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            return CONNECTIVITY;
        }
    }
}
