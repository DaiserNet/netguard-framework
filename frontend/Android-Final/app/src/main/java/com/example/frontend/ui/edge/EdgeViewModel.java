package com.example.frontend.ui.edge;

import android.app.Application;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import androidx.annotation.NonNull;
import androidx.lifecycle.AndroidViewModel;
import androidx.lifecycle.MutableLiveData;
import com.example.frontend.data.api.*;
import com.example.frontend.data.edge.*;
import com.example.frontend.data.realtime.WebSocketManager;
import com.example.frontend.data.repository.AuthRepository;
import com.google.gson.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import java.util.concurrent.*;
import okhttp3.ResponseBody;
import retrofit2.*;

/** Session-scoped client state. It contains no backend evaluator or MQTT publisher. */
public class EdgeViewModel extends AndroidViewModel {
    public final MutableLiveData<Integer> changed = new MutableLiveData<>(0);
    public final MutableLiveData<String> downloadReady = new MutableLiveData<>();
    public final List<JsonObject> nodes = new ArrayList<>(), executions = new ArrayList<>(), scenarios = new ArrayList<>();
    public JsonObject manifest;
    public boolean demo, busy, demoHeartbeats = true;
    public String message = "", error = "", selectedId = "";
    public JsonObject draft = new JsonObject(), registration = new JsonObject();
    public String scenarioKey = "tcp-pass";
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private final List<Call<?>> calls = new ArrayList<>();
    private final EdgeApiService api;
    private boolean closed, historyLoading;
    private String savedCaseId="", savedFingerprint="";
    private int selectionVersion;
    private byte[] downloadBytes;
    private final WebSocketManager.OnEventListener listener = (event,data) -> {
        if (!demo && manifest != null && Arrays.asList("execution.status.changed","audit.evaluated","evidence.stored").contains(event)) history();
    };
    private final Runnable ticker = new Runnable() {
        private int seconds;
        @Override public void run() {
            if (closed) return;
            if (demo && demoHeartbeats) for (JsonObject node : nodes)
                if (EdgeContracts.text(node,"status").equals("ACTIVE")) node.addProperty("lastActivityAt",Instant.now().toString());
            notifyChanged();
            if (++seconds % 5 == 0 && !demo && manifest != null && !busy) history();
            main.postDelayed(this,1000);
        }
    };
    public EdgeViewModel(@NonNull Application application) {
        super(application);
        api=ApiClient.getInstance(application).getEdgeService();
        demo=AuthRepository.getInstance(application).isDemoSession();
        defaults();
        WebSocketManager.getInstance(application).addEventListener(listener);
        main.post(ticker);
        load();
    }
    private void defaults() {
        draft.addProperty("auditId","audit-edge-01");draft.addProperty("nodeId","");draft.addProperty("targetId","");draft.addProperty("vector","TCP_CONNECT");draft.addProperty("ports","80");draft.addProperty("durationMs",5000);draft.addProperty("access","ALLOWED");draft.addProperty("dnsServer","");draft.addProperty("query","service.lab.invalid");draft.addProperty("rcode","NOERROR");draft.addProperty("answers","");draft.addProperty("hostname","service.lab.invalid");draft.addProperty("certificateVerified",true);draft.addProperty("minTlsVersion","TLSv1.2");
        draft.addProperty("recordType","A");draft.addProperty("captureSeconds",10);draft.addProperty("maxPackets",100);draft.addProperty("snaplen",65535);draft.addProperty("pcapFilter","");draft.addProperty("interface","");
        registration.addProperty("architecture","arm64");registration.addProperty("contractVersion",EdgeContracts.VERSION);registration.addProperty("nodeId","");registration.addProperty("firmwareVersion","1.0.0");registration.addProperty("ipAddress","");registration.addProperty("logicalSegment","");registration.addProperty("deviceType","ORANGE_PI");registration.addProperty("agentVersion","demo-agent");registration.add("capabilities",new JsonArray());
    }
    private void notifyChanged() {if(!closed)changed.setValue(changed.getValue()==null?1:changed.getValue()+1);}
    private <T> void request(Call<T> call,java.util.function.Consumer<T> success) {request(call,success,true);}
    private <T> void request(Call<T> call,java.util.function.Consumer<T> success,boolean foreground) {
        calls.add(call);
        call.enqueue(new Callback<T>() {
            @Override public void onResponse(Call<T> call,Response<T> response) {
                calls.remove(call);if(closed)return;
                try {if(!response.isSuccessful()||response.body()==null)throw new IllegalArgumentException(ApiErrors.message(response));success.accept(response.body());}
                catch(Exception e){if(foreground)busy=false;error=(e.getMessage()==null?"Respuesta incompatible.":e.getMessage())+(savedCaseId.isEmpty()?"":" Caso conservado: "+savedCaseId+". Revisa el historial antes de reenviar.");historyLoading=false;}
                notifyChanged();
            }
            @Override public void onFailure(Call<T> call,Throwable t) {
                calls.remove(call);if(closed||call.isCanceled())return;if(foreground)busy=false;error="No se pudo contactar al servidor. Revisa la red. Si estabas enviando una orden, consulta el historial antes de reenviar.";notifyChanged();
            }
        });
    }
    public void load() {
        if(busy)return;busy=true;error="";notifyChanged();
        if(demo) {
            io.execute(() -> {
                try(InputStream stream=getApplication().getAssets().open("edge-demo/demo.json")) {
                    JsonObject data=JsonParser.parseString(new String(readBounded(stream,1048576),StandardCharsets.UTF_8)).getAsJsonObject();
                    EdgeContracts.manifest(data.getAsJsonObject("manifest"));
                    for(JsonElement scenario:EdgeContracts.array(data,"scenarios"))EdgeContracts.execution(scenario.getAsJsonObject().getAsJsonObject("execution"));
                    main.post(() -> {if(closed)return;manifest=data.getAsJsonObject("manifest");nodes.clear();scenarios.clear();
                        for(JsonElement raw:EdgeContracts.array(data,"nodes")){JsonObject n=EdgeContracts.node(raw.getAsJsonObject());if(EdgeContracts.text(n,"status").equals("ACTIVE"))n.addProperty("lastActivityAt",Instant.now().toString());nodes.add(n);}
                        for(JsonElement raw:EdgeContracts.array(data,"scenarios"))scenarios.add(raw.getAsJsonObject());busy=false;message="Demostración local: no se publican comandos ni se registran equipos en servidor.";notifyChanged();});
                } catch(Exception e){fail(e);}
            });
        } else request(api.nodes(),values -> {
            nodes.clear();for(JsonObject n:values)nodes.add(LiveEdgeContracts.node(n));
            request(api.topology(),graph -> {manifest=LiveEdgeContracts.context(graph);busy=false;message="Inventario y topología recibidos. El servidor valida permisos y capacidades.";history();});
        });
    }
    public void connect() { if (!demo) load(); }
    private void ready() { if(manifest==null)throw new IllegalStateException("Actualiza primero el inventario y la topología.");if(demo)EdgeContracts.manifest(manifest); }
    public void inspect(String id) {
        selectedId=id;if(demo){notifyChanged();return;}final int version=++selectionVersion;
        request(api.execution(id),raw->{if(version!=selectionVersion)return;LiveEdgeContracts.merge(executions,LiveEdgeContracts.execution(raw));},false);
    }
    public void history() {
        if(demo||manifest==null||historyLoading)return;historyLoading=true;
        Call<List<JsonObject>> call=api.history();calls.add(call);
        call.enqueue(new Callback<List<JsonObject>>() {
            @Override public void onResponse(Call<List<JsonObject>> call,Response<List<JsonObject>> response) {
                calls.remove(call);historyLoading=false;if(closed)return;
                try {if(!response.isSuccessful()||response.body()==null)throw new IllegalArgumentException(ApiErrors.message(response));
                    List<JsonObject> valid=new ArrayList<>();for(JsonObject row:response.body())valid.add(LiveEdgeContracts.execution(row));
                    for(JsonObject row:valid)LiveEdgeContracts.merge(executions,row);if(selectedId.isEmpty()&&!executions.isEmpty())selectedId=EdgeContracts.text(executions.get(0),"executionId");if(!selectedId.isEmpty())inspect(selectedId);
                }catch(Exception e){error=e.getMessage();}notifyChanged();
            }
            @Override public void onFailure(Call<List<JsonObject>> call,Throwable t) {calls.remove(call);historyLoading=false;if(!closed&&!call.isCanceled()){error="No se pudo actualizar el historial Edge.";notifyChanged();}}
        });
    }
    public void accept(JsonObject data) {
        try {if(demo)EdgeContracts.merge(executions,EdgeContracts.execution(data.deepCopy()));else LiveEdgeContracts.merge(executions,LiveEdgeContracts.execution(data.deepCopy()));if(selectedId.isEmpty())selectedId=EdgeContracts.text(data,"executionId");}
        catch(Exception ignored){error="Se ignoró un evento Edge incompatible. Actualiza el historial.";}notifyChanged();
    }
    public void register() {
        if(busy)return;error="";
        try {ready();if(demo)EdgeContracts.registration(registration,manifest);else LiveEdgeContracts.registration(registration);busy=true;notifyChanged();
            if(demo){JsonObject n=registration.deepCopy();n.addProperty("status","ACTIVE");n.addProperty("lastActivityAt",Instant.now().toString());upsert(EdgeContracts.node(n));busy=false;message="Inventario de demostración actualizado por nodeId.";notifyChanged();}
            else request(api.register(LiveEdgeContracts.registration(registration)),value->{upsert(LiveEdgeContracts.node(value));busy=false;message="Registro confirmado por el servidor.";});
        }catch(Exception e){busy=false;error=e.getMessage();notifyChanged();}
    }
    private void upsert(JsonObject node) {nodes.removeIf(n->EdgeContracts.text(n,"nodeId").equals(EdgeContracts.text(node,"nodeId")));nodes.add(0,node);}
    public String exportRegistration() {if(demo){EdgeContracts.registration(registration,null);return new GsonBuilder().setPrettyPrinting().create().toJson(registration);}return new GsonBuilder().setPrettyPrinting().create().toJson(LiveEdgeContracts.registration(registration));}
    public void useScenario(String key) {
        scenarioKey=key;for(JsonObject s:scenarios)if(EdgeContracts.text(s,"key").equals(key)) {
            JsonObject e=s.getAsJsonObject("execution"),expected=e.getAsJsonObject("expectation");
            draft.addProperty("access",expected.has("access")?EdgeContracts.text(expected,"access"):"ALLOWED");draft.addProperty("rcode",expected.has("rcode")?EdgeContracts.text(expected,"rcode"):"NOERROR");
            List<String> answers=new ArrayList<>();for(JsonElement a:EdgeContracts.array(expected,"answers"))answers.add(a.getAsString());draft.addProperty("answers",String.join(",",answers));
            draft.addProperty("certificateVerified",!expected.has("certificateVerified")||EdgeContracts.bool(expected,"certificateVerified"));draft.addProperty("minTlsVersion",expected.has("minTlsVersion")?EdgeContracts.text(expected,"minTlsVersion"):"TLSv1.2");
            List<String> ports=new ArrayList<>();for(JsonElement o:EdgeContracts.array(e,"observations"))ports.add(EdgeContracts.text(o.getAsJsonObject(),"port"));
            String vector=EdgeContracts.text(draft,"vector");draft.addProperty("ports",ports.isEmpty()?vector.equals("DNS_CHECK")?"53":vector.equals("TLS_CHECK")?"443":"80":String.join(",",ports));
            if(e.has("dns"))draft.addProperty("query",EdgeContracts.text(e.getAsJsonObject("dns"),"query"));if(e.has("tls"))draft.addProperty("hostname",EdgeContracts.text(e.getAsJsonObject("tls"),"hostname"));
        }
    }
    public void dispatch() {
        if(busy)return;error="";
        try {
            ready();
            if(demo){JsonObject body=EdgeContracts.createTest(draft,nodes,manifest,System.currentTimeMillis());busy=true;simulate(body);return;}
            final JsonObject snapshot=draft.deepCopy();busy=true;notifyChanged();
            request(api.node(EdgeContracts.text(snapshot,"nodeId")),rawNode->{
                JsonObject node=LiveEdgeContracts.node(rawNode);upsert(node);
                JsonObject command=LiveEdgeContracts.command(snapshot,node,manifest);
                JsonObject body=LiveEdgeContracts.createCase(snapshot,command);
                String fingerprint=body.toString()+command.toString();
                if(savedCaseId.isEmpty()||!savedFingerprint.equals(fingerprint)) {
                    request(api.createTest(body),created->{
                        String id=EdgeContracts.text(created,"id");if(id.isEmpty())throw new IllegalArgumentException("El servidor no devolvió el ID del caso creado.");
                        savedCaseId=id;savedFingerprint=fingerprint;sendCommand(id,command);
                    });
                } else sendCommand(savedCaseId,command);
            });
        } catch(Exception e){busy=false;error=e.getMessage();notifyChanged();}
    }
    private void sendCommand(String testId,JsonObject command) {
        request(api.dispatch(testId,command),response->{
            String id=EdgeContracts.text(response,"executionId");
            if(id.isEmpty()||!testId.equals(EdgeContracts.text(response,"testCaseId"))||!EdgeContracts.text(command,"nodeId").equals(EdgeContracts.text(response,"nodeId")))throw new IllegalArgumentException("Respuesta de despacho incompatible. Consulta el historial antes de reenviar.");
            busy=false;message="Orden enviada. Caso: "+testId+". Ejecución: "+id+". Esperando el resultado de la sonda.";
            inspect(id);history();
        });
    }
    private void simulate(JsonObject body) {
        JsonObject template=null;for(JsonObject s:scenarios)if(EdgeContracts.text(s,"key").equals(scenarioKey)&&EdgeContracts.text(s.getAsJsonObject("execution"),"vector").equals(EdgeContracts.text(body,"vector")))template=s.getAsJsonObject("execution");
        if(template==null)throw new IllegalArgumentException("Selecciona un escenario del vector elegido.");
        if(!template.get("expectation").equals(body.get("expectation")))throw new IllegalArgumentException("El escenario tiene una expectativa fija; vuelve a seleccionarlo.");
        JsonObject base=template.deepCopy();String id=UUID.randomUUID().toString();base.addProperty("executionId","demo-exec-"+id);base.addProperty("commandId","demo-command-"+id);base.addProperty("testId","demo-test-"+id);base.add("auditId",body.get("auditId"));base.add("nodeId",body.get("sourceNodeId"));
        for(JsonElement p:EdgeContracts.array(base,"evidence")){p.getAsJsonObject().add("executionId",base.get("executionId"));p.getAsJsonObject().add("nodeId",base.get("nodeId"));}
        selectedId=EdgeContracts.text(base,"executionId");String[] states={"SENT","RECEIVED","RUNNING",EdgeContracts.text(base,"status")};
        for(int i=0;i<4;i++){final int step=i;main.postDelayed(()->{if(closed)return;JsonObject update=base.deepCopy();update.addProperty("status",states[step]);update.addProperty("sequence",step+1);update.addProperty("occurredAt",Instant.now().toString());
            if(step<3){update.add("verdict",JsonNull.INSTANCE);update.add("observations",new JsonArray());update.add("evidence",new JsonArray());update.remove("dns");update.remove("tls");update.remove("technicalError");}
            accept(update);if(step==3){busy=false;message="Simulación completada; evaluación del escenario de ejemplo.";notifyChanged();}},i*700L);}
    }
    public JsonObject selected() {for(JsonObject e:executions)if(EdgeContracts.text(e,"executionId").equals(selectedId))return e;return null;}
    public void prepareDownload(JsonObject evidence) {
        if(busy)return;
        try {ready();if(!EdgeContracts.bool(manifest,"pcapDownload")||!EdgeContracts.text(evidence,"status").equals("VERIFIED"))throw new IllegalStateException("La evidencia aún no está disponible para descarga.");busy=true;error="";notifyChanged();
            if(demo){io.execute(()->{try(InputStream in=getApplication().getAssets().open("edge-demo/example-empty.pcap")){verifyDownload(readBounded(in,10485760),evidence);}catch(Exception e){fail(e);}});}
            else {Call<ResponseBody> call=api.pcap(EdgeContracts.text(evidence,"evidenceId"));calls.add(call);call.enqueue(new Callback<ResponseBody>(){
                @Override public void onResponse(Call<ResponseBody> call,Response<ResponseBody> response){calls.remove(call);if(closed){if(response.body()!=null)response.body().close();return;}
                    if(!response.isSuccessful()||response.body()==null){fail(new IllegalStateException(ApiErrors.message(response)));return;}
                    ResponseBody body=response.body();io.execute(()->{try(ResponseBody ignored=body){if(body.contentType()==null||!body.contentType().toString().split(";")[0].equals("application/vnd.tcpdump.pcap"))throw new IllegalArgumentException("Tipo de archivo inesperado.");int limit=Math.min(manifest.get("maxEvidenceBytes").getAsInt(),evidence.get("sizeBytes").getAsInt());verifyDownload(readBounded(body.byteStream(),limit),evidence);}catch(Exception e){fail(e);}});
                }
                @Override public void onFailure(Call<ResponseBody> call,Throwable t){calls.remove(call);if(!call.isCanceled())fail(new IllegalStateException("No se pudo descargar la evidencia."));}
            });}
        }catch(Exception e){busy=false;error=e.getMessage();notifyChanged();}
    }
    private void verifyDownload(byte[] bytes,JsonObject evidence)throws Exception {
        EdgeContracts.verifyPcap(bytes,evidence,manifest.get("maxEvidenceBytes").getAsInt());main.post(()->{if(closed)return;downloadBytes=bytes;busy=false;downloadReady.setValue((demo?"EJEMPLO-vacio-":"")+EdgeContracts.text(evidence,"evidenceId")+".pcap");notifyChanged();});
    }
    public void saveDownload(Uri uri) {
        byte[] bytes=downloadBytes;downloadBytes=null;if(uri==null||bytes==null)return;
        io.execute(()->{try(OutputStream out=getApplication().getContentResolver().openOutputStream(uri)){if(out==null)throw new IOException("No se pudo abrir el destino.");out.write(bytes);main.post(()->{message="Archivo guardado después de verificar SHA-256.";notifyChanged();});}catch(Exception e){fail(e);}});
    }
    public void saveJson(Uri uri,String json) {
        io.execute(()->{try(OutputStream out=getApplication().getContentResolver().openOutputStream(uri)){if(out==null)throw new IOException("No se pudo abrir el destino.");out.write(json.getBytes(StandardCharsets.UTF_8));main.post(()->{message="Registro JSON exportado; no se envió al servidor.";notifyChanged();});}catch(Exception e){fail(e);}});
    }
    private void fail(Exception e) {main.post(()->{if(closed)return;busy=false;error=e.getMessage()==null?"No se pudo completar la operación Edge.":e.getMessage();notifyChanged();});}
    public static byte[] readBounded(InputStream in,int limit)throws IOException {
        ByteArrayOutputStream out=new ByteArrayOutputStream();byte[] buffer=new byte[8192];int count;
        while((count=in.read(buffer))!=-1){if(count>limit-out.size())throw new IOException("El archivo excede el tamaño permitido.");out.write(buffer,0,count);}return out.toByteArray();
    }
    @Override protected void onCleared() {
        closed=true;main.removeCallbacksAndMessages(null);for(Call<?> call:new ArrayList<>(calls))call.cancel();calls.clear();io.shutdownNow();downloadBytes=null;WebSocketManager.getInstance(getApplication()).removeEventListener(listener);
    }
}
