package com.example.frontend.ui.dashboard;

import android.graphics.Color;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.TextView;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;

import com.example.frontend.R;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.ExecutionStatus;
import com.example.frontend.data.model.ExecutionTimelineStep;
import com.example.frontend.data.model.NodeStatus;
import com.example.frontend.data.model.RealtimeAuditRecord;
import com.example.frontend.data.model.TestCase;
import com.example.frontend.data.model.TestExecutionResponse;
import com.example.frontend.data.realtime.WebSocketManager;
import com.example.frontend.data.repository.NetGuardRepository;
import com.example.frontend.databinding.FragmentDashboardBinding;
import com.example.frontend.ui.main.MainActivity;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class DashboardFragment extends Fragment {

    private FragmentDashboardBinding binding;
    private NetGuardRepository repository;
    private WebSocketManager webSocketManager;
    private NodeCardsMiniAdapter miniNodesAdapter;

    private List<Esp32Node> loadedNodes = new ArrayList<>();
    private List<TestCase> loadedTestCases = new ArrayList<>();
    private List<TestCase> dispatchCases = new ArrayList<>();
    private final Handler handler = new Handler(Looper.getMainLooper());
    private String trackedExecutionId;
    private final Runnable refreshNodes = () -> { if (binding != null) loadAllData(); };
    private final WebSocketManager.OnEventListener nodeListener = (event, data) -> {
        if ("node:status".equals(event) && binding != null) {
            if (data.has("nodeId") && data.has("status"))
                for (Esp32Node node : loadedNodes)
                    if (node.getNodeId().equals(data.get("nodeId").getAsString()) && node.getStatus().name().equals(data.get("status").getAsString())) return;
            handler.removeCallbacks(refreshNodes);
            handler.postDelayed(refreshNodes, 500);
        }
    };

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        binding = FragmentDashboardBinding.inflate(inflater, container, false);
        return binding.getRoot();
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        repository = NetGuardRepository.getInstance(requireContext());
        webSocketManager = WebSocketManager.getInstance(requireContext());

        setupRecyclerView();
        setupListeners();
        setupInitialTimeline();
        webSocketManager.addEventListener(nodeListener);
        observeRealtime();
        loadAllData();
    }

    private void setupRecyclerView() {
        miniNodesAdapter = new NodeCardsMiniAdapter();
        binding.rvDashboardNodes.setLayoutManager(new LinearLayoutManager(getContext()));
        binding.rvDashboardNodes.setAdapter(miniNodesAdapter);

        miniNodesAdapter.setOnNodeClickListener(node -> {
            for (int i = 0; i < loadedNodes.size(); i++) if (loadedNodes.get(i).getNodeId().equals(node.getNodeId())) binding.spinnerNodes.setSelection(i);
        });
    }

    private void setupListeners() {
        binding.swipeRefresh.setOnRefreshListener(this::loadAllData);
        binding.btnRefresh.setOnClickListener(v -> loadAllData());

        binding.btnCloseNotification.setOnClickListener(v -> binding.layoutNotification.setVisibility(View.GONE));

        binding.btnOpenTopology.setOnClickListener(v -> ((MainActivity) requireActivity()).selectTab(1));
        binding.btnOpenEvents.setOnClickListener(v -> ((MainActivity) requireActivity()).selectTab(4));
        binding.dashboardGraph.setOnElementSelectedListener(n -> {
            if (n.getKind() == com.example.frontend.data.model.TopologyKind.ESP32) {
                for (int i=0; i<loadedNodes.size(); i++) if (loadedNodes.get(i).getNodeId().equals(n.getResourceId())) binding.spinnerNodes.setSelection(i);
            } else ((MainActivity) requireActivity()).selectTab(1);
        });
        binding.spinnerNodes.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> p, View v, int position, long id) { populateTestCasesSpinner(); }
            @Override public void onNothingSelected(android.widget.AdapterView<?> p) {}
        });
        binding.spinnerTestCases.setOnItemSelectedListener(new android.widget.AdapterView.OnItemSelectedListener() {
            @Override public void onItemSelected(android.widget.AdapterView<?> p, View v, int position, long id) {
                if (position >= 0 && position < dispatchCases.size()) {
                    com.example.frontend.data.model.AuditPath path = new com.example.frontend.data.model.AuditPath();
                    path.setOriginNodeId(dispatchCases.get(position).getSourceNodeId()); path.setTargetAssetId(dispatchCases.get(position).getTargetId());
                    binding.dashboardGraph.setAuditPath(path);
                } else binding.dashboardGraph.setAuditPath(null);
            }
            @Override public void onNothingSelected(android.widget.AdapterView<?> p) {}
        });
        binding.btnDispatch.setOnClickListener(v -> dispatchTest());

        binding.btnGoToNodes.setOnClickListener(v -> {
            if (getActivity() instanceof MainActivity) {
                ((MainActivity) getActivity()).selectTab(2); // Nodes Tab
            }
        });
    }

    private void observeRealtime() {
        webSocketManager.getIsConnectedLiveData().observe(getViewLifecycleOwner(), connected -> {
            if (binding == null) { return; }
            if (com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()) {
                binding.tvKpiWsStatus.setText("Simulación local");
                binding.tvKpiWsDesc.setText("Sin telemetría real");
                return;
            }
            if (Boolean.TRUE.equals(connected)) {
                binding.tvKpiWsStatus.setText("Conectado");
                binding.tvKpiWsStatus.setTextColor(Color.parseColor("#10B981"));
                binding.tvKpiWsDesc.setText("Recibiendo telemetría");
            } else {
                binding.tvKpiWsStatus.setText("Reconectando");
                binding.tvKpiWsStatus.setTextColor(Color.parseColor("#F2B66D"));
                binding.tvKpiWsDesc.setText("Canal en espera");
            }
        });

        webSocketManager.getSessionRecordsLiveData().observe(getViewLifecycleOwner(), records -> {
            if (binding == null || records == null || records.isEmpty()) return;
            RealtimeAuditRecord r = records.get(0);
            binding.tvDashboardEvent.setText(r.getSourceNodeId() + " → " + r.getTargetId() + " • " + r.getEvaluation());
        });
        webSocketManager.getIncomingRecordLiveData().observe(getViewLifecycleOwner(), record -> {
            if (record != null && binding != null) {
                if (record.getExecutionId().equals(trackedExecutionId)) renderRealExecution(record);
                if (record.getEvaluation() != null) {
                    binding.tvKpiLastEval.setText(record.getEvaluation().name());
                    if ("PASS".equals(record.getEvaluation().name())) {
                        binding.tvKpiLastEval.setTextColor(Color.parseColor("#10B981"));
                    } else if ("FAIL".equals(record.getEvaluation().name())) {
                        binding.tvKpiLastEval.setTextColor(Color.parseColor("#EF4444"));
                    } else {
                        binding.tvKpiLastEval.setTextColor(Color.parseColor("#F2B66D"));
                    }
                }
            }
        });
    }

    private void loadAllData() {
        binding.swipeRefresh.setRefreshing(true);
        repository.getTopology(new NetGuardRepository.RepositoryCallback<com.example.frontend.data.model.LogicalTopology>() {
            @Override public void onSuccess(com.example.frontend.data.model.LogicalTopology graph) { if (binding != null) binding.dashboardGraph.setTopology(graph); }
            @Override public void onError(String error) { if (binding != null) binding.dashboardGraph.setContentDescription(error); }
        });

        repository.getNodes(new NetGuardRepository.RepositoryCallback<List<Esp32Node>>() {
            @Override
            public void onSuccess(List<Esp32Node> nodes) {
                if (binding == null) { return; }
                loadedNodes = nodes != null ? nodes : new ArrayList<>();
                miniNodesAdapter.setNodes(loadedNodes);
                updateNodesKpi();
                populateNodesSpinner();
                checkRefreshFinished();
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                checkRefreshFinished();
            }
        });

        repository.getTestCases(null, new NetGuardRepository.RepositoryCallback<List<TestCase>>() {
            @Override
            public void onSuccess(List<TestCase> testCases) {
                if (binding == null) { return; }
                loadedTestCases = testCases != null ? testCases : new ArrayList<>();
                binding.tvKpiTestCases.setText(String.valueOf(loadedTestCases.size()));
                populateTestCasesSpinner();
                checkRefreshFinished();
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                checkRefreshFinished();
            }
        });
    }

    private void checkRefreshFinished() {
        if (binding != null) {
            binding.swipeRefresh.setRefreshing(false);
        }
    }

    private void updateNodesKpi() {
        int active = 0;
        for (Esp32Node n : loadedNodes) {
            if (n.getStatus() == NodeStatus.ACTIVE) active++;
        }
        binding.tvKpiActiveNodes.setText(active + " / " + loadedNodes.size());
        int inactive = loadedNodes.size() - active;
        binding.tvKpiActiveNodesSub.setText(inactive + " no disponibles");
    }

    private void populateNodesSpinner() {
        List<String> nodeLabels = new ArrayList<>();
        for (Esp32Node n : loadedNodes) {
            nodeLabels.add(n.getNodeId() + " (" + n.getLogicalSegment() + " • " + n.getStatus() + ")");
        }
        if (nodeLabels.isEmpty()) nodeLabels.add("No hay nodos disponibles");

        ArrayAdapter<String> adapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, nodeLabels);
        binding.spinnerNodes.setAdapter(adapter);
    }

    private void populateTestCasesSpinner() {
        List<String> tcLabels = new ArrayList<>();
        dispatchCases = new ArrayList<>();
        int selected = binding.spinnerNodes.getSelectedItemPosition();
        String source = selected >= 0 && selected < loadedNodes.size() ? loadedNodes.get(selected).getNodeId() : "";
        for (TestCase tc : loadedTestCases) {
            if (!tc.getSourceNodeId().equals(source)) continue;
            dispatchCases.add(tc);
            tcLabels.add(tc.getId() + ": " + tc.getSourceNodeId() + " → " + tc.getTargetId() + " (" + tc.getVector() + ")");
        }
        if (tcLabels.isEmpty()) tcLabels.add("No hay casos registrados");

        ArrayAdapter<String> adapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, tcLabels);
        binding.spinnerTestCases.setAdapter(adapter);
    }

    private void setupInitialTimeline() {
        renderTimelineStep("PENDING", "En espera de orden", "Selecciona nodo y caso para comenzar.", false, false, false);
        renderTimelineStep("SENT", "Orden enviada", "Mensaje transmitido a la sonda de red.", false, false, false);
        renderTimelineStep("RECEIVED", "Recibido por ESP32", "Confirmación de handshake por sonda.", false, false, false);
        renderTimelineStep("RUNNING", "Ejecutando prueba", "Inyección y escucha de paquetes en progreso.", false, false, false);
        renderTimelineStep("COMPLETED", "Finalizado", "Resultado evaluado y telemetría recibida.", false, false, false);
    }

    private void dispatchTest() {
        if (dispatchCases.isEmpty()) {
            Toast.makeText(getContext(), "Crea un caso de prueba primero.", Toast.LENGTH_SHORT).show();
            return;
        }

        int nodeIndex = binding.spinnerNodes.getSelectedItemPosition();
        int tcIndex = binding.spinnerTestCases.getSelectedItemPosition();

        String nodeId = (nodeIndex >= 0 && nodeIndex < loadedNodes.size()) ? loadedNodes.get(nodeIndex).getNodeId() : "esp32-01";
        TestCase tc = (tcIndex >= 0 && tcIndex < dispatchCases.size()) ? dispatchCases.get(tcIndex) : dispatchCases.get(0);

        if (nodeIndex < 0 || nodeIndex >= loadedNodes.size() || loadedNodes.get(nodeIndex).getStatus() != NodeStatus.ACTIVE) {
            Toast.makeText(requireContext(), "Selecciona un nodo activo disponible.", Toast.LENGTH_SHORT).show(); return;
        }
        if (!nodeId.equals(tc.getSourceNodeId())) {
            Toast.makeText(requireContext(), "El caso debe pertenecer al nodo de origen seleccionado.", Toast.LENGTH_SHORT).show(); return;
        }
        setDispatching(true);

        repository.executeTestCase(tc.getId(), nodeId, new NetGuardRepository.RepositoryCallback<TestExecutionResponse>() {
            @Override
            public void onSuccess(TestExecutionResponse result) {
                if (binding == null) { return; }
                setDispatching(false);
                showSuccessNotification("Orden #" + result.getExecutionId() + " enviada al nodo " + nodeId);
                if (com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()) {
                    showSuccessNotification("Simulación local #" + result.getExecutionId() + " • No se envió una orden real");
                    simulateTimelineProgression(result, tc, nodeId);
                } else {
                    trackedExecutionId = result.getExecutionId();
                    binding.layoutTimelineSteps.removeAllViews();
                    renderTimelineStep("SENT", "Orden enviada", "Ejecución " + trackedExecutionId + ". Esperando resultado del servidor.", true, false, false);
                    List<RealtimeAuditRecord> records = webSocketManager.getSessionRecordsLiveData().getValue();
                    if (records != null) for (RealtimeAuditRecord record : records)
                        if (trackedExecutionId.equals(record.getExecutionId())) renderRealExecution(record);
                }
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                setDispatching(false);
                Toast.makeText(getContext(), errorMessage, Toast.LENGTH_LONG).show();
            }
        });
    }

    private void setDispatching(boolean dispatching) {
        binding.btnDispatch.setEnabled(!dispatching);
        binding.btnDispatch.setText(dispatching ? "" : getString(R.string.btn_dispatch));
        binding.pbDispatch.setVisibility(dispatching ? View.VISIBLE : View.GONE);
    }

    private void showSuccessNotification(String msg) {
        binding.layoutNotification.setVisibility(View.VISIBLE);
        binding.tvNotificationMsg.setText(msg);
    }

    private void simulateTimelineProgression(TestExecutionResponse exec, TestCase tc, String nodeId) {
        binding.layoutTimelineSteps.removeAllViews();

        SimpleDateFormat timeFmt = new SimpleDateFormat("HH:mm:ss", Locale.getDefault());
        String t0 = timeFmt.format(new Date());

        // Step 1: PENDING completed
        renderTimelineStep("PENDING", "Preparando orden", "Payload generado para " + tc.getId() + " en " + nodeId, true, false, false);

        handler.postDelayed(() -> {
            if (binding == null) { return; }
            binding.layoutTimelineSteps.removeAllViews();
            renderTimelineStep("PENDING", "Orden preparada", "Payload compilado", false, true, false);
            renderTimelineStep("SENT", "Enviando comando", "Transmitido vía canal MQTT/REST al ESP32", true, false, false);
        }, 1200);

        handler.postDelayed(() -> {
            if (binding == null) { return; }
            binding.layoutTimelineSteps.removeAllViews();
            renderTimelineStep("PENDING", "Orden preparada", "Payload compilado", false, true, false);
            renderTimelineStep("SENT", "Comando transmitido", "Enviado con éxito", false, true, false);
            renderTimelineStep("RECEIVED", "Recibido por ESP32", "Handshake ACK recibido", true, false, false);
        }, 2500);

        handler.postDelayed(() -> {
            if (binding == null) { return; }
            binding.layoutTimelineSteps.removeAllViews();
            renderTimelineStep("PENDING", "Orden preparada", "Payload compilado", false, true, false);
            renderTimelineStep("SENT", "Comando transmitido", "Enviado con éxito", false, true, false);
            renderTimelineStep("RECEIVED", "Recibido por ESP32", "Handshake ACK recibido", false, true, false);
            renderTimelineStep("RUNNING", "Ejecutando prueba", "Comprobando política hacia " + tc.getTargetId(), true, false, false);
        }, 4000);

        handler.postDelayed(() -> {
            if (binding == null) { return; }
            binding.layoutTimelineSteps.removeAllViews();
            renderTimelineStep("PENDING", "Orden preparada", "Payload compilado", false, true, false);
            renderTimelineStep("SENT", "Comando transmitido", "Enviado con éxito", false, true, false);
            renderTimelineStep("RECEIVED", "Recibido por ESP32", "Handshake ACK recibido", false, true, false);
            renderTimelineStep("RUNNING", "Ejecutando prueba", "Inyección completada", false, true, false);
            renderTimelineStep("COMPLETED", "Finalizado con éxito", "Resultado evaluado: PASS", false, true, false);

            // Emit realtime record into websocket manager
            RealtimeAuditRecord record = new RealtimeAuditRecord(
                    exec.getExecutionId(),
                    tc.getAuditId(),
                    tc.getId(),
                    nodeId,
                    nodeId,
                    tc.getTargetId(),
                    tc.getExpectedResult(),
                    tc.getExpectedResult(),
                    ExecutionStatus.COMPLETED,
                    com.example.frontend.data.model.EvaluationResult.PASS,
                    new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US).format(new Date())
            );
            webSocketManager.addSessionRecord(record);
        }, 5500);
    }

    private void renderRealExecution(RealtimeAuditRecord record) {
        if (com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()) return;
        binding.layoutTimelineSteps.removeAllViews();
        boolean complete = record.getExecutionStatus() == ExecutionStatus.COMPLETED || record.getExecutionStatus() == ExecutionStatus.ERROR;
        renderTimelineStep("SENT", "Orden enviada", record.getExecutionId(), !complete, complete, false);
        if (complete) {
            boolean failed = record.getEvaluation() != com.example.frontend.data.model.EvaluationResult.PASS;
            renderTimelineStep(record.getExecutionStatus().name(), "Resultado recibido",
                    "Evaluación: " + record.getEvaluation() + " • Observado: " + record.getObservedResult(), false, !failed, failed);
        }
    }

    private void renderTimelineStep(String label, String title, String desc, boolean isCurrent, boolean isCompleted, boolean isFailed) {
        View stepView = getLayoutInflater().inflate(R.layout.item_timeline_step, binding.layoutTimelineSteps, false);

        View dot = stepView.findViewById(R.id.viewStepDot);
        TextView tvLabel = stepView.findViewById(R.id.tvStepLabel);
        TextView tvBadge = stepView.findViewById(R.id.tvStepStatusBadge);
        TextView tvDesc = stepView.findViewById(R.id.tvStepDescription);

        tvLabel.setText(title);
        tvDesc.setText(desc);

        if (isFailed) {
            dot.setBackgroundResource(R.drawable.bg_badge_fail);
            tvBadge.setText("ERROR");
            tvBadge.setBackgroundResource(R.drawable.bg_badge_fail);
            tvBadge.setTextColor(Color.parseColor("#FDA4AF"));
        } else if (isCompleted) {
            dot.setBackgroundResource(R.drawable.bg_badge_pass);
            tvBadge.setText("LISTO");
            tvBadge.setBackgroundResource(R.drawable.bg_badge_pass);
            tvBadge.setTextColor(Color.parseColor("#10B981"));
        } else if (isCurrent) {
            dot.setBackgroundResource(R.drawable.bg_badge_accent);
            tvBadge.setText("EN PROCESO");
            tvBadge.setBackgroundResource(R.drawable.bg_badge_accent);
            tvBadge.setTextColor(Color.parseColor("#67DDEB"));
        } else {
            dot.setBackgroundResource(R.drawable.bg_badge_inactive);
            tvBadge.setText(label);
            tvBadge.setBackgroundResource(R.drawable.bg_badge_inactive);
            tvBadge.setTextColor(Color.parseColor("#94A3B8"));
        }

        binding.layoutTimelineSteps.addView(stepView);
    }

    @Override
    public void onDestroyView() {
        super.onDestroyView();
        handler.removeCallbacksAndMessages(null);
        if (webSocketManager != null) webSocketManager.removeEventListener(nodeListener);
        binding = null;
    }
}
