package com.example.frontend;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import com.example.frontend.ui.main.MainActivity;
import com.example.frontend.ui.topology.TopologyFragment;
import com.example.frontend.ui.topology.InfrastructureDialog;
import com.example.frontend.data.repository.AuthRepository;
import com.example.frontend.data.repository.InfrastructureStore;
import com.example.frontend.data.model.InfrastructureDraft;
import android.content.Context;
import android.graphics.Bitmap;
import android.view.View;
import android.widget.EditText;
import java.io.File;
import java.io.FileOutputStream;
import org.junit.Test;
import org.junit.runner.RunWith;
import static org.junit.Assert.*;

/** Tests actual activities, fragment dialogs and click handlers without depending on hidden input APIs. */
@RunWith(AndroidJUnit4.class)
public class FrontendFlowTest {
    private Context context() { return InstrumentationRegistry.getInstrumentation().getTargetContext(); }
    private void idle() { InstrumentationRegistry.getInstrumentation().waitForIdleSync(); }
    private void capture(String name) throws Exception {
        idle();
        // Wait for the surface transaction after navigation/recreation, then retry transient emulator capture failures.
        android.os.SystemClock.sleep(250);
        Bitmap bitmap = InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
        for (int attempt = 0; bitmap == null && attempt < 3; attempt++) {
            android.os.SystemClock.sleep(300);
            bitmap = InstrumentationRegistry.getInstrumentation().getUiAutomation().takeScreenshot();
        }
        assertNotNull("Emulator did not provide a screenshot after surface stabilization", bitmap);
        File directory = new File(context().getExternalFilesDir(null), "verification"); directory.mkdirs();
        try (FileOutputStream output = new FileOutputStream(new File(directory, name + ".png"))) { bitmap.compress(Bitmap.CompressFormat.PNG, 100, output); }
        bitmap.recycle();
        android.view.accessibility.AccessibilityNodeInfo root = InstrumentationRegistry.getInstrumentation().getUiAutomation().getRootInActiveWindow();
        if (root != null) assertTrue("A system dialog obscures the app", !"android".contentEquals(root.getPackageName()));
    }
    private InfrastructureDialog modal(MainActivity activity) {
        for (androidx.fragment.app.Fragment f : activity.getSupportFragmentManager().getFragments()) {
            if (f instanceof TopologyFragment) {
                androidx.fragment.app.Fragment dialog = f.getChildFragmentManager().findFragmentByTag("infrastructure");
                if (dialog instanceof InfrastructureDialog) return (InfrastructureDialog) dialog;
            }
        }
        throw new AssertionError("Infrastructure modal was not opened");
    }
    private void set(InfrastructureDialog dialog, int id, String value) { ((EditText) dialog.getDialog().findViewById(id)).setText(value); }
    @Test public void allScreensAndInfrastructurePersistAcrossRecreation() throws Exception {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> AuthRepository.getInstance(context()).startDemoSession());
        InfrastructureStore store = new InfrastructureStore(context());
        for (InfrastructureDraft d : store.list()) if (d.infrastructure.equals("QA-Lab")) store.delete(d.localId);
        try (ActivityScenario<MainActivity> scenario = ActivityScenario.launch(MainActivity.class)) {
            idle(); capture("01-dashboard");
            scenario.onActivity(a -> a.selectTab(1)); idle();
            scenario.onActivity(a -> a.findViewById(R.id.btnNewInfrastructure).performClick()); idle();
            scenario.onActivity(a -> {
                InfrastructureDialog d = modal(a);
                set(d, R.id.etInfraName, "QA-Lab"); set(d, R.id.etInfraAlias, "Servidor QA");
                set(d, R.id.etInfraConfig, "{invalid}");
                d.getDialog().findViewById(R.id.btnInfraSave).performClick();
                assertEquals(View.VISIBLE, d.getDialog().findViewById(R.id.tvInfraError).getVisibility());
                set(d, R.id.etInfraConfig, "{\"host\":\"qa-server\",\"dirIp\":\"192.168.10.20\",\"mask\":\"255.255.255.0\",\"gateway\":\"192.168.10.1\",\"ports\":[443]}");
                ((android.widget.ScrollView)d.getDialog().findViewById(R.id.etInfraName).getParent().getParent()).scrollTo(0, 0);
            });
            idle(); capture("02-infrastructure-modal");
            scenario.recreate(); idle();
            scenario.onActivity(a -> {
                InfrastructureDialog d = modal(a);
                assertEquals("QA-Lab", ((EditText)d.getDialog().findViewById(R.id.etInfraName)).getText().toString());
                d.getDialog().findViewById(R.id.btnInfraSave).performClick();
            }); idle();
            assertEquals(1, store.list().stream().filter(d -> d.infrastructure.equals("QA-Lab")).count());
            assertTrue(store.list().stream().filter(d -> d.infrastructure.equals("QA-Lab")).findFirst().get().config.has("ports"));
            scenario.onActivity(a -> a.findViewById(R.id.btnNewInfrastructure).performClick()); idle();
            scenario.onActivity(a -> {
                InfrastructureDialog d = modal(a);
                set(d, R.id.etInfraName, "QA-Lab"); set(d, R.id.etInfraAlias, "Servidor QA");
                d.getDialog().findViewById(R.id.btnInfraSave).performClick();
                assertEquals(View.VISIBLE, d.getDialog().findViewById(R.id.tvInfraError).getVisibility());
                set(d, R.id.etInfraAlias, "Host QA");
                ((android.widget.Spinner)d.getDialog().findViewById(R.id.spinnerInfraType)).setSelection(1);
                d.getDialog().findViewById(R.id.btnInfraCopy).performClick();
                android.content.ClipboardManager clipboard = (android.content.ClipboardManager)a.getSystemService(Context.CLIPBOARD_SERVICE);
                assertTrue(clipboard.getPrimaryClip().getItemAt(0).getText().toString().contains("Host QA"));
                d.getDialog().findViewById(R.id.btnInfraSave).performClick();
            }); idle();
            assertEquals(2, store.list().stream().filter(d -> d.infrastructure.equals("QA-Lab")).count());
            com.example.frontend.data.model.LogicalTopology merged = store.merge(new com.example.frontend.data.model.LogicalTopology());
            assertEquals(1, merged.getNodes().stream().filter(n -> n.getKind() == com.example.frontend.data.model.TopologyKind.SEGMENT && n.getLabel().equals("QA-Lab")).count());
            capture("03-topology-saved");
            scenario.recreate(); idle();
            assertEquals(2, new InfrastructureStore(context()).list().stream().filter(d -> d.infrastructure.equals("QA-Lab")).count());
            scenario.onActivity(a -> a.selectTab(2)); idle(); capture("04-nodes");
            scenario.onActivity(a -> {
                androidx.recyclerview.widget.RecyclerView nodes = a.findViewById(R.id.rvNodesInventory);
                assertTrue(nodes.getAdapter().getItemCount() > 0);
                nodes.getChildAt(0).performClick();
            }); idle(); capture("04b-node-detail");
            // Dismiss the detail through Android's back handling.
            InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK);
            idle();
            scenario.onActivity(a -> {
                ((EditText)a.findViewById(R.id.etSearchNodes)).setText("no-matching-node");
                assertEquals(0, ((androidx.recyclerview.widget.RecyclerView)a.findViewById(R.id.rvNodesInventory)).getAdapter().getItemCount());
                ((EditText)a.findViewById(R.id.etSearchNodes)).setText("");
                assertTrue(((androidx.recyclerview.widget.RecyclerView)a.findViewById(R.id.rvNodesInventory)).getAdapter().getItemCount() > 0);
                a.selectTab(3);
            }); idle(); capture("05-test-cases");
            scenario.onActivity(a -> a.selectTab(4)); idle();
            scenario.onActivity(a -> { a.findViewById(R.id.btnFilterPass).performClick(); a.findViewById(R.id.btnFilterAll).performClick(); });
            capture("06-events");
            scenario.onActivity(a -> a.selectTab(5)); idle();
            scenario.onActivity(a -> a.findViewById(R.id.btnApplyFilters).performClick()); idle(); capture("07-history");
            scenario.onActivity(a -> {
                androidx.recyclerview.widget.RecyclerView history = a.findViewById(R.id.rvAuditsHistory);
                assertTrue(history.getAdapter().getItemCount() > 0);
                history.getChildAt(0).performClick();
            }); idle(); capture("08-audit-detail");
            InstrumentationRegistry.getInstrumentation().sendKeyDownUpSync(android.view.KeyEvent.KEYCODE_BACK); idle();
            scenario.onActivity(a -> a.selectTab(1)); idle();
        }
    }
    @Test public void loginValidationAndDemoEntry() throws Exception {
        InstrumentationRegistry.getInstrumentation().runOnMainSync(() -> AuthRepository.getInstance(context()).logout());
        try (ActivityScenario<com.example.frontend.ui.login.LoginActivity> scenario = ActivityScenario.launch(com.example.frontend.ui.login.LoginActivity.class)) {
            idle();
            scenario.onActivity(a -> {
                a.findViewById(R.id.btnLogin).performClick();
                assertEquals(View.VISIBLE, a.findViewById(R.id.layoutError).getVisibility());
                ((EditText)a.findViewById(R.id.etUsername)).setText("operador");
                a.findViewById(R.id.btnLogin).performClick();
                assertTrue(((android.widget.TextView)a.findViewById(R.id.tvErrorMsg)).getText().toString().contains("contraseña"));
                a.findViewById(R.id.btnTogglePassword).performClick();
                ((android.widget.ScrollView)((android.view.ViewGroup)a.findViewById(android.R.id.content)).getChildAt(0)).scrollTo(0, 0);
            });
            capture("00-login");
            scenario.onActivity(a -> a.findViewById(R.id.btnDemo).performClick()); idle();
            assertTrue(AuthRepository.getInstance(context()).isDemoSession());
        }
    }

}
