package com.example.frontend.ui.testcases;

import android.graphics.Color;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.recyclerview.widget.RecyclerView;

import com.example.frontend.R;
import com.example.frontend.data.model.ExpectedResult;
import com.example.frontend.data.model.TestCase;

import java.util.ArrayList;
import java.util.List;

public class TestCaseAdapter extends RecyclerView.Adapter<TestCaseAdapter.ViewHolder> {

    public interface OnTestCaseClickListener {
        void onTestCaseClick(TestCase testCase);
    }

    private List<TestCase> testCases = new ArrayList<>();
    private OnTestCaseClickListener listener;

    public void setTestCases(List<TestCase> testCases) {
        this.testCases = testCases != null ? testCases : new ArrayList<>();
        notifyDataSetChanged();
    }

    public void setOnTestCaseClickListener(OnTestCaseClickListener listener) {
        this.listener = listener;
    }

    @NonNull
    @Override
    public ViewHolder onCreateViewHolder(@NonNull ViewGroup parent, int viewType) {
        View view = LayoutInflater.from(parent.getContext()).inflate(R.layout.item_test_case_card, parent, false);
        return new ViewHolder(view);
    }

    @Override
    public void onBindViewHolder(@NonNull ViewHolder holder, int position) {
        TestCase tc = testCases.get(position);
        holder.tvId.setText("#" + tc.getId());
        holder.tvSource.setText(tc.getSourceNodeId());
        holder.tvTarget.setText(tc.getTargetId());
        holder.tvVectorBadge.setText(tc.getVector().name());

        String portText = tc.getPort() != null ? " • Puerto: " + tc.getPort() : "";
        holder.tvProtocolPort.setText("Protocolo: " + tc.getProtocol() + portText);
        holder.tvAuditId.setText(tc.getAuditId());

        ExpectedResult exp = tc.getExpectedResult();
        holder.tvExpectedBadge.setText(exp.name());

        if (exp == ExpectedResult.ALLOWED) {
            holder.tvExpectedBadge.setBackgroundResource(R.drawable.bg_badge_pass);
            holder.tvExpectedBadge.setTextColor(Color.parseColor("#10B981"));
        } else if (exp == ExpectedResult.BLOCKED) {
            holder.tvExpectedBadge.setBackgroundResource(R.drawable.bg_badge_fail);
            holder.tvExpectedBadge.setTextColor(Color.parseColor("#FDA4AF"));
        } else {
            holder.tvExpectedBadge.setBackgroundResource(R.drawable.bg_badge_inactive);
            holder.tvExpectedBadge.setTextColor(Color.parseColor("#94A3B8"));
        }

        holder.itemView.setOnClickListener(v -> {
            if (listener != null) listener.onTestCaseClick(tc);
        });
    }

    @Override
    public int getItemCount() {
        return testCases.size();
    }

    static class ViewHolder extends RecyclerView.ViewHolder {
        TextView tvId, tvVectorBadge, tvExpectedBadge, tvSource, tvTarget, tvProtocolPort, tvAuditId;

        ViewHolder(@NonNull View itemView) {
            super(itemView);
            tvId = itemView.findViewById(R.id.tvTcId);
            tvVectorBadge = itemView.findViewById(R.id.tvTcVectorBadge);
            tvExpectedBadge = itemView.findViewById(R.id.tvTcExpectedBadge);
            tvSource = itemView.findViewById(R.id.tvTcSource);
            tvTarget = itemView.findViewById(R.id.tvTcTarget);
            tvProtocolPort = itemView.findViewById(R.id.tvTcProtocolPort);
            tvAuditId = itemView.findViewById(R.id.tvTcAuditId);
        }
    }
}
