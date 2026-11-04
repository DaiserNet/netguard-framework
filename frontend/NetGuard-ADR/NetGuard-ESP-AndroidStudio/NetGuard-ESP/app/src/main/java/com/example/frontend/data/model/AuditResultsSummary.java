package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class AuditResultsSummary implements Serializable {
    @SerializedName("PASS")
    private int pass;

    @SerializedName("FAIL")
    private int fail;

    @SerializedName("ERROR")
    private int error;

    public AuditResultsSummary() {}

    public AuditResultsSummary(int pass, int fail, int error) {
        this.pass = pass;
        this.fail = fail;
        this.error = error;
    }

    public int getPass() { return pass; }
    public int getFail() { return fail; }
    public int getError() { return error; }
}
