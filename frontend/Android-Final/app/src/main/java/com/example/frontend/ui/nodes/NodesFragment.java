package com.example.frontend.ui.nodes;

import android.app.Dialog;
import android.graphics.Color;
import android.os.Bundle;
import android.text.Editable;
import android.text.TextWatcher;
import android.view.LayoutInflater;
import android.view.View;
import android.view.ViewGroup;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.annotation.NonNull;
import androidx.annotation.Nullable;
import androidx.fragment.app.Fragment;
import androidx.recyclerview.widget.LinearLayoutManager;

import com.example.frontend.R;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.NodeStatus;
import com.example.frontend.data.repository.NetGuardRepository;
import com.example.frontend.databinding.FragmentNodesBinding;
import com.example.frontend.util.TimeAgo;

import java.util.ArrayList;
import java.util.List;

public class NodesFragment extends Fragment {

    private FragmentNodesBinding binding;
    private NetGuardRepository repository;
    private List<Esp32Node> allNodes = new ArrayList<>();
    private Dialog detailDialog;
    private final android.os.Handler handler = new android.os.Handler(android.os.Looper.getMainLooper());
    private final Runnable refresh = () -> { if (binding != null) loadNodes(); };
    private final com.example.frontend.data.realtime.WebSocketManager.OnEventListener nodeListener = (event, data) -> {
        if ("node:status".equals(event) && binding != null) {
            if (data.has("nodeId") && data.has("status"))
                for (Esp32Node node : allNodes)
                    if (node.getNodeId().equals(data.get("nodeId").getAsString()) && node.getStatus().name().equals(data.get("status").getAsString())) return;
            handler.removeCallbacks(refresh); handler.postDelayed(refresh, 500);
        }
    };
    private NodeAdapter adapter;

    private List<Esp32Node> filteredNodes = new ArrayList<>();

    @Nullable
    @Override
    public View onCreateView(@NonNull LayoutInflater inflater, @Nullable ViewGroup container, @Nullable Bundle savedInstanceState) {
        binding = FragmentNodesBinding.inflate(inflater, container, false);
        return binding.getRoot();
    }

    @Override
    public void onViewCreated(@NonNull View view, @Nullable Bundle savedInstanceState) {
        super.onViewCreated(view, savedInstanceState);
        repository = NetGuardRepository.getInstance(requireContext());

        com.example.frontend.data.realtime.WebSocketManager.getInstance(requireContext()).addEventListener(nodeListener);
        setupRecyclerView();
        setupListeners();
        loadNodes();
    }

    private void setupRecyclerView() {
        adapter = new NodeAdapter();
        binding.rvNodesInventory.setLayoutManager(new LinearLayoutManager(getContext()));
        binding.rvNodesInventory.setAdapter(adapter);

        adapter.setOnNodeClickListener(this::showNodeDetailDialog);
    }

