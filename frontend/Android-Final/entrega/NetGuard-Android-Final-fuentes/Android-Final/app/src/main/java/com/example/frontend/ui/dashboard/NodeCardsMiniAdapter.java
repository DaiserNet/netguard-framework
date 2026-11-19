package com.example.frontend.ui.dashboard;

import android.graphics.Color;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.example.frontend.R;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.NodeStatus;

import java.util.ArrayList;
import java.util.List;

public class NodeCardsMiniAdapter extends RecyclerView.Adapter<NodeCardsMiniAdapter.ViewHolder> {

    public interface OnNodeClickListener {
        void onNodeClick(Esp32Node node);
    }

    private List<Esp32Node> nodes = new ArrayList<>();
    private OnNodeClickListener listener;

    public void setNodes(List<Esp32Node> nodes) {
        this.nodes = nodes != null ? nodes : new ArrayList<>();
        notifyDataSetChanged();
    }

    public void setOnNodeClickListener(OnNodeClickListener listener) {
        this.listener = listener;
    }

    @NonNull
    @Override
    public ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_node_mini, parent, false);
        return new ViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        Esp32Node node = nodes.get(position);
        holder.tvNodeId.setText(node.getNodeId());
        holder.tvNodeDetails.setText(node.getIp() + " • " + node.getLogicalSegment());

        NodeStatus status = node.getStatus();
        holder.tvNodeStatus.setText(status.name());

        if (status == NodeStatus.ACTIVE) {
            holder.tvNodeStatus.setBackgroundResource(R.drawable.bg_badge_pass);
            holder.tvNodeStatus.setTextColor(Color.parseColor("#10B981"));
        } else if (status == NodeStatus.EXECUTING) {
            holder.tvNodeStatus.setBackgroundResource(R.drawable.bg_badge_accent);
            holder.tvNodeStatus.setTextColor(Color.parseColor("#67DDEB"));
        } else if (status == NodeStatus.ERROR) {
            holder.tvNodeStatus.setBackgroundResource(R.drawable.bg_badge_fail);
            holder.tvNodeStatus.setTextColor(Color.parseColor("#FDA4AF"));
        } else {
            holder.tvNodeStatus.setBackgroundResource(R.drawable.bg_badge_inactive);
            holder.tvNodeStatus.setTextColor(Color.parseColor("#94A3B8"));
        }

        holder.itemView.setOnClickListener(v -> {
            if (listener != null) listener.onNodeClick(node);
        });
    }

    @Override
    public int getItemCount() {
        return nodes.size();
    }

    static class ViewHolder extends RecyclerView.ViewHolder {
        TextView tvNodeId, tvNodeDetails, tvNodeStatus;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvNodeId = itemView.findViewById(R.id.tvMiniNodeId);
            tvNodeDetails = itemView.findViewById(R.id.tvMiniNodeDetails);
            tvNodeStatus = itemView.findViewById(R.id.tvMiniNodeStatus);
        }
    }
}
