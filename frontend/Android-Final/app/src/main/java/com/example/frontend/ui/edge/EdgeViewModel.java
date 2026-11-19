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
    private byte[] downloadBytes;
    private final WebSocketManager.OnEventListener listener = (event,data) -> {
        if (event.equals("edge.execution.updated") && !demo && manifest != null) accept(data);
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
        registration.addProperty("contractVersion",EdgeContracts.VERSION);registration.addProperty("nodeId","");registration.addProperty("firmwareVersion","1.0.0");registration.addProperty("ipAddress","");registration.addProperty("logicalSegment","");registration.addProperty("deviceType","ORANGE_PI");registration.addProperty("agentVersion","");registration.add("capabilities",new JsonArray());
    }
    private void notifyChanged() {if(!closed)changed.setValue(changed.getValue()==null?1:changed.getValue()+1);}
    private <T> void request(Call<T> call,java.util.function.Consumer<T> success) {
        calls.add(call);
        call.enqueue(new Callback<T>() {
            @Override public void onResponse(Call<T> call,Response<T> response) {
                calls.remove(call);if(closed)return;
                try {if(!response.isSuccessful()||response.body()==null)throw new IllegalArgumentException(ApiErrors.message(response));success.accept(response.body());}
                catch(Exception e){busy=false;error=e.getMessage()==null?"Respuesta Edge incompatible.":e.getMessage();}
                notifyChanged();
            }
            @Override public void onFailure(Call<T> call,Throwable t) {
                calls.remove(call);if(closed||call.isCanceled())return;busy=false;historyLoading=false;error="No se pudo contactar al backend Edge. Revisa la conexión y el contrato.";notifyChanged();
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
        } else request(api.nodes(),values -> {nodes.clear();for(JsonObject n:values)nodes.add(EdgeContracts.node(n));busy=false;});
    }
    public void connect() {
        if(demo||busy)return;manifest=null;busy=true;error="";notifyChanged();
        request(api.integration(),value -> {manifest=EdgeContracts.manifest(value);busy=false;message="Contrato compatible. El servidor debe validar permisos y políticas.";history();});
    }
    private void ready() {if(manifest==null)throw new IllegalStateException("Comprueba primero la compatibilidad del backend Edge.");EdgeContracts.manifest(manifest);}
    public void history() {
        if(demo||manifest==null||historyLoading)return;historyLoading=true;
        Call<List<JsonObject>> call=api.history();calls.add(call);
        call.enqueue(new Callback<List<JsonObject>>() {
            @Override public void onResponse(Call<List<JsonObject>> call,Response<List<JsonObject>> response) {
                calls.remove(call);historyLoading=false;if(closed)return;
                try {if(!response.isSuccessful()||response.body()==null)throw new IllegalArgumentException(ApiErrors.message(response));
                    List<JsonObject> valid=new ArrayList<>();for(JsonObject row:response.body())valid.add(EdgeContracts.execution(row));
                    for(JsonObject row:valid)EdgeContracts.merge(executions,row);if(selectedId.isEmpty()&&!executions.isEmpty())selectedId=EdgeContracts.text(executions.get(0),"executionId");
                }catch(Exception e){error=e.getMessage();}notifyChanged();
            }
            @Override public void onFailure(Call<List<JsonObject>> call,Throwable t) {calls.remove(call);historyLoading=false;if(!closed&&!call.isCanceled()){error="No se pudo actualizar el historial Edge.";notifyChanged();}}
        });
    }
    public void accept(JsonObject data) {
        try {EdgeContracts.merge(executions,EdgeContracts.execution(data.deepCopy()));if(selectedId.isEmpty())selectedId=EdgeContracts.text(data,"executionId");}
        catch(Exception ignored){error="Se ignoró un evento Edge incompatible. Actualiza el historial.";}notifyChanged();
    }
    public void register() {
        if(busy)return;error="";
        try {ready();EdgeContracts.registration(registration,manifest);busy=true;notifyChanged();
            if(demo){JsonObject n=registration.deepCopy();n.addProperty("status","ACTIVE");n.addProperty("lastActivityAt",Instant.now().toString());upsert(EdgeContracts.node(n));busy=false;message="Inventario de demostración actualizado por nodeId.";notifyChanged();}
            else request(api.register(registration.deepCopy()),value->{upsert(EdgeContracts.node(value));busy=false;message="Registro confirmado por el servidor.";});
        }catch(Exception e){busy=false;error=e.getMessage();notifyChanged();}
    }
    private void upsert(JsonObject node) {nodes.removeIf(n->EdgeContracts.text(n,"nodeId").equals(EdgeContracts.text(node,"nodeId")));nodes.add(0,node);}
    public String exportRegistration() {EdgeContracts.registration(registration,null);return new GsonBuilder().setPrettyPrinting().create().toJson(registration);}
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
        try {ready();JsonObject body=EdgeContracts.createTest(draft,nodes,manifest,System.currentTimeMillis());busy=true;notifyChanged();
            if(demo){simulate(body);return;}
            request(api.createTest(body),created -> {
                String testId=EdgeContracts.text(created,"testId");if(!EdgeContracts.text(created,"contractVersion").equals(EdgeContracts.VERSION)||!EdgeContracts.ID.matcher(testId).matches())throw new IllegalArgumentException("Caso creado, pero su respuesta es incompatible. Consulta los casos antes de reintentar.");
                JsonObject dispatch=new JsonObject();dispatch.addProperty("nodeId",EdgeContracts.text(body,"sourceNodeId"));dispatch.add("timeoutMs",body.getAsJsonObject("parameters").get("durationMs"));
                Call<JsonObject> call=api.dispatch(testId,dispatch);calls.add(call);
                call.enqueue(new Callback<JsonObject>() {
                    @Override public void onResponse(Call<JsonObject> call,Response<JsonObject> response){calls.remove(call);if(closed)return;busy=false;
                        try {if(!response.isSuccessful()||response.body()==null)throw new IllegalArgumentException(ApiErrors.message(response));JsonObject e=EdgeContracts.execution(response.body());
                            if(!EdgeContracts.text(e,"nodeId").equals(EdgeContracts.text(body,"sourceNodeId"))||!EdgeContracts.text(e,"auditId").equals(EdgeContracts.text(body,"auditId"))||!EdgeContracts.text(e,"vector").equals(EdgeContracts.text(body,"vector")))throw new IllegalArgumentException("Correlación de despacho incompatible.");
                            accept(e);selectedId=EdgeContracts.text(e,"executionId");message="Orden confirmada por el servidor; esperando actualizaciones.";
                        }catch(Exception err){error="El caso "+testId+" fue creado. No se confirmó el despacho: "+err.getMessage();}notifyChanged();}
                    @Override public void onFailure(Call<JsonObject> call,Throwable t){calls.remove(call);if(closed||call.isCanceled())return;busy=false;error="El caso "+testId+" fue creado; consulta el historial antes de reintentar el despacho.";notifyChanged();}
                });
            });
        }catch(Exception e){busy=false;error=e.getMessage();notifyChanged();}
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
