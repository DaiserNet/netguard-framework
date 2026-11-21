package com.example.frontend;

import android.app.Application;
import android.net.Uri;
import android.os.SystemClock;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.example.frontend.data.api.*;
import com.example.frontend.data.edge.*;
import com.example.frontend.data.repository.*;
import com.example.frontend.ui.edge.EdgeViewModel;
import com.google.gson.*;
import org.junit.*;
import org.junit.runner.RunWith;
import java.io.File;
import java.util.*;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Opt-in actual Android client against an isolated backend and MQTT probe simulator. */
@RunWith(AndroidJUnit4.class)
public class LiveBackendFlowTest {
    private static class Client extends EdgeViewModel {
        Client(Application app) { super(app); }
        void close() { super.onCleared(); }
    }
    private void main(Runnable action) { InstrumentationRegistry.getInstrumentation().runOnMainSync(action); }
    private void waitFor(java.util.function.BooleanSupplier condition,String label) {
        long deadline=SystemClock.elapsedRealtime()+25000;
        while(SystemClock.elapsedRealtime()<deadline) {
            java.util.concurrent.atomic.AtomicBoolean ready=new java.util.concurrent.atomic.AtomicBoolean();
            main(()->ready.set(condition.getAsBoolean()));if(ready.get())return;SystemClock.sleep(100);
        }
        fail("Timed out: "+label);
    }
    @Test public void sixVectorsAndVerifiedPcapThroughActualAndroidClient() throws Exception {
        android.os.Bundle args=InstrumentationRegistry.getArguments();
        Assume.assumeTrue("Requires an isolated real backend", "true".equals(args.getString("runLiveBackendTests")));
        Application app=(Application)InstrumentationRegistry.getInstrumentation().getTargetContext().getApplicationContext();
        assertTrue("Use QA application to preserve the main app data",app.getPackageName().endsWith(".qa"));
        String base=args.getString("backendUrl","http://10.0.2.2:3000/api/v1/");
        main(()->ApiClient.getInstance(app).setServer(base));
        com.example.frontend.data.model.LoginResponse session=ApiClient.getInstance(app).getApiService().login(new com.example.frontend.data.model.LoginRequest("smoke-bootstrap",args.getString("backendPassword"))).execute().body();
        assertNotNull(session);assertNotNull(session.getAccessToken());
        main(()->{AuthRepository.getInstance(app).saveSession(session.getAccessToken(),session.getUser());com.example.frontend.data.realtime.WebSocketManager.getInstance(app).connect();});
        AtomicReference<Client> holder=new AtomicReference<>();main(()->holder.set(new Client(app)));Client vm=holder.get();
        try {
            waitFor(()->!vm.busy&&vm.manifest!=null,"inventory and topology: "+vm.error);
            for(String vector:EdgeContracts.VECTORS) {
                String previous=vm.selectedId;
                main(()->{
                    vm.error="";vm.draft.addProperty("auditId","android-real-"+System.currentTimeMillis());
                    vm.draft.addProperty("nodeId",args.getString("nodeId"));vm.draft.addProperty("targetId","android-contract-target");
                    vm.draft.addProperty("vector",vector);vm.draft.addProperty("ports","443");vm.draft.addProperty("durationMs",5000);
                    vm.draft.addProperty("query","netguard.lab");vm.draft.addProperty("recordType","A");vm.draft.addProperty("hostname","netguard.lab");
                    vm.draft.addProperty("captureSeconds",1);vm.draft.addProperty("maxPackets",10);vm.draft.addProperty("interface","eth0");vm.draft.addProperty("pcapFilter","tcp");
                    vm.dispatch();
                });
                waitFor(()->!vm.selectedId.equals(previous)&&vm.selected()!=null&&"COMPLETED".equals(EdgeContracts.text(vm.selected(),"status")),vector+" completion");
                main(()->{assertEquals(vm.error,"",vm.error);assertEquals(vector,EdgeContracts.text(vm.selected(),"vector"));assertEquals("PASS",EdgeContracts.text(vm.selected(),"verdict"));assertFalse(EdgeContracts.text(vm.selected(),"testId").isEmpty());});
            }
            main(()->{
                JsonArray files=EdgeContracts.array(vm.selected(),"evidence");assertEquals(1,files.size());vm.prepareDownload(files.get(0).getAsJsonObject());
            });
            waitFor(()->vm.downloadReady.getValue()!=null,"verified PCAP download");
            File saved=new File(app.getCacheDir(),"verified-live.pcap");
            if(saved.exists())assertTrue(saved.delete());
            main(()->vm.saveDownload(Uri.fromFile(saved)));
            waitFor(()->saved.isFile()&&saved.length()==24,"PCAP saved after SHA-256 verification");
            assertEquals(24,saved.length());
        } finally {
            main(()->{vm.close();com.example.frontend.data.realtime.WebSocketManager.getInstance(app).disconnect();AuthRepository.getInstance(app).logout();});
        }
    }
}
