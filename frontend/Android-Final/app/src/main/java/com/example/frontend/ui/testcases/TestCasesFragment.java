package com.example.frontend.ui.testcases;

import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ArrayAdapter;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;

import com.example.frontend.R;
import com.example.frontend.data.model.CreateTestCaseRequest;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.ExpectedResult;
import com.example.frontend.data.model.TestCase;
import com.example.frontend.data.model.TestVector;
import com.example.frontend.data.repository.NetGuardRepository;
import com.example.frontend.databinding.FragmentTestCasesBinding;

import java.util.ArrayList;
import java.util.List;

public class TestCasesFragment extends Fragment {

    private FragmentTestCasesBinding binding;
    private NetGuardRepository repository;
    private TestCaseAdapter adapter;

    private List<TestCase> testCases = new ArrayList<>();
    private List<Esp32Node> availableNodes = new ArrayList<>();

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        binding = FragmentTestCasesBinding.inflate(inflater, container, false);
        return binding.getRoot();
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        repository = NetGuardRepository.getInstance(requireContext());

        setupRecyclerView();
        setupVectorSpinner();
        setupListeners();
        loadData();
    }

    private void setupRecyclerView() {
        adapter = new TestCaseAdapter();
        binding.rvTestCasesCatalog.setLayoutManager(new LinearLayoutManager(getContext()));
        binding.rvTestCasesCatalog.setAdapter(adapter);
    }

    private void setupVectorSpinner() {
        String[] vectors = com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()
                ? new String[]{"CONNECTIVITY (Conectividad TCP/L4)", "RECONNAISSANCE (Escaneo controlado)", "HID (Inyección periférico)"}
                : new String[]{"CONNECTIVITY (Conectividad TCP/L4)", "RECONNAISSANCE (Escaneo controlado)"};
        ArrayAdapter<String> adapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, vectors);
        binding.spinnerTcVector.setAdapter(adapter);
    }

    private void setupListeners() {
        binding.swipeRefreshTestCases.setOnRefreshListener(this::loadData);
        binding.btnRefreshTestCases.setOnClickListener(v -> loadData());

        binding.btnSaveTestCase.setOnClickListener(v -> saveTestCase());
    }

    private void loadData() {
        binding.swipeRefreshTestCases.setRefreshing(true);
        repository.getTopology(new NetGuardRepository.RepositoryCallback<com.example.frontend.data.model.LogicalTopology>() {
            @Override public void onSuccess(com.example.frontend.data.model.LogicalTopology graph) {
                if (binding == null) return;
                java.util.Map<String,String> targets = new java.util.LinkedHashMap<>();
                for (com.example.frontend.data.model.TopologyNode node : graph.getNodes()) {
                    if (node.getKind() == com.example.frontend.data.model.TopologyKind.ASSET)
                        targets.put(node.getLabel() + " • " + node.getIp() + " • " + node.getResourceId(), node.getResourceId());
                }
                binding.etTargetId.setAdapter(new ArrayAdapter<>(requireContext(), android.R.layout.simple_dropdown_item_1line, new ArrayList<>(targets.keySet())));
                binding.etTargetId.setOnItemClickListener((parent, view, position, id) -> {
                    String selected = targets.get(parent.getItemAtPosition(position).toString());
                    if (selected != null) binding.etTargetId.setText(selected, false);
                });
            }
            @Override public void onError(String message) { if (binding != null) binding.etTargetId.setError(message); }
        });

        repository.getNodes(new NetGuardRepository.RepositoryCallback<List<Esp32Node>>() {
            @Override
            public void onSuccess(List<Esp32Node> nodes) {
                if (binding == null) { return; }
                availableNodes = nodes != null ? nodes : new ArrayList<>();
                populateNodeSpinner();
            }

            @Override
            public void onError(String errorMessage) {}
        });

        repository.getTestCases(null, new NetGuardRepository.RepositoryCallback<List<TestCase>>() {
            @Override
            public void onSuccess(List<TestCase> cases) {
                if (binding == null) { return; }
                binding.swipeRefreshTestCases.setRefreshing(false);
                testCases = cases != null ? cases : new ArrayList<>();
                adapter.setTestCases(testCases);
                updateSummaryCounters();
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                binding.swipeRefreshTestCases.setRefreshing(false);
            }
        });
    }

    private void populateNodeSpinner() {
        List<String> nodeLabels = new ArrayList<>();
        for (Esp32Node n : availableNodes) {
            nodeLabels.add(n.getNodeId() + " (" + n.getLogicalSegment() + ")");
        }
        if (nodeLabels.isEmpty()) nodeLabels.add("No hay nodos disponibles");

        ArrayAdapter<String> adapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, nodeLabels);
        binding.spinnerTcSourceNode.setAdapter(adapter);
    }

    private void updateSummaryCounters() {
        int total = testCases.size();
        binding.tvCasesEmpty.setVisibility(total == 0 ? View.VISIBLE : View.GONE);
        int conn = 0;
        int recon = 0;
        int hid = 0;

        for (TestCase tc : testCases) {
            if (tc.getVector() == TestVector.CONNECTIVITY) conn++;
            else if (tc.getVector() == TestVector.RECONNAISSANCE) recon++;
            else if (tc.getVector() == TestVector.HID) hid++;
        }

        binding.tvTcTotalCount.setText(String.valueOf(total));
        binding.tvTcConnectivityCount.setText(String.valueOf(conn));
        binding.tvTcReconCount.setText(String.valueOf(recon));
        binding.tvTcHidCount.setText(String.valueOf(hid));
    }

    private void saveTestCase() {
        String auditId = binding.etAuditId.getText().toString().trim();
        String targetId = binding.etTargetId.getText().toString().trim();
        String protocol = binding.etProtocol.getText().toString().trim().toUpperCase(java.util.Locale.ROOT);
        String portStr = binding.etPort.getText().toString().trim();

        if (auditId.isEmpty()) {
            Toast.makeText(getContext(), "El identificador de auditoría es obligatorio.", Toast.LENGTH_SHORT).show();
            binding.etAuditId.requestFocus();
            return;
        }

        if (availableNodes.isEmpty()) {
            Toast.makeText(getContext(), "Se requiere al menos un nodo registrado.", Toast.LENGTH_SHORT).show();
            return;
        }

        int nodePos = binding.spinnerTcSourceNode.getSelectedItemPosition();
        String sourceNodeId = (nodePos >= 0 && nodePos < availableNodes.size())
                ? availableNodes.get(nodePos).getNodeId()
                : "esp32-01";

        int vectorPos = binding.spinnerTcVector.getSelectedItemPosition();
        TestVector vector = TestVector.CONNECTIVITY;
        if (vectorPos == 1) vector = TestVector.RECONNAISSANCE;
        else if (vectorPos == 2) vector = TestVector.HID;

        if (targetId.isEmpty()) {
            Toast.makeText(getContext(), "El objetivo es obligatorio.", Toast.LENGTH_SHORT).show();
            binding.etTargetId.requestFocus();
            return;
        }

        if (protocol.isEmpty()) {
            Toast.makeText(getContext(), "El protocolo es obligatorio.", Toast.LENGTH_SHORT).show();
            binding.etProtocol.requestFocus();
            return;
        }

        Integer port = null;
        if (!portStr.isEmpty()) {
            try {
                port = Integer.parseInt(portStr);
            } catch (NumberFormatException ignored) {}
        }

        if (vector == TestVector.CONNECTIVITY && port == null) {
            Toast.makeText(getContext(), "El puerto es obligatorio para pruebas de conectividad.", Toast.LENGTH_SHORT).show();
            binding.etPort.requestFocus();
            return;
        }

        if (port != null && (port < 1 || port > 65535)) {
            binding.etPort.setError("Usa un puerto entre 1 y 65535.");
            return;
        }
        ExpectedResult expectedResult = ExpectedResult.ALLOWED;
        int checkedId = binding.rgExpectedResult.getCheckedRadioButtonId();
        if (checkedId == R.id.rbBlocked) expectedResult = ExpectedResult.BLOCKED;
        else if (checkedId == R.id.rbUnreachable) expectedResult = ExpectedResult.UNREACHABLE;

        CreateTestCaseRequest request = new CreateTestCaseRequest(
                auditId, sourceNodeId, targetId, protocol, port, vector, expectedResult
        );

        setSubmitting(true);
        repository.createTestCase(request, new NetGuardRepository.RepositoryCallback<TestCase>() {
            @Override
            public void onSuccess(TestCase result) {
                if (binding == null) { return; }
                setSubmitting(false);
                Toast.makeText(getContext(), "Caso de prueba guardado correctamente", Toast.LENGTH_SHORT).show();
                testCases.add(0, result);
                adapter.setTestCases(testCases);
                updateSummaryCounters();
                clearForm();
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                setSubmitting(false);
                Toast.makeText(getContext(), errorMessage, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void setSubmitting(boolean submitting) {
        binding.btnSaveTestCase.setEnabled(!submitting);
        binding.btnSaveTestCase.setText(submitting ? "" : getString(R.string.btn_save_case));
        binding.pbSaveTestCase.setVisibility(submitting ? View.VISIBLE : View.GONE);
    }

    private void clearForm() {
        binding.etTargetId.setText("");
        binding.etPort.setText("");
    }

    @Override
    public void onDestroyView() {
        super.onDestroyView();
        binding = null;
    }
}
