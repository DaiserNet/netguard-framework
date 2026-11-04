package com.example.frontend.ui.audits;

import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.example.frontend.R;
import com.example.frontend.data.model.AuditHistoryItem;
import com.example.frontend.util.TimeAgo;

import java.util.ArrayList;
import java.util.List;

public class AuditHistoryAdapter extends RecyclerView.Adapter<AuditHistoryAdapter.ViewHolder> {

    public interface OnAuditClickListener {
        void onAuditClick(AuditHistoryItem item);
    }

    private List<AuditHistoryItem> items = new ArrayList<>();
    private OnAuditClickListener listener;

    public void setItems(List<AuditHistoryItem> items) {
        this.items = items != null ? items : new ArrayList<>();
        notifyDataSetChanged();
    }

    public void setOnAuditClickListener(OnAuditClickListener listener) {
        this.listener = listener;
    }

    @NonNull
    @Override
    public ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_audit_history, parent, false);
        return new ViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        AuditHistoryItem item = items.get(position);
        holder.tvAuditId.setText(item.getAuditId());
        holder.tvDate.setText(TimeAgo.formatFull(item.getCreatedAt()));

        String nodesStr = item.getNodeIds() != null && !item.getNodeIds().isEmpty()
                ? "Nodos: " + String.join(", ", item.getNodeIds())
                : "Sin nodos registrados";
        holder.tvNodes.setText(nodesStr);

        holder.tvCounts.setText(item.getTestCaseCount() + " casos • " + item.getExecutionCount() + " ejecuciones");

        if (item.getResults() != null) {
            holder.tvPass.setText("PASS: " + item.getResults().getPass());
            holder.tvFail.setText("FAIL: " + item.getResults().getFail());
            holder.tvError.setText("ERR: " + item.getResults().getError());
        }

        holder.itemView.setOnClickListener(v -> {
            if (listener != null) listener.onAuditClick(item);
        });
    }

    @Override
    public int getItemCount() {
        return items.size();
    }

    static class ViewHolder extends RecyclerView.ViewHolder {
        TextView tvAuditId, tvDate, tvNodes, tvCounts, tvPass, tvFail, tvError;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvAuditId = itemView.findViewById(R.id.tvAuditId);
            tvDate = itemView.findViewById(R.id.tvAuditDate);
            tvNodes = itemView.findViewById(R.id.tvAuditNodes);
            tvCounts = itemView.findViewById(R.id.tvAuditCounts);
            tvPass = itemView.findViewById(R.id.tvAuditPassCount);
            tvFail = itemView.findViewById(R.id.tvAuditFailCount);
            tvError = itemView.findViewById(R.id.tvAuditErrorCount);
        }
    }
}
