package com.example.frontend;

import android.content.Context;
import android.graphics.Bitmap;
import android.os.SystemClock;
import android.widget.*;
import androidx.lifecycle.ViewModelProvider;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.example.frontend.data.edge.EdgeContracts;
import com.example.frontend.data.repository.AuthRepository;
import com.example.frontend.ui.edge.*;
import com.example.frontend.ui.main.MainActivity;
import com.google.gson.JsonObject;
import java.io.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Predicate;
import org.junit.*;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Pure client demonstration workflow: no running backend, database or MQTT broker. */
@RunWith(AndroidJUnit4.class)
public class EdgeFrontendFlowTest {
    private Context context(){return InstrumentationRegistry.getInstrumentation().getTargetContext();}
    private EdgeViewModel model(MainActivity activity){for(androidx.fragment.app.Fragment f:activity.getSupportFragmentManager().getFragments())if(f instanceof EdgeFragment)return new ViewModelProvider(f).get(EdgeViewModel.class);return null;}
    private void waitFor(ActivityScenario<MainActivity> scenario,Predicate<EdgeViewModel> predicate){long end=SystemClock.elapsedRealtime()+15000;AtomicBoolean met=new AtomicBoolean(false);while(SystemClock.elapsedRealtime()<end){scenario.onActivity(a->{EdgeViewModel vm=model(a);met.set(vm!=null&&predicate.test(vm));});if(met.get())return;SystemClock.sleep(100);}scenario.onActivity(a->{EdgeViewModel vm=model(a);assertTrue("Timed out waiting for Edge UI: "+(vm==null?"no fragment":("error="+vm.error+" draft="+vm.draft+" nodes="+vm.nodes.size()+" manifest="+(vm.manifest!=null))),met.get());});}
    private void idle(){InstrumentationRegistry.getInstrumentation().waitForIdleSync();}
    @After public void logout(){InstrumentationRegistry.getInstrumentation().runOnMainSync(()->AuthRepository.getInstance(context()).logout());}
    @Test public void edgeFormsScenariosAndRecreationWorkWithoutBackend()throws Exception {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(()->AuthRepository.getInstance(context()).startDemoSession());
        try(ActivityScenario<MainActivity> screen=ActivityScenario.launch(MainActivity.class)){
            screen.onActivity(a->a.selectTab(6));waitFor(screen,vm->vm.manifest!=null&&vm.nodes.size()==3&&!vm.busy);
            screen.onActivity(a->((Spinner)a.findViewById(R.id.spEdgeNode)).setSelection(1));
            waitFor(screen,vm->EdgeContracts.text(vm.draft,"nodeId").equals("edge-demo-01"));
            screen.onActivity(a->((Spinner)a.findViewById(R.id.spEdgeTarget)).setSelection(1));idle();
            waitFor(screen,vm->EdgeContracts.text(vm.draft,"nodeId").equals("edge-demo-01")&&EdgeContracts.text(vm.draft,"targetId").equals("lab-web")&&EdgeContracts.text(vm.draft,"vector").equals("TCP_CONNECT"));
            screen.onActivity(a->a.findViewById(R.id.btnEdgeDispatch).performClick());waitFor(screen,vm->!vm.busy&&vm.selected()!=null);
            screen.onActivity(a->assertEquals("PASS",EdgeContracts.text(model(a).selected(),"verdict")));
            int[] vectors={2,3,4,5};String[] expected={"ERROR","PASS","PASS","PASS"};
            for(int i=0;i<vectors.length;i++){
                final int index=vectors[i];final String value=EdgeContracts.VECTORS.get(index),verdict=expected[i];
                screen.onActivity(a->((Spinner)a.findViewById(R.id.spEdgeVector)).setSelection(index));waitFor(screen,vm->EdgeContracts.text(vm.draft,"vector").equals(value));idle();
                screen.onActivity(a->a.findViewById(R.id.btnEdgeDispatch).performClick());waitFor(screen,vm->!vm.busy&&vm.selected()!=null&&EdgeContracts.text(vm.selected(),"vector").equals(value));
                screen.onActivity(a->{EdgeViewModel vm=model(a);assertEquals(vm.error,verdict,EdgeContracts.text(vm.selected(),"verdict"));if(value.equals("LIMITED_RECON"))assertEquals(3,vm.selected().getAsJsonArray("observations").size());});
            }
            screen.recreate();waitFor(screen,vm->vm.selected()!=null&&EdgeContracts.text(vm.selected(),"vector").equals("PCAP"));
            screen.onActivity(a->{JsonObject p=model(a).selected().getAsJsonArray("evidence").get(0).getAsJsonObject();assertEquals(24,p.get("sizeBytes").getAsInt());assertEquals("VERIFIED",EdgeContracts.text(p,"status"));});
            idle();SystemClock.sleep(300);Bitmap bitmap=InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();assertNotNull(bitmap);
            File output=new File(context().getExternalFilesDir(null),"verification/10-ng-edge.png");output.getParentFile().mkdirs();try(FileOutputStream stream=new FileOutputStream(output)){bitmap.compress(Bitmap.CompressFormat.PNG,100,stream);}bitmap.recycle();
            screen.onActivity(a->{android.view.View detail=a.findViewById(R.id.layoutEdgeDetails);((android.widget.ScrollView)detail.getParent().getParent()).scrollTo(0,detail.getTop());});
            idle();SystemClock.sleep(300);Bitmap resultShot=InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();assertNotNull(resultShot);
            File resultOutput=new File(context().getExternalFilesDir(null),"verification/11-ng-edge-resultados.png");try(FileOutputStream stream=new FileOutputStream(resultOutput)){resultShot.compress(Bitmap.CompressFormat.PNG,100,stream);}resultShot.recycle();
            // A disconnected probe must not enter the simulated execution pipeline.
            screen.onActivity(a->((Spinner)a.findViewById(R.id.spEdgeNode)).setSelection(2));idle();screen.onActivity(a->a.findViewById(R.id.btnEdgeDispatch).performClick());
            screen.onActivity(a->{EdgeViewModel vm=model(a);assertFalse(vm.busy);assertTrue(vm.error.contains("activa"));assertEquals(5,vm.executions.size());});
        }
    }
}
