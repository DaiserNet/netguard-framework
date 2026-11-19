package com.example.frontend.ui.audits;

import android.app.Dialog;
import android.graphics.Color;
import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Button;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;

import com.example.frontend.R;
import com.example.frontend.data.model.AuditDetail;
import com.example.frontend.data.model.AuditHistoryItem;
import com.example.frontend.data.model.AuditHistoryResponse;
import com.example.frontend.data.repository.NetGuardRepository;
import com.example.frontend.databinding.FragmentAuditsBinding;
import com.example.frontend.util.TimeAgo;

import java.util.ArrayList;
import java.util.List;

public class AuditsFragment extends Fragment {

    private FragmentAuditsBinding binding;
    private NetGuardRepository repository;
    private Dialog detailDialog;
    private AuditHistoryAdapter adapter;

    private int currentPage = 1;
    private int pageSize = 10;
    private java.time.Instant fromDate, toDate;
    private int totalPages = 1;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        binding = FragmentAuditsBinding.inflate(inflater, container, false);
        return binding.getRoot();
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        repository = NetGuardRepository.getInstance(requireContext());

        setupRecyclerView();
        setupFilterSpinner();
        setupListeners();
        binding.btnFilterFrom.setOnClickListener(v -> pickDate(true));
        binding.btnFilterTo.setOnClickListener(v -> pickDate(false));
        binding.spinnerPageSize.setAdapter(new ArrayAdapter<>(requireContext(), android.R.layout.simple_spinner_dropdown_item, new String[]{"10", "20", "50", "100"}));
        binding.spinnerPageSize.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> parent, View view, int position, long id) { pageSize = new int[]{10,20,50,100}[position]; currentPage = 1; loadHistory(); }
            @Override public void onNothingSelected(android.widget.AdapterView<?> parent) {}
        });
        loadHistory();
    }

    private void setupRecyclerView() {
        adapter = new AuditHistoryAdapter();
        binding.rvAuditsHistory.setLayoutManager(new LinearLayoutManager(getContext()));
        binding.rvAuditsHistory.setAdapter(adapter);

        adapter.setOnAuditClickListener(this::showAuditDetailDialog);
    }

    private void setupFilterSpinner() {
        String[] options = {"Todas las evaluaciones", "PASS (Aprobados)", "FAIL (Brechas)", "ERROR (Con error)"};
        ArrayAdapter<String> spinnerAdapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, options);
        binding.spinnerFilterEvaluation.setAdapter(spinnerAdapter);
    }

    private void setupListeners() {
        binding.swipeRefreshAudits.setOnRefreshListener(this::loadHistory);
        binding.btnRefreshAudits.setOnClickListener(v -> loadHistory());

        binding.btnApplyFilters.setOnClickListener(v -> {
            currentPage = 1;
            loadHistory();
        });

        binding.btnResetFilters.setOnClickListener(v -> {
            binding.etFilterNodeId.setText("");
            fromDate = toDate = null;
            binding.btnFilterFrom.setText("Desde (hora local): sin límite");
            binding.btnFilterTo.setText("Hasta (hora local): sin límite");
            binding.spinnerFilterEvaluation.setSelection(0);
            currentPage = 1;
            loadHistory();
        });

        binding.btnPrevPage.setOnClickListener(v -> {
            if (currentPage > 1) {
                currentPage--;
                loadHistory();
            }
        });

        binding.btnNextPage.setOnClickListener(v -> {
            if (currentPage < totalPages) {
                currentPage++;
                loadHistory();
            }
        });
    }

    private void loadHistory() {
        if (fromDate != null && toDate != null && fromDate.isAfter(toDate)) {
            Toast.makeText(requireContext(), "La fecha inicial debe ser anterior a la final.", Toast.LENGTH_LONG).show(); return;
        }
        binding.swipeRefreshAudits.setRefreshing(true);

        String nodeId = binding.etFilterNodeId.getText().toString().trim();
        int evalPos = binding.spinnerFilterEvaluation.getSelectedItemPosition();
        String eval = null;
        if (evalPos == 1) eval = "PASS";
        else if (evalPos == 2) eval = "FAIL";
        else if (evalPos == 3) eval = "ERROR";

        repository.getAuditHistory(currentPage, pageSize, fromDate == null ? null : fromDate.toString(), toDate == null ? null : toDate.toString(), nodeId, eval,
                new NetGuardRepository.RepositoryCallback<AuditHistoryResponse>() {
                    @Override
                    public void onSuccess(AuditHistoryResponse response) {
                if (binding == null) { return; }
                        binding.swipeRefreshAudits.setRefreshing(false);
                        List<AuditHistoryItem> items = response != null ? response.getItems() : new ArrayList<>();
                        adapter.setItems(items);
                        binding.tvAuditsEmpty.setVisibility(items.isEmpty() ? View.VISIBLE : View.GONE);

                        int total = response != null ? response.getTotal() : items.size();
                        totalPages = Math.max(1, (int) Math.ceil((double) total / pageSize));
                        binding.tvPaginationInfo.setText("Página " + currentPage + " de " + totalPages);

                        binding.btnPrevPage.setEnabled(currentPage > 1);
                        binding.btnNextPage.setEnabled(currentPage < totalPages);
                    }

                    @Override
                    public void onError(String errorMessage) {
                if (binding == null) { return; }
                        binding.swipeRefreshAudits.setRefreshing(false);
                        Toast.makeText(getContext(), errorMessage, Toast.LENGTH_SHORT).show();
                    }
                });
    }

    private void pickDate(boolean start) {
        java.util.Calendar now = java.util.Calendar.getInstance();
        new android.app.DatePickerDialog(requireContext(), (picker, year, month, day) ->
            new android.app.TimePickerDialog(requireContext(), (clock, hour, minute) -> {
                java.time.LocalDateTime local = java.time.LocalDateTime.of(year, month + 1, day, hour, minute);
                java.time.Instant instant = local.atZone(java.time.ZoneId.systemDefault()).toInstant();
                if (start) { fromDate = instant; binding.btnFilterFrom.setText("Desde: " + local.toString().replace('T', ' ')); }
                else { toDate = instant; binding.btnFilterTo.setText("Hasta: " + local.toString().replace('T', ' ')); }
            }, now.get(java.util.Calendar.HOUR_OF_DAY), now.get(java.util.Calendar.MINUTE), true).show(),
            now.get(java.util.Calendar.YEAR), now.get(java.util.Calendar.MONTH), now.get(java.util.Calendar.DAY_OF_MONTH)).show();
    }

    private void showAuditDetailDialog(AuditHistoryItem item) {
        if (detailDialog != null) detailDialog.dismiss();
        Dialog dialog = new Dialog(requireContext());
        detailDialog = dialog;
        dialog.setContentView(R.layout.dialog_audit_detail);
        if (dialog.getWindow() != null) {
            dialog.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            dialog.getWindow().setBackgroundDrawableResource(android.R.color.transparent);
        }

        TextView tvId = dialog.findViewById(R.id.tvAuditDetailId);
        TextView tvSubtitle = dialog.findViewById(R.id.tvAuditDetailSubtitle);
        LinearLayout container = dialog.findViewById(R.id.layoutAuditCasesContainer);
        ImageButton btnClose = dialog.findViewById(R.id.btnCloseAuditDetail);
        Button btnDone = dialog.findViewById(R.id.btnDoneAuditDetail);

        tvId.setText(item.getAuditId());
        tvSubtitle.setText("Registrado: " + TimeAgo.formatFull(item.getCreatedAt()) + " • " + item.getTestCaseCount() + " casos verificados");

        // Add summary card
        View summaryView = getLayoutInflater().inflate(R.layout.item_audit_history, container, false);
        TextView sId = summaryView.findViewById(R.id.tvAuditId);
        TextView sDate = summaryView.findViewById(R.id.tvAuditDate);
        TextView sNodes = summaryView.findViewById(R.id.tvAuditNodes);
        TextView sCounts = summaryView.findViewById(R.id.tvAuditCounts);
        TextView sPass = summaryView.findViewById(R.id.tvAuditPassCount);
        TextView sFail = summaryView.findViewById(R.id.tvAuditFailCount);
        TextView sError = summaryView.findViewById(R.id.tvAuditErrorCount);

        sId.setText("Resumen de Contención");
        sDate.setText("Estado general");
        sNodes.setText("Nodos involucrados: " + String.join(", ", item.getNodeIds()));
        sCounts.setText(item.getExecutionCount() + " ejecuciones auditadas bajo política Zero Trust");
        sPass.setText("PASS: " + item.getResults().getPass());
        sFail.setText("FAIL: " + item.getResults().getFail());
        sError.setText("ERR: " + item.getResults().getError());

        container.addView(summaryView);
        dialog.show();
        repository.getAuditDetail(item.getAuditId(), new NetGuardRepository.RepositoryCallback<AuditDetail>() {
            @Override public void onSuccess(AuditDetail detail) {
                if (!dialog.isShowing()) return;
                if (detail.getTestCases() == null || detail.getTestCases().isEmpty()) {
                    TextView empty = new TextView(requireContext()); empty.setText("Sin casos de prueba detallados en esta auditoría."); empty.setPadding(16,24,16,24); container.addView(empty); return;
                }
                if (!com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()) {
                    TextView summary = new TextView(requireContext());
                    summary.setText(detail.getServerSummary()); summary.setTextIsSelectable(true);
                    summary.setTextColor(android.graphics.Color.parseColor("#EAF1F8")); summary.setPadding(16,24,16,24);
                    container.addView(summary);
                    repository.getAuditEvidence(item.getAuditId(), new NetGuardRepository.RepositoryCallback<com.google.gson.JsonArray>() {
                        @Override public void onSuccess(com.google.gson.JsonArray evidence) {
                            if (!dialog.isShowing() || !isAdded()) return;
                            TextView text = new TextView(requireContext());
                            text.setText("Evidencias del servidor:\n" + new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(evidence));
                            text.setTextIsSelectable(true); text.setTextColor(android.graphics.Color.parseColor("#EAF1F8"));
                            text.setPadding(16,24,16,24); container.addView(text);
                        }
                        @Override public void onError(String message) {
                            if (!dialog.isShowing() || !isAdded()) return;
                            TextView text = new TextView(requireContext()); text.setText(message); container.addView(text);
                        }
                    });
                }
                for (com.example.frontend.data.model.AuditTestCaseDetail tc : detail.getTestCases()) {
                    TextView details = new TextView(requireContext());
                    details.setText(tc.getId() + " • " + tc.getSourceNodeId() + " → " + tc.getTargetId()
                            + "\n" + tc.getVector() + " • " + tc.getProtocol() + (tc.getPort() == null ? "" : ":" + tc.getPort())
                            + "\nEsperado: " + tc.getExpectedResult() + "\nÚltima ejecución / datos disponibles:\n"
                            + new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(tc.getLatestExecution() == null ? tc.getExecutions() : tc.getLatestExecution()));
                    details.setTextIsSelectable(true); details.setTextSize(13); details.setPadding(16,24,16,24);
                    details.setTextColor(android.graphics.Color.parseColor("#EAF1F8"));
                    container.addView(details);
                }
            }
            @Override public void onError(String message) {
                if (!dialog.isShowing()) return;
                TextView error = new TextView(requireContext()); error.setText(message); container.addView(error);
            }
        });

        btnClose.setOnClickListener(v -> dialog.dismiss());
        btnDone.setOnClickListener(v -> dialog.dismiss());

    }

    @Override
    public void onDestroyView() {
        super.onDestroyView();
        if (detailDialog != null) { detailDialog.dismiss(); detailDialog = null; }
        binding = null;
    }
}
