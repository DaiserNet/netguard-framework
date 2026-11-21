package com.example.frontend.data.api;

import android.content.Context;
import android.content.SharedPreferences;

import com.example.frontend.data.repository.AuthRepository;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;

import java.util.concurrent.TimeUnit;

import okhttp3.Interceptor;
import okhttp3.OkHttpClient;
import okhttp3.Request;
import okhttp3.logging.HttpLoggingInterceptor;
import retrofit2.Retrofit;
import retrofit2.converter.gson.GsonConverterFactory;

public class ApiClient {
    public static final String DEFAULT_BASE_URL = "http://10.0.2.2:3000/api/v1/";
    public static final String DEFAULT_WS_URL = "ws://10.0.2.2:3000/ws";

    private static final String PREF_NAME = "netguard_api_prefs";
    private static final String KEY_BASE_URL = "base_url";
    private static final String KEY_WS_URL = "ws_url";

    private static ApiClient instance;
    private final Context context;
    private NetGuardApiService apiService;
    private com.example.frontend.data.edge.EdgeApiService edgeService;
    private String currentBaseUrl;

    private ApiClient(Context context) {
        this.context = context.getApplicationContext();
        this.currentBaseUrl = getSavedBaseUrl();
        rebuildRetrofit();
    }

    public static synchronized ApiClient getInstance(Context context) {
        if (instance == null) {
            instance = new ApiClient(context);
        }
        return instance;
    }

    private void rebuildRetrofit() {
        HttpLoggingInterceptor logging = new HttpLoggingInterceptor();
        logging.setLevel(HttpLoggingInterceptor.Level.NONE);

        Interceptor authInterceptor = chain -> {
            Request original = chain.request();
            Request.Builder builder = original.newBuilder();
            String token = AuthRepository.getInstance(context).isDemoSession() ? null : AuthRepository.getInstance(context).getToken();
            boolean login = original.url().encodedPath().endsWith("/auth/login");
            if (!login && token != null && !token.isEmpty()) {
                builder.header("Authorization", "Bearer " + token);
            }
            okhttp3.Response response = chain.proceed(builder.build());
            if (!login && response.code() == 401 && token != null && token.equals(AuthRepository.getInstance(context).getToken())) {
                AuthRepository.getInstance(context).logout();
                new android.os.Handler(android.os.Looper.getMainLooper()).post(() ->
                    com.example.frontend.data.realtime.WebSocketManager.getInstance(context).disconnect());
            }
            return response;
        };

        OkHttpClient okHttpClient = new OkHttpClient.Builder()
                .followRedirects(false)
                .connectTimeout(5, TimeUnit.SECONDS)
                .readTimeout(10, TimeUnit.SECONDS)
                .writeTimeout(10, TimeUnit.SECONDS)
                .addInterceptor(authInterceptor)
                .addInterceptor(logging)
                .build();

        Gson gson = new GsonBuilder()
                .setLenient()
                .create();

        Retrofit retrofit = new Retrofit.Builder()
                .baseUrl(currentBaseUrl)
                .client(okHttpClient)
                .addConverterFactory(GsonConverterFactory.create(gson))
                .build();

        apiService = retrofit.create(NetGuardApiService.class);
        edgeService = retrofit.create(com.example.frontend.data.edge.EdgeApiService.class);
    }

    public com.example.frontend.data.edge.EdgeApiService getEdgeService() { return edgeService; }

    public NetGuardApiService getApiService() {
        return apiService;
    }

    public String getSavedBaseUrl() {
        SharedPreferences sp = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE);
        return sp.getString(KEY_BASE_URL, DEFAULT_BASE_URL);
    }

    public void setServer(String address) {
        String baseUrl = ServerAddress.apiUrl(address);
        String wsUrl = ServerAddress.websocketUrl(address);
        com.example.frontend.data.realtime.WebSocketManager.getInstance(context).disconnect();
        com.example.frontend.data.realtime.WebSocketManager.getInstance(context).clearSessionRecords();
        AuthRepository.getInstance(context).logout();
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE).edit()
                .putString(KEY_BASE_URL, baseUrl).putString(KEY_WS_URL, wsUrl).apply();
        currentBaseUrl = baseUrl;
        rebuildRetrofit();
    }

    public String getSavedWsUrl() {
        return ServerAddress.websocketUrl(getSavedBaseUrl());
    }

    /** A health probe sends no saved credentials to the proposed server. */
    public static retrofit2.Call<com.google.gson.JsonObject> probe(String address) {
        return new Retrofit.Builder().baseUrl(ServerAddress.apiUrl(address))
                .client(new OkHttpClient.Builder().followRedirects(false)
                        .connectTimeout(5, TimeUnit.SECONDS).readTimeout(10, TimeUnit.SECONDS).build())
                .addConverterFactory(GsonConverterFactory.create()).build()
                .create(NetGuardApiService.class).health();
    }
}
