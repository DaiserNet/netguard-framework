package com.example.frontend.data.model;

import com.google.gson.GsonBuilder;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.Strictness;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import java.io.StringReader;
import java.util.UUID;

/** Local front-end draft. No server ID or synchronization is implied. */
public class InfrastructureDraft {
    public String localId = UUID.randomUUID().toString();
    public String infrastructure;
    public String alias;
    public String nodeType;
    public String idAccion;
    public JsonObject config;

    public static InfrastructureDraft create(String name, String alias, String type, String action, String json) {
        if (name.trim().isEmpty()) throw new IllegalArgumentException("Ingresa el nombre de la infraestructura.");
        if (alias.trim().isEmpty()) throw new IllegalArgumentException("Ingresa el alias del host.");
        if (!"Servidor".equals(type) && !"Host".equals(type)) throw new IllegalArgumentException("Selecciona Servidor o Host.");
        if (action.trim().isEmpty()) throw new IllegalArgumentException("Ingresa el identificador de acción.");
        JsonObject config;
        try {
            JsonReader reader = new JsonReader(new StringReader(json));
            reader.setStrictness(Strictness.STRICT);
            config = JsonParser.parseReader(reader).getAsJsonObject();
            if (reader.peek() != JsonToken.END_DOCUMENT) throw new IllegalArgumentException();
        } catch (Exception e) {
            throw new IllegalArgumentException("La configuración debe ser un objeto JSON válido, con claves entre comillas y sin texto adicional.");
        }
        for (String key : new String[]{"host", "dirIp", "mask", "gateway"}) {
            if (!config.has(key) || !config.get(key).isJsonPrimitive() || !config.getAsJsonPrimitive(key).isString()
                    || config.get(key).getAsString().trim().isEmpty()) {
                throw new IllegalArgumentException("La propiedad \"" + key + "\" es obligatoria y debe ser texto.");
            }
        }
        for (String key : new String[]{"dirIp", "mask", "gateway"}) {
            if (!isIpv4(config.get(key).getAsString())) throw new IllegalArgumentException("La propiedad \"" + key + "\" debe ser una dirección IPv4 válida.");
        }
        long mask = 0;
        for (String octet : config.get("mask").getAsString().split("\\.")) mask = (mask << 8) | Integer.parseInt(octet);
        long inverted = (~mask) & 0xffffffffL;
        if ((inverted & (inverted + 1)) != 0) throw new IllegalArgumentException("La máscara de red debe tener bits contiguos (ej. 255.255.255.0).");
        InfrastructureDraft draft = new InfrastructureDraft();
        draft.infrastructure = name.trim();
        draft.alias = alias.trim();
        draft.nodeType = type;
        draft.idAccion = action.trim();
        draft.config = config;
        return draft;
    }

    private static boolean isIpv4(String value) {
        String[] parts = value.split("\\.", -1);
        if (parts.length != 4) return false;
        for (String p : parts) {
            if (!p.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(p) > 255) return false;
        }
        return true;
    }

    /** Provisional contract for the future /register/infra endpoint, export only. */
    public JsonObject payload() {
        JsonObject body = new JsonObject();
        body.addProperty("idAccion", idAccion);
        body.addProperty("alias", alias);
        JsonObject properties = config.deepCopy();
        properties.addProperty("infraestructura", infrastructure);
        properties.addProperty("tipoNodo", nodeType);
        body.add("config", properties);
        return body;
    }

    public String toJson() {
        return new GsonBuilder().setPrettyPrinting().disableHtmlEscaping().create().toJson(payload());
    }
}
