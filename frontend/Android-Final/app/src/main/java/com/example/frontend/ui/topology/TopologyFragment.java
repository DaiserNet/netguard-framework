package com.example.frontend.ui.topology;

import android.os.Bundle;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.AdapterView;
import android.widget.ArrayAdapter;
import android.widget.Toast;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;

import com.example.frontend.data.model.AuditPath;
import com.example.frontend.data.model.LogicalTopology;
import com.example.frontend.data.model.TopologyKind;
import com.example.frontend.data.model.TopologyNode;
import com.example.frontend.data.repository.NetGuardRepository;
import com.example.frontend.databinding.FragmentTopologyBinding;

import java.util.ArrayList;
import java.util.List;

public class TopologyFragment extends Fragment {

    private FragmentTopologyBinding binding;
    private NetGuardRepository repository;
    private LogicalTopology loadedTopology;

    private List<TopologyNode> esp32Nodes = new ArrayList<>();
    private List<TopologyNode> assetNodes = new ArrayList<>();
    private AuditPath currentAuditPath = new AuditPath();
    private TopologyNode currentlyInspectedNode = null;

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        binding = FragmentTopologyBinding.inflate(inflater, container, false);
        return binding.getRoot();
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        repository = NetGuardRepository.getInstance(requireContext());

        setupListeners();
        getChildFragmentManager().setFragmentResultListener("infrastructure-saved", getViewLifecycleOwner(), (key, result) -> loadTopology());
        loadTopology();
    }

    private void setupListeners() {
        binding.btnNewInfrastructure.setOnClickListener(v -> {
            if (getChildFragmentManager().findFragmentByTag("infrastructure") == null)
                new InfrastructureDialog().show(getChildFragmentManager(), "infrastructure");
        });
        binding.btnRefreshTopology.setOnClickListener(v -> loadTopology());

        binding.btnZoomIn.setOnClickListener(v -> binding.topologyGraphView.zoomIn());
        binding.btnZoomOut.setOnClickListener(v -> binding.topologyGraphView.zoomOut());
        binding.btnFitGraph.setOnClickListener(v -> binding.topologyGraphView.fitView());

        binding.btnClearRoute.setOnClickListener(v -> {
            currentAuditPath = new AuditPath();
            binding.topologyGraphView.setAuditPath(null);
            binding.spinnerOrigin.setSelection(0);
            binding.spinnerTarget.setSelection(0);
            Toast.makeText(getContext(), "Ruta de auditoría restablecida", Toast.LENGTH_SHORT).show();
        });

        binding.topologyGraphView.setOnElementSelectedListener(this::inspectNode);

        binding.btnSetAsOrigin.setOnClickListener(v -> {
            if (currentlyInspectedNode != null) {
                currentAuditPath.setOriginNodeId(currentlyInspectedNode.getResourceId());
                binding.topologyGraphView.setAuditPath(currentAuditPath);
                syncOriginSpinner(currentlyInspectedNode.getResourceId());
                Toast.makeText(getContext(), "Fijado como origen: " + currentlyInspectedNode.getLabel(), Toast.LENGTH_SHORT).show();
            }
        });

        binding.btnSetAsTarget.setOnClickListener(v -> {
            if (currentlyInspectedNode != null) {
                currentAuditPath.setTargetAssetId(currentlyInspectedNode.getResourceId());
                binding.topologyGraphView.setAuditPath(currentAuditPath);
                syncTargetSpinner(currentlyInspectedNode.getResourceId());
                Toast.makeText(getContext(), "Fijado como destino: " + currentlyInspectedNode.getLabel(), Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void loadTopology() {
        renderInfrastructureDrafts();
        repository.getTopology(new NetGuardRepository.RepositoryCallback<LogicalTopology>() {
            @Override
            public void onSuccess(LogicalTopology topology) {
                if (binding == null) { return; }
                loadedTopology = topology;
                binding.topologyGraphView.setTopology(topology);
                updateTopologySummary(topology);
                populateRouteSpinners(topology);
                List<String> elements = new ArrayList<>(); elements.add("Selecciona un elemento…");
                for (TopologyNode n : topology.getNodes()) elements.add(n.getLabel() + " · " + n.getKind());
                binding.spinnerInspection.setAdapter(new ArrayAdapter<>(requireContext(), android.R.layout.simple_spinner_dropdown_item, elements));
                binding.spinnerInspection.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
                    @Override public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                        if (position > 0) inspectNode(topology.getNodes().get(position - 1));
                        else { currentlyInspectedNode = null; binding.layoutInspectionDetails.setVisibility(View.GONE); binding.tvInspectionSubtitle.setVisibility(View.VISIBLE); binding.topologyGraphView.setSelectedNodeId(null); }
                    }
                    @Override public void onNothingSelected(AdapterView<?> parent) {}
                });
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                Toast.makeText(getContext(), errorMessage, Toast.LENGTH_SHORT).show();
            }
        });
    }

    private void updateTopologySummary(LogicalTopology topology) {
        int segments = 0;
        int esp32 = 0;
        int assets = 0;

        esp32Nodes.clear();
        assetNodes.clear();

        for (TopologyNode n : topology.getNodes()) {
            if (n.getKind() == TopologyKind.SEGMENT) segments++;
            else if (n.getKind() == TopologyKind.ESP32) {
                esp32++;
                esp32Nodes.add(n);
            } else {
                assets++;
                assetNodes.add(n);
            }
        }

        binding.tvCountSegments.setText(String.valueOf(segments));
        binding.tvCountNodes.setText(String.valueOf(esp32));
        binding.tvCountAssets.setText(String.valueOf(assets));
        binding.tvCountEdges.setText(String.valueOf(topology.getEdges().size()));
    }

    private void populateRouteSpinners(LogicalTopology topology) {
        List<String> originLabels = new ArrayList<>();
        originLabels.add("Selecciona un nodo de origen…");
        for (TopologyNode n : esp32Nodes) {
            originLabels.add(n.getLabel() + " (" + n.getLogicalSegment() + ")");
        }

        ArrayAdapter<String> originAdapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, originLabels);
        binding.spinnerOrigin.setAdapter(originAdapter);

        binding.spinnerOrigin.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (position == 0) {
                    currentAuditPath.setOriginNodeId(null);
                    binding.topologyGraphView.setAuditPath(currentAuditPath);
                }
                if (position > 0 && position - 1 < esp32Nodes.size()) {
                    currentAuditPath.setOriginNodeId(esp32Nodes.get(position - 1).getResourceId());
                    binding.topologyGraphView.setAuditPath(currentAuditPath);
                }
            }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });

        List<String> targetLabels = new ArrayList<>();
        targetLabels.add("Selecciona un activo de destino…");
        for (TopologyNode a : assetNodes) {
            targetLabels.add(a.getLabel() + " (" + a.getLogicalSegment() + ")");
        }

        ArrayAdapter<String> targetAdapter = new ArrayAdapter<>(requireContext(),
                android.R.layout.simple_spinner_dropdown_item, targetLabels);
        binding.spinnerTarget.setAdapter(targetAdapter);

        binding.spinnerTarget.setOnItemSelectedListener(new AdapterView.OnItemSelectedListener() {
            @Override
            public void onItemSelected(AdapterView<?> parent, View view, int position, long id) {
                if (position == 0) {
                    currentAuditPath.setTargetAssetId(null);
                    binding.topologyGraphView.setAuditPath(currentAuditPath);
                }
                if (position > 0 && position - 1 < assetNodes.size()) {
                    currentAuditPath.setTargetAssetId(assetNodes.get(position - 1).getResourceId());
                    binding.topologyGraphView.setAuditPath(currentAuditPath);
                }
            }
            @Override public void onNothingSelected(AdapterView<?> parent) {}
        });
    }

    private void inspectNode(TopologyNode node) {
        currentlyInspectedNode = node;
        binding.topologyGraphView.setSelectedNodeId(node.getId());
        binding.layoutInspectionDetails.setVisibility(View.VISIBLE);
        binding.tvInspectionSubtitle.setVisibility(View.GONE);

        binding.tvInspectedLabel.setText(node.getLabel() + " (" + node.getKind() + ")");

        StringBuilder sb = new StringBuilder("ID: ").append(node.getResourceId()).append(" • ");
        if (node.getIp() != null) sb.append("IP: ").append(node.getIp()).append(" • ");
        if (node.getLogicalSegment() != null) sb.append("Segmento: ").append(node.getLogicalSegment()).append(" • ");
        if (node.getStatus() != null) sb.append("Estado: ").append(node.getStatus()).append(" • ");
        if (node.getCidr() != null) sb.append("CIDR: ").append(node.getCidr());

        binding.tvInspectedProps.setText(sb.toString());

        // Configure buttons
        boolean isEsp32 = node.getKind() == TopologyKind.ESP32;
        binding.btnSetAsOrigin.setEnabled(isEsp32);
        binding.btnSetAsTarget.setEnabled(!isEsp32 && node.getKind() != TopologyKind.SEGMENT);
    }

    private void syncOriginSpinner(String resourceId) {
        for (int i = 0; i < esp32Nodes.size(); i++) {
            if (esp32Nodes.get(i).getResourceId().equals(resourceId)) {
                binding.spinnerOrigin.setSelection(i + 1);
                break;
            }
        }
    }

    private void syncTargetSpinner(String resourceId) {
        for (int i = 0; i < assetNodes.size(); i++) {
            if (assetNodes.get(i).getResourceId().equals(resourceId)) {
                binding.spinnerTarget.setSelection(i + 1);
                break;
            }
        }
    }

    private void renderInfrastructureDrafts() {
        binding.layoutInfrastructureDrafts.removeAllViews();
        if (!com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession()) return;
        com.example.frontend.data.repository.InfrastructureStore store = new com.example.frontend.data.repository.InfrastructureStore(requireContext());
        java.util.List<com.example.frontend.data.model.InfrastructureDraft> drafts = store.list();
        android.widget.TextView heading = new android.widget.TextView(requireContext());
        heading.setText(drafts.isEmpty() ? "Sin borradores de infraestructura. Crea uno para agrupar tus equipos." : "Infraestructuras locales • " + drafts.size() + " equipos • Demostración local");
        heading.setTextColor(android.graphics.Color.parseColor("#A7B7CA"));
        heading.setTextSize(12);
        binding.layoutInfrastructureDrafts.addView(heading);
        for (com.example.frontend.data.model.InfrastructureDraft draft : drafts) {
            com.google.android.material.button.MaterialButton card = new com.google.android.material.button.MaterialButton(requireContext(), null, com.google.android.material.R.attr.materialButtonOutlinedStyle);
            card.setText(draft.infrastructure + " / " + draft.alias + "\n" + draft.nodeType + " • " + draft.config.get("dirIp").getAsString() + " • Borrador local");
            card.setAllCaps(false);
            card.setTextAlignment(View.TEXT_ALIGNMENT_VIEW_START);
            binding.layoutInfrastructureDrafts.addView(card);
            card.setOnClickListener(v -> {
                android.widget.TextView json = new android.widget.TextView(requireContext());
                json.setText(draft.toJson());
                json.setTextIsSelectable(true);
                json.setTypeface(android.graphics.Typeface.MONOSPACE);
                json.setTextSize(13);
                json.setPadding(24, 16, 24, 16);
                android.widget.ScrollView scroll = new android.widget.ScrollView(requireContext());
                scroll.addView(json);
                new com.google.android.material.dialog.MaterialAlertDialogBuilder(requireContext())
                    .setTitle(draft.infrastructure + " / " + draft.alias).setView(scroll)
                    .setPositiveButton("Copiar JSON", (d, w) -> {
                        android.content.ClipboardManager clipboard = (android.content.ClipboardManager) requireContext().getSystemService(android.content.Context.CLIPBOARD_SERVICE);
                        clipboard.setPrimaryClip(android.content.ClipData.newPlainText("Infraestructura", draft.toJson()));
                    })
                    .setNeutralButton("Cerrar", null)
                    .setNegativeButton("Eliminar", (d, w) -> new com.google.android.material.dialog.MaterialAlertDialogBuilder(requireContext())
                        .setTitle("¿Eliminar borrador local?").setMessage(draft.alias + " se quitará de " + draft.infrastructure + ".")
                        .setNegativeButton("Cancelar", null).setPositiveButton("Eliminar", (confirm, which) -> {
                            try { store.delete(draft.localId); loadTopology(); }
                            catch (IllegalStateException e) { Toast.makeText(requireContext(), e.getMessage(), Toast.LENGTH_LONG).show(); }
                        }).show())
                    .show();
            });
        }
    }

    @Override
    public void onDestroyView() {
        super.onDestroyView();
        binding = null;
    }
}
