package com.example.frontend.data.edge;

import com.google.gson.*;
import java.util.*;
import java.time.Instant;
import java.security.MessageDigest;
import java.util.regex.Pattern;

/** Proposed client contract only; the server remains responsible for authorization and evaluation. */
public final class EdgeContracts {
    public static final String VERSION = "1.0.0-draft.1";
    public static final List<String> VECTORS = Collections.unmodifiableList(Arrays.asList("TCP_CONNECT","TCP_PORT_CHECK","LIMITED_RECON","DNS_CHECK","TLS_CHECK","PCAP"));
    public static final List<String> STATES = Arrays.asList("SENT","RECEIVED","RUNNING","COMPLETED","ERROR");
    public static final Pattern ID = Pattern.compile("^[A-Za-z0-9][A-Za-z0-9._:-]{0,99}$");
    private static final Pattern HOST = Pattern.compile("^(?=.{1,253}$)([A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\\.)*[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?$");
    private EdgeContracts() {}
    public static String text(JsonObject o,String key) {return o.has(key)&&!o.get(key).isJsonNull()&&o.get(key).isJsonPrimitive()?o.get(key).getAsString():"";}
    public static JsonArray array(JsonObject o,String key) {return o.has(key)&&o.get(key).isJsonArray()?o.getAsJsonArray(key):new JsonArray();}
    public static boolean bool(JsonObject o,String key) {return o.has(key)&&o.get(key).isJsonPrimitive()&&o.getAsJsonPrimitive(key).isBoolean()&&o.get(key).getAsBoolean();}
    private static boolean string(JsonObject o,String key) {return o.has(key)&&o.get(key).isJsonPrimitive()&&o.getAsJsonPrimitive(key).isString();}
    private static void require(boolean value,String message) {if(!value)throw new IllegalArgumentException(message);}
    public static boolean ipv4(String value) {
        if(!value.matches("(0|[1-9]\\d{0,2})(\\.(0|[1-9]\\d{0,2})){3}"))return false;
        for(String p:value.split("\\."))if(Integer.parseInt(p)>255)return false;return true;
    }
    public static boolean contains(JsonArray values,String value) {for(JsonElement e:values)if(e.isJsonPrimitive()&&e.getAsString().equals(value))return true;return false;}
    private static boolean integer(JsonElement e,int min,int max) {try{return e!=null&&e.isJsonPrimitive()&&e.getAsJsonPrimitive().isNumber()&&e.getAsBigDecimal().stripTrailingZeros().scale()<=0&&e.getAsBigDecimal().compareTo(java.math.BigDecimal.valueOf(min))>=0&&e.getAsBigDecimal().compareTo(java.math.BigDecimal.valueOf(max))<=0;}catch(Exception ignored){return false;}}
    public static JsonObject node(JsonObject input) {
        JsonObject n=input.deepCopy();
        for(String[] alias:new String[][]{{"nodeId","node_id"},{"firmwareVersion","firmware_version"},{"logicalSegment","logical_segment"},{"lastActivityAt","last_activity_at"},{"ipAddress","ip"}})
            if(!n.has(alias[0]))n.addProperty(alias[0],text(input,alias[1]));
        String type=text(input,"deviceType");if(type.isEmpty())type=text(input,"device_type");if(type.isEmpty())type="ESP32";
        if(!type.equals("ESP32")&&!type.equals("ORANGE_PI"))type="UNKNOWN";
        n.addProperty("deviceType",type);JsonArray caps=new JsonArray();
        if(!type.equals("UNKNOWN"))for(JsonElement cap:array(input,"capabilities"))if(cap.isJsonPrimitive()&&VECTORS.contains(cap.getAsString())&&!contains(caps,cap.getAsString()))caps.add(cap.getAsString());
        n.add("capabilities",caps);return n;
    }
    public static String availability(JsonObject n,long now) {
        String state=text(n,"status");if(!state.equals("ACTIVE"))return state.isEmpty()?"DESCONOCIDO":state;
        try {long at=Instant.parse(text(n,"lastActivityAt")).toEpochMilli();return now-at>15000||at>now+5000?"SIN SEÑAL RECIENTE":"ACTIVE";}
        catch(Exception ignored){return "SIN SEÑAL RECIENTE";}
    }
    public static JsonObject manifest(JsonObject m) {
        require(text(m,"contractVersion").equals(VERSION)&&bool(m,"enabled")&&m.has("targets")&&m.get("targets").isJsonArray()&&m.has("authorizedSegments")&&m.get("authorizedSegments").isJsonArray()&&m.has("vectors")&&m.get("vectors").isJsonArray()&&m.has("pcapDownload")&&m.get("pcapDownload").isJsonPrimitive()&&m.getAsJsonPrimitive("pcapDownload").isBoolean()&&integer(m.get("maxEvidenceBytes"),24,10485760),"Backend Edge pendiente o contrato incompatible. No se habilitaron operaciones.");
        for(JsonElement v:array(m,"vectors"))require(v.isJsonPrimitive()&&VECTORS.contains(v.getAsString()),"Vector del manifiesto inválido.");
        for(JsonElement s:array(m,"authorizedSegments"))require(s.isJsonPrimitive()&&ID.matcher(s.getAsString()).matches(),"Segmento del manifiesto inválido.");
        for(JsonElement entry:array(m,"targets")) {
            require(entry.isJsonObject(),"Destino inválido.");JsonObject t=entry.getAsJsonObject();
            require(ID.matcher(text(t,"targetId")).matches()&&!text(t,"label").isEmpty()&&ipv4(text(t,"ipAddress"))&&t.has("ports")&&t.get("ports").isJsonArray()&&t.has("vectors")&&t.get("vectors").isJsonArray()&&integer(t.get("maxDurationMs"),1000,60000),"Política de destino inválida.");
            for(JsonElement p:array(t,"ports"))require(integer(p,1,65535),"Puerto de destino inválido.");
            for(JsonElement v:array(t,"vectors"))require(v.isJsonPrimitive()&&VECTORS.contains(v.getAsString()),"Vector de destino inválido.");
        }
        return m;
    }
    public static JsonObject execution(JsonObject e) {
        require(text(e,"contractVersion").equals(VERSION),"Versión de evento Edge incompatible.");
        for(String key:Arrays.asList("executionId","commandId","auditId","testId","nodeId"))require(string(e,key)&&ID.matcher(text(e,key)).matches(),"Correlación incompleta: "+key);
        require(VECTORS.contains(text(e,"vector"))&&STATES.contains(text(e,"status"))&&integer(e.get("sequence"),0,Integer.MAX_VALUE),"Estado o secuencia Edge inválidos.");
        try {Instant.parse(text(e,"occurredAt"));}catch(Exception bad){throw new IllegalArgumentException("Fecha de evento inválida.");}
        require(e.has("observations")&&e.get("observations").isJsonArray()&&e.has("evidence")&&e.get("evidence").isJsonArray()&&e.has("expectation")&&e.get("expectation").isJsonObject(),"Resultado Edge incompleto.");
        String status=text(e,"status"),verdict=text(e,"verdict");
        require(status.equals("ERROR")?verdict.equals("ERROR"):status.equals("COMPLETED")?Arrays.asList("PASS","FAIL").contains(verdict):e.has("verdict")&&e.get("verdict").isJsonNull(),"Estado y evaluación incompatibles.");
        for(JsonElement value:array(e,"observations")) {
            require(value.isJsonObject(),"Observación inválida.");JsonObject o=value.getAsJsonObject();
            require(integer(o.get("port"),1,65535)&&Arrays.asList("CONNECTED","RST","TIMEOUT","NO_ROUTE","EXECUTION_ERROR","BLOCKED_CORROBORATED").contains(text(o,"diagnostic"))&&o.has("durationMs")&&o.get("durationMs").isJsonPrimitive()&&o.getAsJsonPrimitive("durationMs").isNumber()&&Double.isFinite(o.get("durationMs").getAsDouble())&&o.get("durationMs").getAsDouble()>=0&&o.has("firewallCorroborated")&&o.get("firewallCorroborated").isJsonPrimitive()&&o.getAsJsonPrimitive("firewallCorroborated").isBoolean()&&o.has("detail")&&o.get("detail").isJsonPrimitive(),"Observación TCP inválida.");
        }
        for(JsonElement value:array(e,"evidence")) {
            require(value.isJsonObject(),"Evidencia inválida.");JsonObject p=value.getAsJsonObject();
            require(string(p,"evidenceId")&&string(p,"sha256")&&ID.matcher(text(p,"evidenceId")).matches()&&text(p,"executionId").equals(text(e,"executionId"))&&text(p,"nodeId").equals(text(e,"nodeId"))&&text(p,"sha256").matches("[a-f0-9]{64}")&&integer(p.get("sizeBytes"),0,10485760)&&text(p,"mediaType").equals("application/vnd.tcpdump.pcap")&&Arrays.asList("PENDING","VERIFIED","REJECTED").contains(text(p,"status")),"Metadatos PCAP inválidos.");
        }
        if(e.has("dns")){require(e.get("dns").isJsonObject(),"DNS inválido.");JsonObject d=e.getAsJsonObject("dns");require(!text(d,"server").isEmpty()&&!text(d,"query").isEmpty()&&!text(d,"rcode").isEmpty()&&d.has("answers")&&d.get("answers").isJsonArray()&&d.has("durationMs")&&d.get("durationMs").isJsonPrimitive()&&d.getAsJsonPrimitive("durationMs").isNumber()&&Double.isFinite(d.get("durationMs").getAsDouble())&&d.get("durationMs").getAsDouble()>=0,"Observación DNS incompleta.");}
        if(e.has("tls")){require(e.get("tls").isJsonObject(),"TLS inválido.");JsonObject t=e.getAsJsonObject("tls");require(!text(t,"hostname").isEmpty()&&t.has("version")&&(t.get("version").isJsonNull()||string(t,"version"))&&t.has("certificateVerified")&&(t.get("certificateVerified").isJsonNull()||(t.get("certificateVerified").isJsonPrimitive()&&t.getAsJsonPrimitive("certificateVerified").isBoolean()))&&t.has("error")&&(t.get("error").isJsonNull()||string(t,"error")),"Observación TLS incompleta.");}
        return e;
    }
    private static int rank(String state){return state.equals("ERROR")?3:Arrays.asList("SENT","RECEIVED","RUNNING","COMPLETED").indexOf(state);}
    public static boolean merge(List<JsonObject> rows,JsonObject next) {
        JsonObject old=null;for(JsonObject row:rows)if(text(row,"executionId").equals(text(next,"executionId"))){old=row;break;}
        if(old!=null){if(next.get("sequence").getAsLong()<=old.get("sequence").getAsLong()||rank(text(next,"status"))<rank(text(old,"status"))||(Arrays.asList("COMPLETED","ERROR").contains(text(old,"status"))&&(!text(next,"status").equals(text(old,"status"))||!text(next,"verdict").equals(text(old,"verdict")))))return false;
            for(String key:Arrays.asList("commandId","auditId","testId","nodeId","vector"))if(!text(old,key).equals(text(next,key)))return false;rows.remove(old);}
        rows.add(0,next);rows.sort((a,b)->Instant.parse(text(b,"occurredAt")).compareTo(Instant.parse(text(a,"occurredAt"))));if(rows.size()>200)rows.remove(rows.size()-1);return true;
    }
    public static void registration(JsonObject d,JsonObject manifest) {
        require(text(d,"contractVersion").equals(VERSION)&&string(d,"nodeId")&&string(d,"logicalSegment")&&ID.matcher(text(d,"nodeId")).matches()&&text(d,"nodeId").length()<=50&&ID.matcher(text(d,"logicalSegment")).matches()&&ipv4(text(d,"ipAddress"))&&!text(d,"firmwareVersion").trim().isEmpty()&&text(d,"firmwareVersion").length()<=50&&!text(d,"agentVersion").trim().isEmpty()&&text(d,"agentVersion").length()<=255&&Arrays.asList("ESP32","ORANGE_PI").contains(text(d,"deviceType"))&&d.has("capabilities")&&d.get("capabilities").isJsonArray(),"Revisa identidad, versiones, IPv4, segmento y capacidades.");
        Set<String> seen=new HashSet<>();for(JsonElement cap:array(d,"capabilities"))require(cap.isJsonPrimitive()&&VECTORS.contains(cap.getAsString())&&seen.add(cap.getAsString()),"Capacidades inválidas o repetidas.");
        if(manifest!=null)require(contains(array(manifest,"authorizedSegments"),text(d,"logicalSegment")),"Segmento no autorizado.");
    }
    /** The form stores all fields as JSON; only the agreed proposal is emitted. */
    public static JsonObject createTest(JsonObject draft,List<JsonObject> nodes,JsonObject manifest,long now) {
        require(manifest!=null,"Comprueba primero el contrato Edge.");require(ID.matcher(text(draft,"auditId")).matches(),"Identificador de auditoría inválido.");
        JsonObject node=null,target=null;for(JsonObject n:nodes)if(text(n,"nodeId").equals(text(draft,"nodeId")))node=n;
        for(JsonElement t:array(manifest,"targets"))if(text(t.getAsJsonObject(),"targetId").equals(text(draft,"targetId")))target=t.getAsJsonObject();
        require(node!=null&&availability(node,now).equals("ACTIVE"),"Selecciona una sonda activa con señal reciente.");
        require(contains(array(manifest,"authorizedSegments"),text(node,"logicalSegment")),"Segmento no autorizado.");String vector=text(draft,"vector");
        require(target!=null&&contains(array(node,"capabilities"),vector)&&contains(array(manifest,"vectors"),vector)&&contains(array(target,"vectors"),vector),"El vector no está habilitado para esta sonda y destino.");
        JsonArray ports=new JsonArray();Set<Integer> unique=new HashSet<>();String[] raw=text(draft,"ports").split(",",-1);
        require(raw.length<=32,"Usa hasta 32 puertos.");for(String part:raw){require(part.trim().matches("\\d{1,5}"),"Puertos inválidos.");int p=Integer.parseInt(part.trim());require(p>=1&&p<=65535&&unique.add(p)&&contains(array(target,"ports"),Integer.toString(p)),"Puertos repetidos o no autorizados.");ports.add(p);}
        require(vector.equals("LIMITED_RECON")||ports.size()==1,"Este vector requiere un único puerto.");
        require(integer(draft.get("durationMs"),1000,Math.min(60000,target.get("maxDurationMs").getAsInt())),"Duración fuera del límite autorizado.");
        JsonObject body=new JsonObject();body.addProperty("contractVersion",VERSION);body.addProperty("auditId",text(draft,"auditId"));body.addProperty("sourceNodeId",text(node,"nodeId"));body.addProperty("targetId",text(target,"targetId"));body.addProperty("vector",vector);body.addProperty("protocol",vector.equals("DNS_CHECK")?"UDP":"TCP");
        JsonObject params=new JsonObject();params.add("ports",ports);params.add("durationMs",draft.get("durationMs"));JsonObject expected=new JsonObject();
        if(Arrays.asList("TCP_CONNECT","TCP_PORT_CHECK","LIMITED_RECON").contains(vector)){require(Arrays.asList("ALLOWED","BLOCKED","UNREACHABLE").contains(text(draft,"access")),"Expectativa TCP inválida.");expected.addProperty("access",text(draft,"access"));}
        if(vector.equals("DNS_CHECK")){
            require(text(draft,"dnsServer").equals(text(target,"ipAddress"))&&HOST.matcher(text(draft,"query")).matches()&&Arrays.asList("NOERROR","NXDOMAIN","SERVFAIL","REFUSED").contains(text(draft,"rcode")),"Define servidor DNS autorizado, consulta válida y RCODE esperado.");
            params.addProperty("dnsServer",text(draft,"dnsServer"));params.addProperty("query",text(draft,"query"));expected.addProperty("rcode",text(draft,"rcode"));JsonArray answers=new JsonArray();
            for(String a:text(draft,"answers").split(","))if(!a.trim().isEmpty()){require(ipv4(a.trim()),"Las respuestas DNS esperadas deben ser IPv4.");answers.add(a.trim());}require(answers.size()<=32,"Demasiadas respuestas DNS.");expected.add("answers",answers);
        }
        if(vector.equals("TLS_CHECK")){require(HOST.matcher(text(draft,"hostname")).matches()&&Arrays.asList("TLSv1.2","TLSv1.3").contains(text(draft,"minTlsVersion")),"Hostname o versión TLS inválidos.");params.addProperty("hostname",text(draft,"hostname"));expected.addProperty("certificateVerified",bool(draft,"certificateVerified"));expected.addProperty("minTlsVersion",text(draft,"minTlsVersion"));}
        body.add("parameters",params);body.add("expectation",expected);return body;
    }
    public static void verifyPcap(byte[] bytes,JsonObject evidence,int maxBytes) throws Exception {
        require(text(evidence,"status").equals("VERIFIED")&&bytes.length>=24&&bytes.length==evidence.get("sizeBytes").getAsInt()&&bytes.length<=Math.min(maxBytes,10485760),"PCAP pendiente, rechazado o tamaño incompatible.");
        StringBuilder magic=new StringBuilder();for(int i=0;i<4;i++)magic.append(String.format(Locale.ROOT,"%02x",bytes[i]&255));require(Arrays.asList("d4c3b2a1","a1b2c3d4","4d3cb2a1","a1b23c4d","0a0d0d0a").contains(magic.toString()),"El archivo no tiene cabecera PCAP/PCAPNG válida.");
        StringBuilder hash=new StringBuilder();for(byte b:MessageDigest.getInstance("SHA-256").digest(bytes))hash.append(String.format(Locale.ROOT,"%02x",b&255));require(hash.toString().equals(text(evidence,"sha256")),"El SHA-256 no coincide. No se guardó el archivo.");
    }
}
