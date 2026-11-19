package com.example.frontend;

import android.content.Context;
import android.os.SystemClock;
import android.widget.EditText;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.example.frontend.data.api.*;
import com.example.frontend.data.model.*;
import com.example.frontend.data.realtime.WebSocketManager;
import com.example.frontend.data.repository.*;
import com.example.frontend.ui.login.LoginActivity;
import com.example.frontend.ui.main.MainActivity;
import com.google.gson.*;
import org.junit.*;
import org.junit.runner.RunWith;
import retrofit2.*;
import retrofit2.converter.gson.GsonConverterFactory;
import retrofit2.http.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.*;
import static org.junit.Assert.*;

/** Opt-in integration against NestJS + PostgreSQL + EMQX and the provided MQTT probe simulator.
 * Run with -Pandroid.testInstrumentationRunnerArguments.runBackendTests=true.
 * Creates QA records in the isolated development database, never uses an embedded mock backend.
 */
@RunWith(AndroidJUnit4.class)
public class BackendFlowTest {
    interface Provisioning {
        @POST("auth/register") Call<JsonObject> register(@Body JsonObject user);
        @POST("nodes/register") Call<JsonObject> node(@Body JsonObject node);
    }
    interface RepoOperation<T> { void run(NetGuardRepository.RepositoryCallback<T> callback); }
    private Context context() { return InstrumentationRegistry.getInstrumentation().getTargetContext(); }
    private void main(Runnable work) { InstrumentationRegistry.getInstrumentation().runOnMainSync(work); }
    private <T> T await(RepoOperation<T> operation) throws Exception {
        CountDownLatch done=new CountDownLatch(1); AtomicReference<T> result=new AtomicReference<>(); AtomicReference<String> error=new AtomicReference<>();
        main(() -> operation.run(new NetGuardRepository.RepositoryCallback<T>() {
            @Override public void onSuccess(T value) { result.set(value); done.countDown(); }
            @Override public void onError(String message) { error.set(message); done.countDown(); }
        }));
        assertTrue("Timed out waiting for real backend",done.await(20,TimeUnit.SECONDS)); assertNull(error.get(),error.get()); return result.get();
    }
    private void waitUntil(java.util.function.BooleanSupplier condition) {
        long end=SystemClock.elapsedRealtime()+15000;
        while(!condition.getAsBoolean() && SystemClock.elapsedRealtime()<end) SystemClock.sleep(100);
        assertTrue("Condition timed out",condition.getAsBoolean());
    }
    @Before public void requireExplicitRun() {
        Assume.assumeTrue("Requires running backend and MQTT simulator", "true".equals(
                InstrumentationRegistry.getArguments().getString("runBackendTests")));
    }
    @Test public void loginRegisterInfrastructureExecuteAndReadEvidenceFromRealBackend() throws Exception {
        String base=InstrumentationRegistry.getArguments().getString("backendUrl","http://10.0.2.2:3000/api/v1/");
        Provisioning provisioning=new Retrofit.Builder().baseUrl(base).addConverterFactory(GsonConverterFactory.create()).build().create(Provisioning.class);
        String suffix=UUID.randomUUID().toString().substring(0,8);
        String username="android-qa-"+suffix, password=UUID.randomUUID().toString();
        JsonObject user=new JsonObject(); user.addProperty("username",username); user.addProperty("password",password);
        assertTrue(provisioning.register(user).execute().isSuccessful());
        AuthRepository auth=AuthRepository.getInstance(context());
        main(() -> ApiClient.getInstance(context()).setServer(base));
        NetGuardRepository repository=NetGuardRepository.getInstance(context());
        try {
            // Exercise the actual login form, its repository callback, and token persistence.
            try(ActivityScenario<LoginActivity> login=ActivityScenario.launch(LoginActivity.class)) {
                login.onActivity(activity -> {
                    ((EditText)activity.findViewById(R.id.etUsername)).setText(username);
                    ((EditText)activity.findViewById(R.id.etPassword)).setText(password);
                    activity.findViewById(R.id.btnLogin).performClick();
                });
                waitUntil(auth::isAuthenticated);
                assertFalse(auth.isDemoSession()); assertEquals(username,auth.getCurrentUser().getUsername());
            }
            InfrastructureDraft draft=InfrastructureDraft.create("Android QA "+suffix,"Servidor QA "+suffix,"Servidor","REGISTER_INFRA",
                    "{\"host\":\"qa-server\",\"dirIp\":\"192.168.10.20\",\"mask\":\"255.255.255.0\",\"gateway\":\"192.168.10.1\"}");
            JsonObject asset=this.<JsonObject>await(callback -> new InfrastructureRegistration(ApiClient.getInstance(context()).getApiService()).register(draft,callback));
            String assetId=asset.get("id").getAsString(), segmentId=asset.get("segmentId").getAsString();
            LogicalTopology graph=this.<LogicalTopology>await(repository::getTopology);
            assertTrue(graph.getNodes().stream().anyMatch(n -> n.getResourceId().equals(assetId)));
            assertTrue(graph.getEdges().stream().anyMatch(e -> e.getTarget().equals("ASSET:"+assetId)));
            assertTrue(graph.getNodes().stream().noneMatch(n -> n.getId().startsWith("local-host-")));
            assertTrue(new InfrastructureStore(context()).list().isEmpty());
            JsonObject node=new JsonObject(); node.addProperty("nodeId","esp32-test-001"); node.addProperty("firmwareVersion","1.2.0");
            node.addProperty("ipAddress","192.168.10.10"); node.addProperty("logicalSegment",segmentId);
            assertTrue(provisioning.node(node).execute().isSuccessful());
            List<Esp32Node> nodes=this.<List<Esp32Node>>await(repository::getNodes);
            assertTrue(nodes.stream().anyMatch(n -> n.getNodeId().equals("esp32-test-001") && n.getStatus()==NodeStatus.ACTIVE));
            String auditId="android-qa-"+suffix;
            TestCase created=this.<TestCase>await(callback -> repository.createTestCase(new CreateTestCaseRequest(auditId,"esp32-test-001",assetId,"TCP",80,TestVector.CONNECTIVITY,ExpectedResult.ALLOWED),callback));
            List<TestCase> cases=this.<List<TestCase>>await(callback -> repository.getTestCases(auditId,callback)); assertEquals(1,cases.size());
            WebSocketManager socket=WebSocketManager.getInstance(context()); AtomicBoolean connected=new AtomicBoolean(false);
            androidx.lifecycle.Observer<Boolean> connection=connected::set;
            CountDownLatch evaluated=new CountDownLatch(1); AtomicReference<RealtimeAuditRecord> record=new AtomicReference<>();
            androidx.lifecycle.Observer<RealtimeAuditRecord> listener=value -> {
                if(value!=null && created.getId().equals(value.getTestCaseId()) && value.getEvaluation()!=null) { record.set(value); evaluated.countDown(); }
            };
            main(() -> { socket.getIsConnectedLiveData().observeForever(connection); socket.getIncomingRecordLiveData().observeForever(listener); socket.connect(); });
            try {
                waitUntil(connected::get);
                TestExecutionResponse execution=this.<TestExecutionResponse>await(callback -> repository.executeTestCase(created.getId(),"esp32-test-001",callback));
                assertEquals(ExecutionStatus.SENT,execution.getStatus());
                assertTrue("No MQTT evaluation received over WebSocket",evaluated.await(20,TimeUnit.SECONDS));
                assertEquals(execution.getExecutionId(),record.get().getExecutionId()); assertEquals(EvaluationResult.PASS,record.get().getEvaluation());
                AuditHistoryResponse history=this.<AuditHistoryResponse>await(callback -> repository.getAuditHistory(1,100,null,null,null,"PASS",callback));
                assertTrue(history.getItems().stream().anyMatch(item -> item.getAuditId().equals(auditId) && item.getResults().getPass()==1));
                AuditDetail detail=this.<AuditDetail>await(callback -> repository.getAuditDetail(auditId,callback));
                assertEquals("COMPLETED",detail.getTestCases().get(0).getLatestExecution().get("status").getAsString());
                JsonArray evidence=this.<JsonArray>await(callback -> repository.getAuditEvidence(auditId,callback)); assertEquals(1,evidence.size());
                try(ActivityScenario<MainActivity> screen=ActivityScenario.launch(MainActivity.class)) {
                    screen.onActivity(activity -> activity.selectTab(5));
                    InstrumentationRegistry.getInstrumentation().waitForIdleSync();
                }
            } finally { main(() -> { socket.getIsConnectedLiveData().removeObserver(connection); socket.getIncomingRecordLiveData().removeObserver(listener); }); }
            // An actual 401 must invalidate the stored session instead of leaving authenticated screens open.
            main(() -> auth.saveSession("expired-token",auth.getCurrentUser()));
            CountDownLatch denied=new CountDownLatch(1);
            main(() -> repository.getNodes(new NetGuardRepository.RepositoryCallback<List<Esp32Node>>() {
                @Override public void onSuccess(List<Esp32Node> ignored) { fail("Invalid token was accepted"); }
                @Override public void onError(String message) { denied.countDown(); }
            }));
            assertTrue(denied.await(15,TimeUnit.SECONDS)); assertFalse(auth.isAuthenticated());
        } finally { main(() -> { WebSocketManager.getInstance(context()).disconnect(); auth.logout(); }); }
    }
}
