package com.example.frontend.ui.realtime;

import android.graphics.Color;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.example.frontend.R;
import com.example.frontend.data.model.EvaluationResult;
import com.example.frontend.data.model.ExpectedResult;
import com.example.frontend.data.model.RealtimeAuditRecord;
import com.example.frontend.util.TimeAgo;

import java.util.ArrayList;
import java.util.List;

public class RealtimeEventAdapter extends RecyclerView.Adapter<RealtimeEventAdapter.ViewHolder> {

    private List<RealtimeAuditRecord> records = new ArrayList<>();

    public void setRecords(List<RealtimeAuditRecord> records) {
        this.records = records != null ? records : new ArrayList<>();
        notifyDataSetChanged();
    }

    @NonNull
    @Override
    public ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_realtime_event, parent, false);
        return new ViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        RealtimeAuditRecord record = records.get(position);

        holder.tvExecId.setText("#" + record.getExecutionId());
        holder.tvStatusChip.setText(record.getExecutionStatus().name());
        holder.tvTimestamp.setText(TimeAgo.format(record.getTimestamp()));
        holder.tvSource.setText(record.getSourceNodeId());
        holder.tvTarget.setText(record.getTargetId());
        holder.tvAuditPill.setText(record.getAuditId());

        // Expected
        if (record.getExpectedResult() != null) {
            holder.tvExpected.setText(record.getExpectedResult().name());
            styleBadge(holder.tvExpected, record.getExpectedResult());
        } else {
            holder.tvExpected.setText("NO ESPECIFICADO");
        }

        // Observed
        if (record.getObservedResult() != null) {
            holder.tvObserved.setText(record.getObservedResult().name());
            styleBadge(holder.tvObserved, record.getObservedResult());
        } else {
            holder.tvObserved.setText("EN ESPERA...");
            holder.tvObserved.setBackgroundResource(R.drawable.bg_badge_inactive);
            holder.tvObserved.setTextColor(Color.parseColor("#94A3B8"));
        }

        // Evaluation
        EvaluationResult eval = record.getEvaluation();
        if (eval == EvaluationResult.PASS) {
            holder.tvEvaluationBadge.setText("PASS");
            holder.tvEvaluationBadge.setBackgroundResource(R.drawable.bg_badge_pass);
            holder.tvEvaluationBadge.setTextColor(Color.parseColor("#10B981"));
            holder.layoutSecurityAlert.setVisibility(View.GONE);
            holder.itemView.setBackgroundResource(R.drawable.bg_card_dark);
        } else if (eval == EvaluationResult.FAIL) {
            holder.tvEvaluationBadge.setText("FAIL");
            holder.tvEvaluationBadge.setBackgroundResource(R.drawable.bg_badge_fail);
            holder.tvEvaluationBadge.setTextColor(Color.parseColor("#FDA4AF"));
            holder.layoutSecurityAlert.setVisibility(View.VISIBLE);
            holder.itemView.setBackgroundResource(R.drawable.bg_card_dark);
        } else if (eval == EvaluationResult.ERROR) {
            holder.tvEvaluationBadge.setText("ERROR");
            holder.tvEvaluationBadge.setBackgroundResource(R.drawable.bg_badge_warning);
            holder.tvEvaluationBadge.setTextColor(Color.parseColor("#F2B66D"));
            holder.layoutSecurityAlert.setVisibility(View.GONE);
            holder.itemView.setBackgroundResource(R.drawable.bg_card_dark);
        } else {
            holder.tvEvaluationBadge.setText("PENDING");
            holder.tvEvaluationBadge.setBackgroundResource(R.drawable.bg_badge_inactive);
            holder.tvEvaluationBadge.setTextColor(Color.parseColor("#94A3B8"));
            holder.layoutSecurityAlert.setVisibility(View.GONE);
            holder.itemView.setBackgroundResource(R.drawable.bg_card_dark);
        }
    }

    private void styleBadge(TextView tv, ExpectedResult res) {
        if (res == ExpectedResult.ALLOWED) {
            tv.setBackgroundResource(R.drawable.bg_badge_pass);
            tv.setTextColor(Color.parseColor("#10B981"));
        } else if (res == ExpectedResult.BLOCKED) {
            tv.setBackgroundResource(R.drawable.bg_badge_fail);
            tv.setTextColor(Color.parseColor("#FDA4AF"));
        } else {
            tv.setBackgroundResource(R.drawable.bg_badge_inactive);
            tv.setTextColor(Color.parseColor("#94A3B8"));
        }
    }

    @Override
    public int getItemCount() {
        return records.size();
    }

    static class ViewHolder extends RecyclerView.ViewHolder {
        TextView tvEvaluationBadge, tvStatusChip, tvExecId, tvTimestamp;
        TextView tvSource, tvTarget, tvAuditPill;
        TextView tvExpected, tvObserved;
        LinearLayout layoutSecurityAlert;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvEvaluationBadge = itemView.findViewById(R.id.tvEventEvaluationBadge);
            tvStatusChip = itemView.findViewById(R.id.tvEventStatusChip);
            tvExecId = itemView.findViewById(R.id.tvEventExecId);
            tvTimestamp = itemView.findViewById(R.id.tvEventTimestamp);
            tvSource = itemView.findViewById(R.id.tvEventSource);
            tvTarget = itemView.findViewById(R.id.tvEventTarget);
            tvAuditPill = itemView.findViewById(R.id.tvEventAuditPill);
            tvExpected = itemView.findViewById(R.id.tvEventExpected);
            tvObserved = itemView.findViewById(R.id.tvEventObserved);
            layoutSecurityAlert = itemView.findViewById(R.id.layoutSecurityAlert);
        }
    }
}
