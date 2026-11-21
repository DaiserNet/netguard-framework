package com.example.frontend;

import com.example.frontend.data.api.*;
import com.example.frontend.data.model.*;
import com.example.frontend.data.repository.*;
import com.google.gson.*;
import okhttp3.mockwebserver.*;
import org.junit.*;
import retrofit2.Retrofit;
import retrofit2.converter.gson.GsonConverterFactory;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Exercises actual Retrofit/Gson HTTP contracts against responses from the checked-in Nest DTOs. */
public class BackendIntegrationTest {
    private MockWebServer server;
    private NetGuardApiService api;
    private final Gson gson = new Gson();
    @Before public void setUp() throws Exception {
        server = new MockWebServer(); server.start();
        api = new Retrofit.Builder().baseUrl(server.url("/api/v1/"))
                .addConverterFactory(GsonConverterFactory.create()).build().create(NetGuardApiService.class);
    }
    @After public void tearDown() throws Exception { server.shutdown(); }
    private void respond(String body) { server.enqueue(new MockResponse().setHeader("Content-Type", "application/json").setBody(body)); }
    private InfrastructureDraft draft() {
        return InfrastructureDraft.create("Laboratorio", "Servidor", "Servidor", "REGISTER_INFRA",
                "{\"host\":\"srv-01\",\"dirIp\":\"192.168.10.20\",\"mask\":\"255.255.255.0\",\"gateway\":\"192.168.10.1\",\"custom\":true}");
    }
    @Test public void loginReadsSnakeCaseTokenAndDurationString() throws Exception {
        respond("{\"access_token\":\"real-jwt\",\"expiresIn\":\"8h\",\"user\":{\"id\":\"u1\",\"username\":\"admin\"}}");
        LoginResponse result = api.login(new LoginRequest("admin", "password123")).execute().body();
        assertNotNull(result); assertEquals("real-jwt", result.getAccessToken()); assertEquals("8h", result.getExpiresIn());
        RecordedRequest request = server.takeRequest(); assertEquals("/api/v1/auth/login", request.getPath());
        assertEquals("admin", JsonParser.parseString(request.getBody().readUtf8()).getAsJsonObject().get("username").getAsString());
    }
    @Test public void loginAcceptsNumericExpiry() {
        assertEquals("28800", gson.fromJson("{\"access_token\":\"jwt\",\"expiresIn\":28800}", LoginResponse.class).getExpiresIn());
    }
    @Test public void campaignsUseArrayAndNoUnsupportedQueryParameters() throws Exception {
        respond("[{\"auditId\":\"a1\",\"createdAt\":\"2026-11-04T10:00:00Z\",\"sourceNodes\":[\"esp32-1\"],\"totalCases\":2,\"totalExecutions\":3,\"summary\":{\"pass\":1,\"fail\":2,\"error\":0}}]");
        List<AuditHistoryItem> list = api.getAuditHistory().execute().body();
        assertNotNull(list); assertEquals(2, list.get(0).getTestCaseCount()); assertEquals(3, list.get(0).getExecutionCount());
        assertEquals(2, list.get(0).getResults().getFail()); assertEquals("esp32-1", list.get(0).getNodeIds().get(0));
        assertEquals("/api/v1/audits", server.takeRequest().getPath());
    }
    @Test public void historyFiltersBeforePaginationAndKeepsServerTotals() {
        List<AuditHistoryItem> list = new ArrayList<>();
        for (int i=0; i<5; i++) list.add(new AuditHistoryItem("a"+i,"2026-11-04T10:00:00Z", Collections.singletonList("esp32-1"),1,1,new AuditResultsSummary(1,0,0)));
        AuditHistoryResponse result = BackendContracts.history(list,2,2,"2026-11-04T00:00:00Z",null,"esp32-1","PASS");
        assertEquals(5,result.getTotal()); assertEquals("a2",result.getItems().get(0).getAuditId());
        assertTrue(BackendContracts.history(list,1,10,null,null,"missing",null).getItems().isEmpty());
        assertTrue(BackendContracts.history(list,1,10,null,null,null,"FAIL").getItems().isEmpty());
        assertTrue(BackendContracts.history(list,1,10,"2026-11-05T00:00:00Z",null,null,null).getItems().isEmpty());
    }
    @Test public void auditDetailReadsCasesLatestExecutionAndFindings() throws Exception {
        respond("{\"campaign\":{\"auditId\":\"a1\"},\"metrics\":{\"averageRttMs\":12},\"findings\":[{\"verdict\":\"PASS\"}],\"cases\":[{\"id\":\"tc1\",\"sourceNodeId\":\"esp32-1\",\"latestExecution\":{\"executionId\":\"e1\",\"status\":\"COMPLETED\"}}]}");
        AuditDetail detail = api.getAuditById("a1").execute().body(); assertNotNull(detail);
        assertEquals("e1",detail.getTestCases().get(0).getLatestExecution().get("executionId").getAsString());
        assertTrue(detail.getServerSummary().contains("averageRttMs"));assertEquals("a1",detail.getAuditId());
        assertEquals("/api/v1/audits/a1",server.takeRequest().getPath());
    }
    @Test public void evidenceUsesExecutionHistoryEndpoint() throws Exception {
        respond("[{\"telemetryId\":\"t1\",\"telemetry\":{\"observedResult\":\"BLOCKED\"}}]");
        assertEquals(1,api.getAuditEvidence("a1").execute().body().size());
        assertEquals("/api/v1/audits/history?limit=200&auditId=a1",server.takeRequest().getPath());
    }
    @Test public void completedEventUsesVerdictAndEnvelopeTimestamp() {
        JsonObject data=JsonParser.parseString("{\"executionId\":\"e1\",\"auditId\":\"a1\",\"testCaseId\":\"tc1\",\"nodeId\":\"esp32-1\",\"targetId\":\"srv1\",\"verdict\":\"FAIL\",\"observedResult\":\"ALLOWED\"}").getAsJsonObject();
        RealtimeAuditRecord record=BackendContracts.event("execution:completed",data,"2026-11-04T10:00:00Z",null);
        assertEquals(EvaluationResult.FAIL,record.getEvaluation()); assertEquals(ExecutionStatus.COMPLETED,record.getExecutionStatus());
        assertEquals("a1",record.getAuditId()); assertEquals("2026-11-04T10:00:00Z",record.getTimestamp());
        data.addProperty("verdict","ERROR"); assertEquals(ExecutionStatus.ERROR,BackendContracts.event("execution:completed",data,"now",null).getExecutionStatus());
        assertNull(BackendContracts.event("node:status",data,"now",null));
    }
    @Test public void dispatchedEventReadsCommandAndKeepsContextForCompletion() {
        JsonObject dispatched=JsonParser.parseString("{\"executionId\":\"e1\",\"testCaseId\":\"tc1\",\"nodeId\":\"n1\",\"command\":{\"auditId\":\"a1\",\"targetId\":\"srv1\"}}").getAsJsonObject();
        RealtimeAuditRecord previous=BackendContracts.event("execution:dispatched",dispatched,"now",null);
        assertEquals("a1",previous.getAuditId()); assertEquals("srv1",previous.getTargetId()); assertNull(previous.getEvaluation());
        JsonObject complete=JsonParser.parseString("{\"executionId\":\"e1\",\"nodeId\":\"n1\",\"verdict\":\"PASS\"}").getAsJsonObject();
        assertEquals("a1",BackendContracts.event("execution:completed",complete,"now",previous).getAuditId());
    }
    @Test public void serverDerivesBothTransportsIncludingReverseProxyPrefix() {
        assertEquals("http://10.0.2.2:3000/api/v1/",ServerAddress.apiUrl("http://10.0.2.2:3000"));
        assertEquals("wss://example.com/netguard/ws",ServerAddress.websocketUrl("https://example.com/netguard/api/v1/"));
        assertEquals("ws://192.168.1.10:3000/ws",ServerAddress.websocketUrl("http://192.168.1.10:3000/api/v1"));
    }
    @Test public void serverRejectsCredentialsAndQueries() {
        for(String invalid:new String[]{"file:///tmp/backend","http://admin:secret@localhost:3000","https://host/?token=secret","https://host/#secret","not a url"}) {
            try { ServerAddress.apiUrl(invalid); fail(invalid); } catch (IllegalArgumentException expected) {}
        }
    }
    @Test public void infrastructureUsesSupportedDtoFieldsAndCanonicalCidr() {
        InfrastructureDraft draft=draft(); JsonObject segment=InfrastructurePayloads.segment(draft);
        assertEquals("192.168.10.0/24",segment.get("cidr").getAsString());
        JsonObject asset=InfrastructurePayloads.asset(draft,"segment-1"); assertEquals(5,asset.size()); assertEquals("SERVER",asset.get("type").getAsString());
        assertFalse(asset.has("config")); assertEquals("192.168.10.20",asset.get("ip").getAsString());
        assertEquals(InfrastructurePayloads.stableId("x","Laboratorio"),InfrastructurePayloads.stableId("x"," laboratorio "));
    }
    private String register() throws Exception {
        CountDownLatch done=new CountDownLatch(1); AtomicReference<String> outcome=new AtomicReference<>();
        new InfrastructureRegistration(api).register(draft(),new NetGuardRepository.RepositoryCallback<JsonObject>() {
            @Override public void onSuccess(JsonObject asset) { outcome.set(asset.get("id").getAsString()); done.countDown(); }
            @Override public void onError(String message) { outcome.set("ERROR:"+message); done.countDown(); }
        });
        assertTrue("Async registration timed out",done.await(8,TimeUnit.SECONDS)); return outcome.get();
    }
    @Test public void registersSegmentAssetAndMembershipThroughRealHttpClient() throws Exception {
        respond("[]"); respond("{\"id\":\"seg1\"}"); respond("{\"id\":\"asset1\"}"); respond("{\"id\":\"edge1\"}");
        assertEquals("asset1",register());
        assertEquals("/api/v1/topology/segments",server.takeRequest().getPath());
        RecordedRequest segment=server.takeRequest(); assertEquals("POST",segment.getMethod());
        assertEquals("192.168.10.0/24",gson.fromJson(segment.getBody().readUtf8(),JsonObject.class).get("cidr").getAsString());
        RecordedRequest asset=server.takeRequest(); assertEquals("/api/v1/topology/assets",asset.getPath());
        assertEquals("seg1",gson.fromJson(asset.getBody().readUtf8(),JsonObject.class).get("segmentId").getAsString());
        RecordedRequest edge=server.takeRequest(); assertEquals("/api/v1/topology/edges",edge.getPath());
        assertEquals("PERTENECE_A",gson.fromJson(edge.getBody().readUtf8(),JsonObject.class).get("relation").getAsString());
    }
    @Test public void reusesExistingSegmentWithoutCreatingDuplicate() throws Exception {
        respond("[{\"id\":\"existing\",\"name\":\"Laboratorio\"}]"); respond("{\"id\":\"asset1\"}"); respond("{\"id\":\"edge1\"}");
        assertEquals("asset1",register()); server.takeRequest();
        RecordedRequest asset=server.takeRequest(); assertEquals("/api/v1/topology/assets",asset.getPath());
        assertEquals("existing",gson.fromJson(asset.getBody().readUtf8(),JsonObject.class).get("segmentId").getAsString());
    }
    @Test public void reportsValidationFailuresInsteadOfLocalSuccess() throws Exception {
        respond("[{\"id\":\"seg1\",\"name\":\"Laboratorio\"}]");
        server.enqueue(new MockResponse().setResponseCode(422).setBody("{\"message\":\"IP fuera del segmento\"}"));
        assertTrue(register().contains("IP fuera del segmento")); assertEquals(2,server.getRequestCount());
    }
    @Test public void recoversFromConcurrentSegmentCreation() throws Exception {
        respond("[]"); server.enqueue(new MockResponse().setResponseCode(409).setBody("{}"));
        respond("[{\"id\":\"concurrent\",\"name\":\"Laboratorio\"}]"); respond("{\"id\":\"asset1\"}"); respond("{\"id\":\"edge1\"}");
        assertEquals("asset1",register()); assertEquals(5,server.getRequestCount());
    }
    @Test public void showsNestValidationMessages() throws Exception {
        server.enqueue(new MockResponse().setResponseCode(400).setBody("{\"message\":[\"port out of range\",\"target required\"]}"));
        String message=ApiErrors.message(api.getNodes().execute());
        assertTrue(message.contains("port out of range")); assertTrue(message.contains("target required"));
    }
}
