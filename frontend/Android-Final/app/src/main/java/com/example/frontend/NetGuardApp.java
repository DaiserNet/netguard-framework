package com.example.frontend;

import android.app.Application;
import com.example.frontend.data.realtime.WebSocketManager;

public class NetGuardApp extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        // Connect websocket for real-time telemetry if desired
        com.example.frontend.data.repository.AuthRepository auth = com.example.frontend.data.repository.AuthRepository.getInstance(this);
        if (auth.isAuthenticated() && !auth.isDemoSession()) WebSocketManager.getInstance(this).connect();
    }
}
