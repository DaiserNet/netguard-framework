package com.example.frontend.ui.nodes;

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
import com.example.frontend.util.TimeAgo;

import java.util.ArrayList;
import java.util.List;

public class NodeAdapter extends RecyclerView.Adapter<NodeAdapter.ViewHolder> {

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
        View view = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_node_card, parent, false);
        return new ViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        Esp32Node node = nodes.get(position);
        holder.tvNodeId.setText(node.getNodeId());
        holder.tvNodeIp.setText(node.getIp());
        holder.tvNodeSegment.setText(node.getLogicalSegment());
        holder.tvNodeFirmware.setText(node.getDeviceType() + " · v" + node.getFirmwareVersion());
        holder.tvNodeLastActivity.setText(TimeAgo.format(node.getLastActivityAt()));

        NodeStatus status = node.getStatus();
        holder.tvNodeStatusBadge.setText(status.name());

        if (status == NodeStatus.ACTIVE) {
            holder.tvNodeStatusBadge.setBackgroundResource(R.drawable.bg_badge_pass);
            holder.tvNodeStatusBadge.setTextColor(Color.parseColor("#10B981"));
            holder.tvNodeErrorReason.setVisibility(View.GONE);
        } else if (status == NodeStatus.EXECUTING) {
            holder.tvNodeStatusBadge.setBackgroundResource(R.drawable.bg_badge_accent);
            holder.tvNodeStatusBadge.setTextColor(Color.parseColor("#67DDEB"));
            holder.tvNodeErrorReason.setVisibility(View.GONE);
        } else if (status == NodeStatus.ERROR) {
            holder.tvNodeStatusBadge.setBackgroundResource(R.drawable.bg_badge_fail);
            holder.tvNodeStatusBadge.setTextColor(Color.parseColor("#FDA4AF"));
            if (node.getErrorReason() != null && !node.getErrorReason().isEmpty()) {
                holder.tvNodeErrorReason.setVisibility(View.VISIBLE);
                holder.tvNodeErrorReason.setText("⚠️ " + node.getErrorReason());
            } else {
                holder.tvNodeErrorReason.setVisibility(View.GONE);
            }
        } else {
            holder.tvNodeStatusBadge.setBackgroundResource(R.drawable.bg_badge_inactive);
            holder.tvNodeStatusBadge.setTextColor(Color.parseColor("#94A3B8"));
            holder.tvNodeErrorReason.setVisibility(View.GONE);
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
        TextView tvNodeId, tvNodeStatusBadge, tvNodeIp, tvNodeSegment, tvNodeFirmware, tvNodeLastActivity, tvNodeErrorReason;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvNodeId = itemView.findViewById(R.id.tvNodeId);
            tvNodeStatusBadge = itemView.findViewById(R.id.tvNodeStatusBadge);
            tvNodeIp = itemView.findViewById(R.id.tvNodeIp);
            tvNodeSegment = itemView.findViewById(R.id.tvNodeSegment);
            tvNodeFirmware = itemView.findViewById(R.id.tvNodeFirmware);
            tvNodeLastActivity = itemView.findViewById(R.id.tvNodeLastActivity);
            tvNodeErrorReason = itemView.findViewById(R.id.tvNodeErrorReason);
        }
    }
}
