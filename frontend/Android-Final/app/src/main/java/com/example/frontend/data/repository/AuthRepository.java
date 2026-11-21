package com.example.frontend.data.repository;

import android.content.Context;
import android.content.SharedPreferences;

import androidx.lifecycle.LiveData;
import androidx.lifecycle.MutableLiveData;

import com.example.frontend.data.model.AuthUser;
import com.example.frontend.data.model.LoginRequest;
import com.example.frontend.data.model.LoginResponse;
import com.google.gson.Gson;

public class AuthRepository {
    private static final String PREFS_NAME = "netguard_auth_prefs";
    private static final String KEY_TOKEN = "jwt_token";
    private static final String KEY_USER = "current_user";

    private static AuthRepository instance;
    private final SharedPreferences prefs;
    private final Context context;
    private final Gson gson = new Gson();

    private final MutableLiveData<Boolean> isAuthenticatedLiveData = new MutableLiveData<>();
    private final MutableLiveData<AuthUser> currentUserLiveData = new MutableLiveData<>();

    private AuthRepository(Context context) {
        this.context = context.getApplicationContext();
        prefs = context.getApplicationContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        boolean isAuth = getToken() != null && !getToken().isEmpty();
        isAuthenticatedLiveData.setValue(isAuth);
        currentUserLiveData.setValue(getCurrentUser());
    }

    public static synchronized AuthRepository getInstance(Context context) {
        if (instance == null) {
            instance = new AuthRepository(context);
        }
        return instance;
    }

    public LiveData<Boolean> getIsAuthenticatedLiveData() {
        return isAuthenticatedLiveData;
    }

    public LiveData<AuthUser> getCurrentUserLiveData() {
        return currentUserLiveData;
    }

    public boolean isAuthenticated() {
        String token = getToken();
        return token != null && !token.isEmpty();
    }

    public boolean isDemoSession() {
        return "local-demo".equals(getToken());
    }

    public void startDemoSession() {
        saveSession("local-demo", new AuthUser("local-demo", "operador-demo"));
    }

    public String getToken() {
        return prefs.getString(KEY_TOKEN, null);
    }

    public AuthUser getCurrentUser() {
        String userJson = prefs.getString(KEY_USER, null);
        if (userJson != null) {
            try {
                return gson.fromJson(userJson, AuthUser.class);
            } catch (Exception ignored) {}
        }
        return null;
    }

    public void saveSession(String token, AuthUser user) {
        prefs.edit()
                .putString(KEY_TOKEN, token)
                .putString(KEY_USER, gson.toJson(user))
                .apply();
        isAuthenticatedLiveData.postValue(true);
        currentUserLiveData.postValue(user);
    }

    public void logout() {
        prefs.edit().clear().apply();
        new android.os.Handler(android.os.Looper.getMainLooper()).post(() -> {
            com.example.frontend.data.realtime.WebSocketManager socket = com.example.frontend.data.realtime.WebSocketManager.getInstance(context);
            socket.disconnect();
            socket.clearSessionRecords();
        });
        isAuthenticatedLiveData.postValue(false);
        currentUserLiveData.postValue(null);
    }
}
