package com.example.frontend.data.realtime;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import androidx.lifecycle.LiveData;
import androidx.lifecycle.MutableLiveData;

import com.example.frontend.data.api.ApiClient;
import com.example.frontend.data.model.EvaluationResult;
import com.example.frontend.data.model.ExecutionStatus;
import com.example.frontend.data.model.ExpectedResult;
import com.example.frontend.data.model.RealtimeAuditRecord;
import com.google.gson.Gson;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.Response;
import okhttp3.WebSocket;
import okhttp3.WebSocketListener;

public class WebSocketManager {
    private static WebSocketManager instance;
    private final Context context;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());
    private final Gson gson = new Gson();

    private final OkHttpClient client = new OkHttpClient.Builder().readTimeout(0, TimeUnit.MILLISECONDS).pingInterval(25, TimeUnit.SECONDS).build();
    private WebSocket webSocket;
    private boolean shouldReconnect = true;
    private final MutableLiveData<Boolean> isConnectedLiveData = new MutableLiveData<>(false);
    private final MutableLiveData<RealtimeAuditRecord> incomingRecordLiveData = new MutableLiveData<>();
    private final MutableLiveData<List<RealtimeAuditRecord>> sessionRecordsLiveData = new MutableLiveData<>(new ArrayList<>());

    public interface OnEventListener {
        void onEventReceived(String eventType, JsonObject data);
    }

    private final List<OnEventListener> listeners = new ArrayList<>();

    private WebSocketManager(Context context) {
        this.context = context.getApplicationContext();
    }

    public static synchronized WebSocketManager getInstance(Context context) {
        if (instance == null) {
            instance = new WebSocketManager(context);
        }
        return instance;
    }

    public LiveData<Boolean> getIsConnectedLiveData() {
        return isConnectedLiveData;
    }

    public LiveData<RealtimeAuditRecord> getIncomingRecordLiveData() {
        return incomingRecordLiveData;
    }

    public LiveData<List<RealtimeAuditRecord>> getSessionRecordsLiveData() {
        return sessionRecordsLiveData;
    }

    public void addEventListener(OnEventListener listener) {
        if (!listeners.contains(listener)) {
            listeners.add(listener);
        }
    }

    public void removeEventListener(OnEventListener listener) {
        listeners.remove(listener);
    }

    private boolean demoSeeded;
    public boolean beginDemoSeed() {
        if (demoSeeded) return false;
        demoSeeded = true;
        return true;
    }
    public void connect() {
        com.example.frontend.data.repository.AuthRepository auth = com.example.frontend.data.repository.AuthRepository.getInstance(context);
        if (!auth.isAuthenticated() || auth.isDemoSession()) return;
        shouldReconnect = true;
        if (webSocket != null) return;

        String wsUrl = ApiClient.getInstance(context).getSavedWsUrl();

        Request request = new Request.Builder()
                .url(wsUrl)
                .header("Authorization", "Bearer " + auth.getToken())
                .build();

        webSocket = client.newWebSocket(request, new WebSocketListener() {
            @Override
            public void onOpen(WebSocket ws, Response response) {
                mainHandler.post(() -> { if (webSocket == ws) isConnectedLiveData.setValue(true); });
            }

            @Override
            public void onMessage(WebSocket ws, String text) {
                mainHandler.post(() -> { if (webSocket == ws) parseMessage(text); });
            }

            @Override public void onClosing(WebSocket ws, int code, String reason) { ws.close(code, reason); }

            @Override
            public void onClosed(WebSocket ws, int code, String reason) {
                mainHandler.post(() -> {
                    if (webSocket != ws) return;
                    isConnectedLiveData.setValue(false);
                    webSocket = null;
                    if (shouldReconnect) scheduleReconnect();
                });
            }

            @Override
            public void onFailure(WebSocket ws, Throwable t, Response response) {
                mainHandler.post(() -> {
                    if (webSocket != ws) return;
                    isConnectedLiveData.setValue(false);
                    webSocket = null;
                    if (shouldReconnect) scheduleReconnect();
                });
            }
        });
    }

    private void scheduleReconnect() {
        mainHandler.postDelayed(() -> {
            if (shouldReconnect && webSocket == null) {
                connect();
            }
        }, 3000);
    }

    private void parseMessage(String text) {
        try {
            JsonObject json = JsonParser.parseString(text).getAsJsonObject();
            String event = json.has("event") ? json.get("event").getAsString() : "";
            JsonObject data = json.has("data") ? json.getAsJsonObject("data") : json;

            for (OnEventListener listener : new ArrayList<>(listeners)) {
                listener.onEventReceived(event, data);
            }

            String id = data.has("executionId") && !data.get("executionId").isJsonNull() ? data.get("executionId").getAsString() : "";
            RealtimeAuditRecord previous = null;
            List<RealtimeAuditRecord> records = sessionRecordsLiveData.getValue();
            if (records != null) for (RealtimeAuditRecord r : records) if (r.getExecutionId().equals(id)) { previous = r; break; }
            String timestamp = json.has("timestamp") ? json.get("timestamp").getAsString() : java.time.Instant.now().toString();
            RealtimeAuditRecord record = com.example.frontend.data.api.BackendContracts.event(event, data, timestamp, previous);
            if (record != null) addSessionRecord(record);
        } catch (Exception ignored) {}
    }

    public void addSessionRecord(RealtimeAuditRecord record) {
        incomingRecordLiveData.setValue(record);
        List<RealtimeAuditRecord> current = sessionRecordsLiveData.getValue();
        if (current == null) current = new ArrayList<>();
        List<RealtimeAuditRecord> updated = new ArrayList<>(current);
        updated.removeIf(existing -> existing.getExecutionId().equals(record.getExecutionId()));
        updated.add(0, record);
        if (updated.size() > 1000) updated = new ArrayList<>(updated.subList(0, 1000)); // most recent on top
        sessionRecordsLiveData.setValue(updated);
    }

    public void clearSessionRecords() {
        sessionRecordsLiveData.setValue(new ArrayList<>());
        incomingRecordLiveData.setValue(null);
        demoSeeded = false;
    }

    public void disconnect() {
        shouldReconnect = false;
        mainHandler.removeCallbacksAndMessages(null);
        if (webSocket != null) {
            webSocket.close(1000, "App closed");
            webSocket = null;
        }
        isConnectedLiveData.setValue(false);
    }
}
