package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public enum TestVector {
    @SerializedName("CONNECTIVITY")
    CONNECTIVITY,

    @SerializedName("RECONNAISSANCE")
    RECONNAISSANCE,

    @SerializedName("HID")
    HID, TLS_AUDIT, TCP_CONNECT, TCP_PORT_CHECK, LIMITED_RECON, DNS_CHECK, TLS_CHECK, PCAP;

    public static TestVector fromString(String val) {
        if (val == null) return CONNECTIVITY;
        try {
            return TestVector.valueOf(val.trim().toUpperCase(java.util.Locale.ROOT));
        } catch (Exception e) {
            return CONNECTIVITY;
        }
    }
}
