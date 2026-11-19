package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class TopologyEdge implements Serializable {
    @SerializedName("id")
    private String id;

    @SerializedName("source")
    private String source;

    @SerializedName("target")
    private String target;

    @SerializedName("relation")
    private String relation;

    public TopologyEdge() {}

    public TopologyEdge(String id, String source, String target, String relation) {
        this.id = id;
        this.source = source;
        this.target = target;
        this.relation = relation;
    }

    public String getId() { return id != null ? id : ""; }
    public String getSource() { return source != null ? source : ""; }
    public String getTarget() { return target != null ? target : ""; }
    public String getRelation() { return relation != null ? relation : ""; }
}
