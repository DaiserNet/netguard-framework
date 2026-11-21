package com.example.frontend.data.repository;

import android.content.Context;
import android.content.SharedPreferences;
import com.example.frontend.data.model.*;
import com.google.gson.Gson;
import com.google.gson.reflect.TypeToken;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/** Device-private front-end persistence. Does not register anything in a backend. */
public class InfrastructureStore {
    private final SharedPreferences prefs;
    private final Gson gson = new Gson();
    private final String key;

    public InfrastructureStore(Context context) {
        prefs = context.getApplicationContext().getSharedPreferences("netguard_infrastructure", Context.MODE_PRIVATE);
        AuthUser user = AuthRepository.getInstance(context).getCurrentUser();
        key = user == null ? "guest" : user.getUsername();
    }

    public List<InfrastructureDraft> list() {
        List<InfrastructureDraft> result = gson.fromJson(prefs.getString(key, "[]"), new TypeToken<List<InfrastructureDraft>>() {}.getType());
        return result == null ? new ArrayList<>() : new ArrayList<>(result);
    }

    public void save(InfrastructureDraft draft) {
        List<InfrastructureDraft> entries = list();
        for (InfrastructureDraft entry : entries) {
            if (entry.infrastructure.equalsIgnoreCase(draft.infrastructure) && entry.alias.equalsIgnoreCase(draft.alias))
                throw new IllegalArgumentException("Ya existe ese alias en esta infraestructura. Usa otro alias.");
        }
        entries.add(draft);
        if (!prefs.edit().putString(key, gson.toJson(entries)).commit())
            throw new IllegalStateException("No fue posible guardar en el dispositivo. Intenta nuevamente.");
    }

    public void delete(String localId) {
        List<InfrastructureDraft> entries = list();
        entries.removeIf(d -> d.localId.equals(localId));
        if (!prefs.edit().putString(key, gson.toJson(entries)).commit())
            throw new IllegalStateException("No fue posible eliminar el borrador.");
    }

    public LogicalTopology merge(LogicalTopology base) {
        List<TopologyNode> nodes = new ArrayList<>(base.getNodes());
        List<TopologyEdge> edges = new ArrayList<>(base.getEdges());
        for (InfrastructureDraft draft : list()) {
            String groupId = "local-infra-" + java.util.UUID.nameUUIDFromBytes(draft.infrastructure.toLowerCase(Locale.ROOT).getBytes(java.nio.charset.StandardCharsets.UTF_8));
            if (nodes.stream().noneMatch(n -> n.getId().equals(groupId)))
                nodes.add(new TopologyNode(groupId, groupId, TopologyKind.SEGMENT, draft.infrastructure,
                        "Infraestructura local", null, null, draft.infrastructure, null, null));
            String nodeId = "local-host-" + draft.localId;
            nodes.add(new TopologyNode(nodeId, nodeId, TopologyKind.ASSET, draft.alias, draft.nodeType,
                    groupId, null, draft.infrastructure, draft.config.get("dirIp").getAsString(), null));
            edges.add(new TopologyEdge("local-membership-" + draft.localId, groupId, nodeId, "PERTENECE_A"));
        }
        return new LogicalTopology(nodes, edges);
    }
}
