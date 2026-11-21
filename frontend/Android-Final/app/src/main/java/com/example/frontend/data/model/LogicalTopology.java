package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

public class LogicalTopology implements Serializable {
    @SerializedName("nodes")
    private List<TopologyNode> nodes = new ArrayList<>();

    @SerializedName("edges")
    private List<TopologyEdge> edges = new ArrayList<>();

    public LogicalTopology() {}

    public LogicalTopology(List<TopologyNode> nodes, List<TopologyEdge> edges) {
        this.nodes = nodes != null ? nodes : new ArrayList<>();
        this.edges = edges != null ? edges : new ArrayList<>();
    }

    public List<TopologyNode> getNodes() { return nodes; }
    public void setNodes(List<TopologyNode> nodes) { this.nodes = nodes; }

    public List<TopologyEdge> getEdges() { return edges; }
    public void setEdges(List<TopologyEdge> edges) { this.edges = edges; }
}
