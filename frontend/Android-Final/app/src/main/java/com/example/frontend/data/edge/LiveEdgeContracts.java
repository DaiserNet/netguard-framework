package com.example.frontend.data.edge;

import com.google.gson.*;
import java.util.*;
import static com.example.frontend.data.edge.EdgeContracts.*;

/** HTTP DTOs of the current server. Demo fixtures remain separate from live requests. */
public final class LiveEdgeContracts {
    public static final String VERSION = "1.0.0";
    public static final int MAX_PCAP_BYTES = 5 * 1024 * 1024;
    private LiveEdgeContracts() {}
    private static void require(boolean value, String message) { if (!value) throw new IllegalArgumentException(message); }
    private static int number(JsonObject data, String key, int min, int max) {
        try {
            java.math.BigDecimal value = data.get(key).getAsBigDecimal();
            require(value.stripTrailingZeros().scale() <= 0 && value.compareTo(java.math.BigDecimal.valueOf(min)) >= 0 && value.compareTo(java.math.BigDecimal.valueOf(max)) <= 0, "");
            return value.intValueExact();
        } catch (Exception e) { throw new IllegalArgumentException(key + ": utiliza un entero entre " + min + " y " + max + "."); }
    }
    public static JsonObject node(JsonObject raw) {
        JsonObject copy = raw.deepCopy();
        if (copy.has("nodeType")) copy.add("deviceType", copy.get("nodeType"));
        JsonObject result = EdgeContracts.node(copy);
        // Do not drop legacy capability aliases accepted by the backend.
        result.add("capabilities", array(raw, "capabilities").deepCopy());
        result.addProperty("architecture", text(raw, "architecture"));
        return result;
    }
    public static boolean supports(JsonObject node, String vector) {
        if (!VECTORS.contains(vector)) return false;
        if (Arrays.asList("TCP_PORT_CHECK", "DNS_CHECK", "TLS_CHECK", "PCAP").contains(vector) && !text(node,"deviceType").equals("ORANGE_PI")) return false;
        List<String> aliases = vector.equals("TCP_CONNECT") ? Arrays.asList("TCP_CONNECT","CONNECTIVITY") : vector.equals("LIMITED_RECON") ? Arrays.asList("LIMITED_RECON","RECONNAISSANCE") : vector.equals("TLS_CHECK") ? Arrays.asList("TLS_CHECK","TLS_AUDIT") : Collections.singletonList(vector);
        for (JsonElement cap : array(node,"capabilities")) if (cap.isJsonPrimitive() && aliases.contains(cap.getAsString().trim().toUpperCase(Locale.ROOT))) return true;
        return false;
    }
    /** Local view data built from GET /topology, not a server compatibility manifest. */
    public static JsonObject context(JsonObject graph) {
        JsonObject result = new JsonObject(); JsonArray targets = new JsonArray();
        for (JsonElement item : array(graph,"nodes")) {
            JsonObject asset = item.getAsJsonObject();
            if (!text(asset,"kind").equals("ASSET")) continue;
            JsonObject target = new JsonObject(); target.addProperty("targetId",text(asset,"resourceId"));
            target.addProperty("label",text(asset,"label")); target.addProperty("ipAddress",text(asset,"ip"));
            targets.add(target);
        }
        result.add("targets",targets); result.addProperty("pcapDownload",true); result.addProperty("maxEvidenceBytes",MAX_PCAP_BYTES);
        return result;
    }
    public static JsonObject registration(JsonObject draft) {
        String id = text(draft,"nodeId").trim(), segment = text(draft,"logicalSegment").trim(), version = text(draft,"firmwareVersion").trim(), type = text(draft,"deviceType");
        require(id.matches("[a-zA-Z0-9_-]{3,50}") && ipv4(text(draft,"ipAddress")) && !segment.isEmpty() && segment.length() <= 100 && !version.isEmpty() && version.length() <= 50, "Revisa identificador, IPv4, segmento y versión de la sonda.");
        require(Arrays.asList("ESP32","ORANGE_PI").contains(type),"Selecciona el tipo de sonda.");
        require(!Arrays.asList("WAN","INTERNET","PUBLIC","EXTERNAL").contains(segment.toUpperCase(Locale.ROOT)),"El segmento no está permitido por el servidor.");
        JsonObject result = new JsonObject(); result.addProperty("nodeId",id); result.addProperty("nodeType",type);
        result.addProperty("firmwareVersion",version); result.addProperty("ipAddress",text(draft,"ipAddress")); result.addProperty("logicalSegment",segment);
        JsonArray caps = array(draft,"capabilities"); if (!caps.isEmpty()) result.add("capabilities",caps.deepCopy());
        String architecture = text(draft,"architecture").trim(); require(architecture.length() <= 50,"La arquitectura admite 50 caracteres.");
        if (!architecture.isEmpty()) result.addProperty("architecture",architecture);
        return result;
    }
    public static JsonObject command(JsonObject draft, JsonObject node, JsonObject context) {
        String vector = text(draft,"vector"), audit = text(draft,"auditId").trim();
        require(!audit.isEmpty() && audit.length() <= 100,"Indica una auditoría de hasta 100 caracteres.");
        require(text(node,"nodeId").equals(text(draft,"nodeId")) && text(node,"status").equals("ACTIVE") && supports(node,vector),"Selecciona una sonda ACTIVE con la capacidad requerida.");
        boolean targetFound = false; for (JsonElement target : array(context,"targets")) if (text(target.getAsJsonObject(),"targetId").equals(text(draft,"targetId"))) targetFound = true;
        require(targetFound,"Selecciona un activo registrado en el servidor.");
        int timeoutMax = vector.equals("DNS_CHECK") ? 15000 : Arrays.asList("LIMITED_RECON","PCAP").contains(vector) ? 60000 : 30000;
        JsonObject result = new JsonObject(); result.addProperty("nodeId",text(node,"nodeId")); result.addProperty("vector",vector); result.addProperty("timeoutMs",number(draft,"durationMs",100,timeoutMax));
        if (Arrays.asList("TCP_CONNECT","TCP_PORT_CHECK","LIMITED_RECON","TLS_CHECK").contains(vector)) {
            String[] values = text(draft,"ports").trim().split("[,\\s]+",-1); require(values.length >= 1 && values.length <= 64,"Indica entre 1 y 64 puertos.");
            LinkedHashSet<Integer> unique = new LinkedHashSet<>();
            for (String value : values) { JsonObject port = new JsonObject(); port.addProperty("port",value); unique.add(number(port,"port",1,65535)); }
            if (vector.equals("TCP_CONNECT") || vector.equals("TLS_CHECK")) { require(unique.size() == 1,"Este vector requiere un único puerto."); result.addProperty("port",unique.iterator().next()); }
            else { JsonArray ports = new JsonArray(); for (int port : unique) ports.add(port); result.add("ports",ports); }
        }
        if (vector.equals("DNS_CHECK")) {
            String domain = text(draft,"query").trim(), record = text(draft,"recordType");
            require(domain.matches("[a-zA-Z0-9._-]{1,253}"),"Indica un dominio DNS válido.");
            require(Arrays.asList("A","AAAA","CNAME","TXT","MX","PTR").contains(record),"Selecciona un tipo de registro DNS válido.");
            result.addProperty("domain",domain); result.addProperty("recordType",record);
        }
        if (vector.equals("TLS_CHECK")) {
            String host = text(draft,"hostname").trim(); require(!host.isEmpty() && host.length() <= 253 && !host.matches(".*\\s.*"),"Indica un hostname TLS/SNI válido.");
            result.addProperty("tlsHostname",host); result.addProperty("verifyCertificate",bool(draft,"certificateVerified"));
        }
        if (vector.equals("PCAP")) {
            result.addProperty("durationSeconds",number(draft,"captureSeconds",1,60)); result.addProperty("maxPackets",number(draft,"maxPackets",1,1000)); result.addProperty("snaplen",number(draft,"snaplen",64,65535));
            String filter = text(draft,"pcapFilter").trim(), iface = text(draft,"interface").trim(); require(filter.length() <= 255 && iface.length() <= 50,"Filtro o interfaz demasiado largos.");
            if (!filter.isEmpty()) result.addProperty("pcapFilter",filter); if (!iface.isEmpty()) result.addProperty("interface",iface);
        }
        return result;
    }
    public static JsonObject createCase(JsonObject draft, JsonObject command) {
        String vector = text(command,"vector"), expected = text(draft,"access");
        require(Arrays.asList("ALLOWED","BLOCKED","UNREACHABLE").contains(expected),"Selecciona el resultado esperado.");
        JsonObject result = new JsonObject(); result.addProperty("auditId",text(draft,"auditId").trim()); result.addProperty("sourceNodeId",text(command,"nodeId")); result.addProperty("targetId",text(draft,"targetId")); result.addProperty("vector",vector);
        result.addProperty("protocol",vector.equals("DNS_CHECK") ? "DNS" : vector.equals("TLS_CHECK") ? "TLS" : "TCP");
        if (command.has("port")) result.add("port",command.get("port")); else if (vector.equals("DNS_CHECK")) result.addProperty("port",53);
        result.addProperty("expectedResult",expected); return result;
    }
    /** Map actual persisted IDs/telemetry into the existing presentation model; never invent IDs or verdicts. */
    public static JsonObject execution(JsonObject raw) {
        require(!text(raw,"executionId").isEmpty(),"Respuesta sin executionId.");
        JsonObject result = raw.deepCopy(), test = raw.has("testCase") && raw.get("testCase").isJsonObject() ? raw.getAsJsonObject("testCase") : new JsonObject();
        result.addProperty("testId",text(raw,"testCaseId")); result.addProperty("auditId",text(test,"auditId"));
        if (!raw.has("verdict")) result.add("verdict",raw.has("evaluation") ? raw.get("evaluation") : JsonNull.INSTANCE);
        result.addProperty("occurredAt",!text(raw,"updatedAt").isEmpty() ? text(raw,"updatedAt") : text(raw,"createdAt"));
        JsonObject expected = new JsonObject(); if (test.has("expectedResult")) expected.add("access",test.get("expectedResult")); result.add("expectation",expected);
        JsonObject telemetry = raw.has("telemetrySummary") && raw.get("telemetrySummary").isJsonObject() ? raw.getAsJsonObject("telemetrySummary") : new JsonObject();
        result.add("observations",array(telemetry,"portObservations"));
        if (telemetry.has("dnsDetails") && !telemetry.get("dnsDetails").isJsonNull()) result.add("dns",telemetry.get("dnsDetails"));
        if (telemetry.has("tlsDetails") && !telemetry.get("tlsDetails").isJsonNull()) result.add("tls",telemetry.get("tlsDetails"));
        result.addProperty("technicalError",text(telemetry,"diagnostic")); result.addProperty("forensicNote",text(telemetry,"forensicNote"));
        JsonArray evidence = new JsonArray(); for (JsonElement item : array(raw,"pcapEvidences")) {
            JsonObject file = item.getAsJsonObject().deepCopy(); file.addProperty("evidenceId",text(file,"id"));
            if (file.has("fileSizeBytes")) file.add("sizeBytes",file.get("fileSizeBytes")); file.addProperty("sha256",text(file,"sha256Hash")); evidence.add(file);
        }
        result.add("evidence",evidence); return result;
    }
    public static void merge(List<JsonObject> rows, JsonObject next) {
        rows.removeIf(old -> text(old,"executionId").equals(text(next,"executionId"))); rows.add(0,next);
        rows.sort((a,b) -> text(b,"occurredAt").compareTo(text(a,"occurredAt"))); while (rows.size() > 200) rows.remove(rows.size()-1);
    }
}
