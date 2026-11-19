package com.example.frontend.data.api;

import com.example.frontend.data.model.InfrastructureDraft;
import com.google.gson.JsonObject;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.UUID;

public final class InfrastructurePayloads {
    private InfrastructurePayloads() {}
    public static String stableId(String prefix, String text) {
        return prefix + UUID.nameUUIDFromBytes(text.trim().toLowerCase(Locale.ROOT).getBytes(StandardCharsets.UTF_8));
    }
    public static JsonObject segment(InfrastructureDraft draft) {
        if (draft.infrastructure.length() > 100 || draft.alias.length() > 100)
            throw new IllegalArgumentException("El nombre y el alias admiten hasta 100 caracteres en el servidor.");
        String[] ip = draft.config.get("dirIp").getAsString().split("\\.");
        String[] mask = draft.config.get("mask").getAsString().split("\\.");
        String[] network = new String[4];
        int bits = 0;
        for (int i = 0; i < 4; i++) {
            int octet = Integer.parseInt(mask[i]);
            network[i] = String.valueOf(Integer.parseInt(ip[i]) & octet);
            bits += Integer.bitCount(octet);
        }
        JsonObject body = new JsonObject();
        body.addProperty("id", stableId("android-segment-", draft.infrastructure));
        body.addProperty("name", draft.infrastructure);
        body.addProperty("cidr", String.join(".", network) + "/" + bits);
        body.addProperty("type", "LAN");
        return body;
    }
    public static JsonObject asset(InfrastructureDraft draft, String segmentId) {
        JsonObject body = new JsonObject();
        body.addProperty("id", stableId("android-asset-", segmentId + ":" + draft.alias));
        body.addProperty("name", draft.alias);
        body.addProperty("type", "Servidor".equals(draft.nodeType) ? "SERVER" : "HOST");
        body.addProperty("ip", draft.config.get("dirIp").getAsString());
        body.addProperty("segmentId", segmentId);
        return body;
    }
}
