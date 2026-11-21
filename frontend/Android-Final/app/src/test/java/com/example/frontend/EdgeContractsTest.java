package com.example.frontend;

import com.example.frontend.data.edge.*;
import com.google.gson.*;
import org.junit.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.*;
import static org.junit.Assert.*;

public class EdgeContractsTest {
    private JsonObject demo,manifest,draft;
    private List<JsonObject> nodes;
    private final long now=Instant.parse("2026-11-16T12:00:00Z").toEpochMilli();
    private byte[] resource(String name)throws Exception {
        try(InputStream in=getClass().getClassLoader().getResourceAsStream(name)){assertNotNull(name,in);ByteArrayOutputStream out=new ByteArrayOutputStream();in.transferTo(out);return out.toByteArray();}
    }
    @Before public void setup()throws Exception {
        demo=JsonParser.parseString(new String(resource("demo.json"),StandardCharsets.UTF_8)).getAsJsonObject();manifest=EdgeContracts.manifest(demo.getAsJsonObject("manifest"));nodes=new ArrayList<>();for(JsonElement n:demo.getAsJsonArray("nodes"))nodes.add(EdgeContracts.node(n.getAsJsonObject()));
        draft=JsonParser.parseString("{\"auditId\":\"audit-test\",\"nodeId\":\"edge-demo-01\",\"targetId\":\"lab-web\",\"vector\":\"TCP_CONNECT\",\"ports\":\"80\",\"durationMs\":5000,\"access\":\"ALLOWED\",\"dnsServer\":\"192.168.10.20\",\"query\":\"service.lab.invalid\",\"rcode\":\"NXDOMAIN\",\"answers\":\"\",\"hostname\":\"service.lab.invalid\",\"certificateVerified\":false,\"minTlsVersion\":\"TLSv1.2\"}").getAsJsonObject();
    }
    private JsonObject result(String key){for(JsonElement e:demo.getAsJsonArray("scenarios"))if(EdgeContracts.text(e.getAsJsonObject(),"key").equals(key))return e.getAsJsonObject().getAsJsonObject("execution").deepCopy();throw new AssertionError(key);}
    private void rejected(Runnable work){try{work.run();fail("Payload incompatible aceptado");}catch(IllegalArgumentException|IllegalStateException expected){}}
    @Test public void keepsLegacyNodeAndDoesNotInventCapabilities(){JsonObject n=EdgeContracts.node(JsonParser.parseString("{\"node_id\":\"esp32-01\",\"ip\":\"192.168.1.1\",\"status\":\"ACTIVE\"}").getAsJsonObject());assertEquals("esp32-01",EdgeContracts.text(n,"nodeId"));assertEquals("ESP32",EdgeContracts.text(n,"deviceType"));assertTrue(n.getAsJsonArray("capabilities").isEmpty());}
    @Test public void unknownDeviceDoesNotGainCapabilities(){JsonObject n=nodes.get(0).deepCopy();n.addProperty("deviceType","UNKNOWN");assertTrue(EdgeContracts.node(n).getAsJsonArray("capabilities").isEmpty());}
    @Test public void requiresExactManifestVersion(){JsonObject m=manifest.deepCopy();m.addProperty("contractVersion","2.0.0");rejected(()->EdgeContracts.manifest(m));}
    @Test public void rejectsDisabledOrMalformedManifest(){JsonObject m=manifest.deepCopy();m.addProperty("enabled",false);rejected(()->EdgeContracts.manifest(m));m.addProperty("enabled",true);m.addProperty("maxEvidenceBytes",999999999);rejected(()->EdgeContracts.manifest(m));}
    @Test public void preservesFifteenSecondBoundaryWithoutMutatingServerState(){assertEquals("ACTIVE",EdgeContracts.availability(nodes.get(0),now+15000));assertEquals("SIN SEÑAL RECIENTE",EdgeContracts.availability(nodes.get(0),now+15001));assertEquals("ACTIVE",EdgeContracts.text(nodes.get(0),"status"));}
    @Test public void refusesInactiveStaleAndLegacyUndeclaredCapabilities(){rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now+16000));draft.addProperty("nodeId","edge-offline-02");rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now));draft.addProperty("nodeId","esp32-legacy");rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now));}
    @Test public void buildsCompatibleClientRequest(){JsonObject request=EdgeContracts.createTest(draft,nodes,manifest,now);assertEquals(EdgeContracts.VERSION,EdgeContracts.text(request,"contractVersion"));assertEquals("edge-demo-01",EdgeContracts.text(request,"sourceNodeId"));assertEquals(80,request.getAsJsonObject("parameters").getAsJsonArray("ports").get(0).getAsInt());}
    @Test public void refusesUnauthorizedOrDuplicatePorts(){for(String p:Arrays.asList("22","80,80","80,,443","65536","-1","80,443")){draft.addProperty("ports",p);rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now));}}
    @Test public void enforcesDurationAndAuthorizedSegment(){draft.addProperty("durationMs",30001);rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now));draft.addProperty("durationMs",5000);manifest.add("authorizedSegments",new JsonArray());rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now));}
    @Test public void dnsPreservesExpectedNxdomainAndChecksResolver(){draft.addProperty("vector","DNS_CHECK");draft.addProperty("ports","53");JsonObject request=EdgeContracts.createTest(draft,nodes,manifest,now);assertEquals("NXDOMAIN",EdgeContracts.text(request.getAsJsonObject("expectation"),"rcode"));draft.addProperty("dnsServer","8.8.8.8");rejected(()->EdgeContracts.createTest(draft,nodes,manifest,now));assertEquals("PASS",EdgeContracts.text(EdgeContracts.execution(result("dns")),"verdict"));}
    @Test public void tlsAllowsAnExplicitlyExpectedInvalidCertificate(){draft.addProperty("vector","TLS_CHECK");draft.addProperty("ports","443");JsonObject request=EdgeContracts.createTest(draft,nodes,manifest,now);assertFalse(request.getAsJsonObject("expectation").get("certificateVerified").getAsBoolean());assertEquals("PASS",EdgeContracts.text(EdgeContracts.execution(result("tls")),"verdict"));}
    @Test public void keepsReconPortsAndTimeoutInconclusive(){JsonObject recon=EdgeContracts.execution(result("recon"));assertEquals(3,recon.getAsJsonArray("observations").size());JsonObject timeout=EdgeContracts.execution(result("timeout"));assertEquals("ERROR",EdgeContracts.text(timeout,"verdict"));assertFalse(EdgeContracts.bool(timeout.getAsJsonArray("observations").get(0).getAsJsonObject(),"firewallCorroborated"));}
    @Test public void readsAllSharedScenarios(){for(JsonElement s:demo.getAsJsonArray("scenarios"))assertNotNull(EdgeContracts.execution(s.getAsJsonObject().getAsJsonObject("execution")));}
    @Test public void ignoresDuplicateRegressingAndPostTerminalEvents(){JsonObject complete=result("tcp-pass"),sent=complete.deepCopy();sent.addProperty("status","SENT");sent.addProperty("sequence",1);sent.add("verdict",JsonNull.INSTANCE);List<JsonObject> list=new ArrayList<>();assertTrue(EdgeContracts.merge(list,sent));assertFalse(EdgeContracts.merge(list,sent.deepCopy()));assertTrue(EdgeContracts.merge(list,complete));sent.addProperty("sequence",9);assertFalse(EdgeContracts.merge(list,sent));assertEquals(1,list.size());}
    @Test public void ignoresCrossCorrelatedUpdate(){JsonObject sent=result("tcp-pass");sent.addProperty("status","SENT");sent.addProperty("sequence",1);sent.add("verdict",JsonNull.INSTANCE);List<JsonObject> list=new ArrayList<>();EdgeContracts.merge(list,sent);JsonObject other=sent.deepCopy();other.addProperty("nodeId","other");other.addProperty("sequence",2);assertFalse(EdgeContracts.merge(list,other));}
    @Test public void rejectsEvidenceAssociatedWithAnotherNode(){JsonObject value=result("pcap");value.getAsJsonArray("evidence").get(0).getAsJsonObject().addProperty("nodeId","other");rejected(()->EdgeContracts.execution(value));}
    @Test public void validatesRegistrationAndAuthorizedSegment(){JsonObject n=nodes.get(0).deepCopy();for(String field:Arrays.asList("status","lastActivityAt","ip"))n.remove(field);n.addProperty("contractVersion",EdgeContracts.VERSION);EdgeContracts.registration(n,manifest);n.addProperty("logicalSegment","WAN");rejected(()->EdgeContracts.registration(n,manifest));}
    @Test public void verifiesPcapAndRejectsTamperingAndPendingFiles()throws Exception {byte[] bytes=resource("example-empty.pcap");JsonObject evidence=result("pcap").getAsJsonArray("evidence").get(0).getAsJsonObject();EdgeContracts.verifyPcap(bytes,evidence,10485760);byte[] altered=bytes.clone();altered[10]=1;try{EdgeContracts.verifyPcap(altered,evidence,10485760);fail();}catch(IllegalArgumentException expected){assertTrue(expected.getMessage().contains("SHA"));}evidence.addProperty("status","PENDING");try{EdgeContracts.verifyPcap(bytes,evidence,10485760);fail();}catch(IllegalArgumentException expected){}}
    @Test public void acceptsTerminalPcapEnrichmentButNotVerdictChanges(){JsonObject pending=result("pcap"),verified=pending.deepCopy();pending.getAsJsonArray("evidence").get(0).getAsJsonObject().addProperty("status","PENDING");verified.addProperty("sequence",5);List<JsonObject> rows=new ArrayList<>();rows.add(pending);assertTrue(EdgeContracts.merge(rows,verified));assertEquals("VERIFIED",EdgeContracts.text(rows.get(0).getAsJsonArray("evidence").get(0).getAsJsonObject(),"status"));JsonObject changed=verified.deepCopy();changed.addProperty("sequence",6);changed.addProperty("verdict","FAIL");assertFalse(EdgeContracts.merge(rows,changed));}
    @Test public void rejectsNumericCorrelationIdentifiers(){JsonObject value=result("tcp-pass");value.addProperty("executionId",123);rejected(()->EdgeContracts.execution(value));}

}
