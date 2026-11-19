package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.util.ArrayList;
import java.util.List;

public class AuditHistoryResponse {
    @SerializedName("items")
    private List<AuditHistoryItem> items = new ArrayList<>();

    @SerializedName("total")
    private int total;

    @SerializedName("page")
    private int page;

    @SerializedName("pageSize")
    private int pageSize;

    public AuditHistoryResponse() {}

    public AuditHistoryResponse(List<AuditHistoryItem> items, int total, int page, int pageSize) {
        this.items = items != null ? items : new ArrayList<>();
        this.total = total;
        this.page = page;
        this.pageSize = pageSize;
    }

    public List<AuditHistoryItem> getItems() { return items; }
    public int getTotal() { return total; }
    public int getPage() { return page; }
    public int getPageSize() { return pageSize; }
}
