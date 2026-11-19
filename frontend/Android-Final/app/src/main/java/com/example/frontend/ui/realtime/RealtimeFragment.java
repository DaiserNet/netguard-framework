package com.example.frontend.ui.realtime;

import android.graphics.Color;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;

import com.example.frontend.R;
import com.example.frontend.data.model.EvaluationResult;
import com.example.frontend.data.model.RealtimeAuditRecord;
import com.example.frontend.data.realtime.WebSocketManager;
import com.example.frontend.data.repository.MockDataProvider;
import com.example.frontend.databinding.FragmentRealtimeBinding;

import java.util.ArrayList;
import java.util.List;

public class RealtimeFragment extends Fragment {

    private FragmentRealtimeBinding binding;
    private WebSocketManager webSocketManager;
    private RealtimeEventAdapter adapter;

    private List<RealtimeAuditRecord> sessionRecords = new ArrayList<>();
    private List<RealtimeAuditRecord> filteredRecords = new ArrayList<>();

    private String selectedEvalFilter = "ALL";
    private String searchQuery = "";
    private long timeWindowMillis;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        binding = FragmentRealtimeBinding.inflate(inflater, container, false);
        return binding.getRoot();
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        webSocketManager = WebSocketManager.getInstance(requireContext());

        setupRecyclerView();
        setupListeners();
        observeEvents();

        // Seed with initial demo session events if list is empty
        if (com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession() && webSocketManager.beginDemoSeed()) {
            for (RealtimeAuditRecord rec : MockDataProvider.getMockRealtimeRecords()) {
                webSocketManager.addSessionRecord(rec);
            }
        }
    }

    private void setupRecyclerView() {
        adapter = new RealtimeEventAdapter();
        binding.rvRealtimeEvents.setLayoutManager(new LinearLayoutManager(getContext()));
        binding.rvRealtimeEvents.setAdapter(adapter);
    }

    private void setupListeners() {
        binding.btnClearSession.setOnClickListener(v -> {
            webSocketManager.clearSessionRecords();
        });

        binding.etSearchRealtime.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                searchQuery = s.toString();
                applyFilters();
            }
            @Override public void afterTextChanged(Editable s) {}
        });

        binding.spinnerEventTime.setAdapter(new android.widget.ArrayAdapter<>(requireContext(), android.R.layout.simple_spinner_dropdown_item, new String[]{"Toda la sesión", "Últimos 5 minutos", "Últimos 15 minutos", "Última hora"}));
        binding.spinnerEventTime.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> p, View v, int position, long id) { timeWindowMillis = new long[]{0,300000,900000,3600000}[position]; applyFilters(); }
            @Override public void onNothingSelected(android.widget.AdapterView<?> p) {}
        });
        binding.btnFilterAll.setOnClickListener(v -> setFilter("ALL"));
        binding.btnFilterPass.setOnClickListener(v -> setFilter("PASS"));
        binding.btnFilterFail.setOnClickListener(v -> setFilter("FAIL"));
        binding.btnFilterError.setOnClickListener(v -> setFilter("ERROR"));
    }

    private void setFilter(String filter) {
        selectedEvalFilter = filter;

        binding.btnFilterAll.setTextColor(filter.equals("ALL") ? Color.parseColor("#67DDEB") : Color.parseColor("#A7B7CA"));
        binding.btnFilterPass.setTextColor(filter.equals("PASS") ? Color.parseColor("#10B981") : Color.parseColor("#A7B7CA"));
        binding.btnFilterFail.setTextColor(filter.equals("FAIL") ? Color.parseColor("#EF4444") : Color.parseColor("#A7B7CA"));
        binding.btnFilterError.setTextColor(filter.equals("ERROR") ? Color.parseColor("#F2B66D") : Color.parseColor("#A7B7CA"));

        applyFilters();
    }

    private void observeEvents() {
        webSocketManager.getIsConnectedLiveData().observe(getViewLifecycleOwner(), connected -> {
            if (binding == null) { return; }
            if (com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()) {
                binding.tvLiveBadge.setText("DEMO LOCAL");
                return;
            }
            if (Boolean.TRUE.equals(connected)) {
                binding.tvLiveBadge.setText("EN VIVO");
                binding.tvLiveBadge.setBackgroundResource(R.drawable.bg_badge_pass);
                binding.tvLiveBadge.setTextColor(Color.parseColor("#10B981"));
            } else {
                binding.tvLiveBadge.setText("RECONECTANDO");
                binding.tvLiveBadge.setBackgroundResource(R.drawable.bg_badge_warning);
                binding.tvLiveBadge.setTextColor(Color.parseColor("#F2B66D"));
            }
        });

        webSocketManager.getSessionRecordsLiveData().observe(getViewLifecycleOwner(), records -> {
            sessionRecords = records != null ? records : new ArrayList<>();
            updateKpis();
            applyFilters();
        });
    }

    private void updateKpis() {
        int total = sessionRecords.size();
        int pass = 0;
        int fail = 0;
        int error = 0;

        for (RealtimeAuditRecord r : sessionRecords) {
            if (r.getEvaluation() == EvaluationResult.PASS) pass++;
            else if (r.getEvaluation() == EvaluationResult.FAIL) fail++;
            else if (r.getEvaluation() == EvaluationResult.ERROR) error++;
        }

        binding.tvRtTotalCount.setText(String.valueOf(total));
        binding.tvRtPassCount.setText(String.valueOf(pass));
        binding.tvRtFailCount.setText(String.valueOf(fail));
        binding.tvRtErrorCount.setText(String.valueOf(error));
    }

    private void applyFilters() {
        filteredRecords = new ArrayList<>();
        String q = searchQuery.trim().toLowerCase(java.util.Locale.ROOT);

        for (RealtimeAuditRecord r : sessionRecords) {
            if (timeWindowMillis > 0) {
                try { if (java.time.Instant.parse(r.getTimestamp()).toEpochMilli() < System.currentTimeMillis() - timeWindowMillis) continue; }
                catch (java.time.format.DateTimeParseException e) { continue; }
            }
            // Search query filter
            boolean matchesSearch = q.isEmpty() ||
                    r.getAuditId().toLowerCase(java.util.Locale.ROOT).contains(q) ||
                    r.getSourceNodeId().toLowerCase(java.util.Locale.ROOT).contains(q) ||
                    r.getTargetId().toLowerCase(java.util.Locale.ROOT).contains(q) ||
                    r.getExecutionId().toLowerCase(java.util.Locale.ROOT).contains(q);

            if (!matchesSearch) continue;

            // Eval filter
            if (!"ALL".equals(selectedEvalFilter)) {
                if (r.getEvaluation() == null || !r.getEvaluation().name().equals(selectedEvalFilter)) {
                    continue;
                }
            }

            filteredRecords.add(r);
        }

        adapter.setRecords(filteredRecords);

        if (filteredRecords.isEmpty()) {
            binding.layoutEmptyRadar.setVisibility(View.VISIBLE);
            binding.rvRealtimeEvents.setVisibility(View.GONE);
        } else {
            binding.layoutEmptyRadar.setVisibility(View.GONE);
            binding.rvRealtimeEvents.setVisibility(View.VISIBLE);
        }
    }

    @Override
    public void onDestroyView() {
        super.onDestroyView();
        binding = null;
    }
}