    private void setupListeners() {
        binding.swipeRefreshNodes.setOnRefreshListener(this::loadNodes);
        binding.btnRefreshNodes.setOnClickListener(v -> loadNodes());

        binding.etSearchNodes.addTextChangedListener(new TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) {
                filterNodes(s.toString());
            }
            @Override public void afterTextChanged(Editable s) {}
        });
    }

    private void loadNodes() {
        binding.swipeRefreshNodes.setRefreshing(true);
        repository.getNodes(new NetGuardRepository.RepositoryCallback<List<Esp32Node>>() {
            @Override
            public void onSuccess(List<Esp32Node> nodes) {
                if (binding == null) { return; }
                binding.swipeRefreshNodes.setRefreshing(false);
                allNodes = nodes != null ? nodes : new ArrayList<>();
                updateKpis();
                filterNodes(binding.etSearchNodes.getText().toString());
            }

            @Override
            public void onError(String errorMessage) {
                if (binding == null) { return; }
                binding.swipeRefreshNodes.setRefreshing(false);
            }
        });
    }

    private void updateKpis() {
        int total = allNodes.size();
        int active = 0;
        int executing = 0;
        int inactive = 0;
        int error = 0;

        for (Esp32Node n : allNodes) {
            if (n.getStatus() == NodeStatus.ACTIVE) active++;
            else if (n.getStatus() == NodeStatus.EXECUTING) executing++;
            else if (n.getStatus() == NodeStatus.ERROR) error++;
            else inactive++;
        }

        binding.tvNodesTotal.setText(String.valueOf(total));
        binding.tvNodesActive.setText(String.valueOf(active));
        binding.tvNodesExecuting.setText(String.valueOf(executing));
        binding.tvNodesInactive.setText(String.valueOf(inactive));
        binding.tvNodesError.setText(String.valueOf(error));
    }

    private void filterNodes(String query) {
        if (query == null || query.trim().isEmpty()) {
            filteredNodes = new ArrayList<>(allNodes);
        } else {
            String q = query.trim().toLowerCase(java.util.Locale.ROOT);
            filteredNodes = new ArrayList<>();
            for (Esp32Node n : allNodes) {
                if (n.getNodeId().toLowerCase(java.util.Locale.ROOT).contains(q) ||
                    n.getIp().toLowerCase(java.util.Locale.ROOT).contains(q) ||
                    n.getLogicalSegment().toLowerCase(java.util.Locale.ROOT).contains(q)) {
                    filteredNodes.add(n);
                }
            }
        }
        adapter.setNodes(filteredNodes);
        binding.tvNodesEmpty.setVisibility(filteredNodes.isEmpty() ? View.VISIBLE : View.GONE);
    }

    private void showNodeDetailDialog(Esp32Node node) {
        if (detailDialog != null) detailDialog.dismiss();
        Dialog dialog = new Dialog(requireContext());
        detailDialog = dialog;
        dialog.setContentView(R.layout.dialog_node_detail);
        if (dialog.getWindow() != null) {
            dialog.getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
            dialog.getWindow().setBackgroundDrawableResource(android.R.color.transparent);
        }

        TextView tvId = dialog.findViewById(R.id.tvDetailNodeId);
        TextView tvStatus = dialog.findViewById(R.id.tvDetailStatusBadge);
        TextView tvIp = dialog.findViewById(R.id.tvDetailIp);
        TextView tvSegment = dialog.findViewById(R.id.tvDetailSegment);
        TextView tvFirmware = dialog.findViewById(R.id.tvDetailFirmware);
        TextView tvLast = dialog.findViewById(R.id.tvDetailLastActivity);
        TextView tvAvailTitle = dialog.findViewById(R.id.tvAvailabilityTitle);
        TextView tvAvailDesc = dialog.findViewById(R.id.tvAvailabilityDesc);
        LinearLayout layoutAvail = dialog.findViewById(R.id.layoutAvailabilityNote);
        ImageButton btnClose = dialog.findViewById(R.id.btnCloseDetail);

        tvId.setText(node.getNodeId());
        tvIp.setText(node.getIp());
        tvSegment.setText(node.getLogicalSegment());
        tvFirmware.setText("v" + node.getFirmwareVersion());
        tvLast.setText(TimeAgo.format(node.getLastActivityAt()) + " (" + TimeAgo.formatFull(node.getLastActivityAt()) + ")");

        NodeStatus status = node.getStatus();
        tvStatus.setText(status.name());

        if (status == NodeStatus.ACTIVE) {
            tvStatus.setBackgroundResource(R.drawable.bg_badge_pass);
            tvStatus.setTextColor(Color.parseColor("#10B981"));
            layoutAvail.setBackgroundResource(R.drawable.bg_badge_pass);
            tvAvailTitle.setText("Disponible para auditoría");
            tvAvailTitle.setTextColor(Color.parseColor("#10B981"));
            tvAvailDesc.setText("Puedes seleccionar este nodo al preparar una prueba en el Dashboard.");
        } else if (status == NodeStatus.EXECUTING) {
            tvStatus.setBackgroundResource(R.drawable.bg_badge_accent);
            tvStatus.setTextColor(Color.parseColor("#67DDEB"));
            layoutAvail.setBackgroundResource(R.drawable.bg_badge_accent);
            tvAvailTitle.setText("Prueba en curso");
            tvAvailTitle.setTextColor(Color.parseColor("#67DDEB"));
            tvAvailDesc.setText("El nodo está ocupado procesando una auditoría en vivo.");
        } else if (status == NodeStatus.ERROR) {
            tvStatus.setBackgroundResource(R.drawable.bg_badge_fail);
            tvStatus.setTextColor(Color.parseColor("#FDA4AF"));
            layoutAvail.setBackgroundResource(R.drawable.bg_badge_fail);
            tvAvailTitle.setText("El nodo requiere atención");
            tvAvailTitle.setTextColor(Color.parseColor("#FDA4AF"));
            tvAvailDesc.setText(node.getErrorReason() != null ? node.getErrorReason() : "Error no especificado.");
        } else {
            tvStatus.setBackgroundResource(R.drawable.bg_badge_inactive);
            tvStatus.setTextColor(Color.parseColor("#94A3B8"));
            layoutAvail.setBackgroundResource(R.drawable.bg_badge_inactive);
            tvAvailTitle.setText("Nodo no disponible");
            tvAvailTitle.setTextColor(Color.parseColor("#94A3B8"));
            tvAvailDesc.setText("Comprueba la alimentación y conexión WiFi del ESP32.");
        }

        btnClose.setOnClickListener(v -> dialog.dismiss());
        dialog.show();
    }

    @Override
    public void onDestroyView() {
        handler.removeCallbacksAndMessages(null);
        com.example.frontend.data.realtime.WebSocketManager.getInstance(requireContext()).removeEventListener(nodeListener);
        super.onDestroyView();
        if (detailDialog != null) { detailDialog.dismiss(); detailDialog = null; }
        binding = null;
    }
}
