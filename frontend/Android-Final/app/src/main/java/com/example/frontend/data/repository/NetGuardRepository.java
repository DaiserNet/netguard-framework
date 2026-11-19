package com.example.frontend.data.repository;

import android.content.Context;
import android.os.Handler;
import android.os.Looper;

import com.example.frontend.data.api.ApiClient;
import com.example.frontend.data.api.NetGuardApiService;
import com.example.frontend.data.model.AuditDetail;
import com.example.frontend.data.model.AuditHistoryItem;
import com.example.frontend.data.model.AuditHistoryResponse;
import com.example.frontend.data.model.AuthUser;
import com.example.frontend.data.model.CreateTestCaseRequest;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.ExecutionStatus;
import com.example.frontend.data.model.LogicalTopology;
import com.example.frontend.data.model.LoginRequest;
import com.example.frontend.data.model.LoginResponse;
import com.example.frontend.data.model.TestCase;
import com.example.frontend.data.model.TestExecutionResponse;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;

import retrofit2.Call;
import retrofit2.Callback;
import retrofit2.Response;

public class NetGuardRepository {
    private static NetGuardRepository instance;
    private final Context context;
    private final ApiClient apiClient;
    private final AuthRepository authRepository;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public interface RepositoryCallback<T> {
        void onSuccess(T result);
        void onError(String errorMessage);
    }

    private NetGuardRepository(Context context) {
        this.context = context.getApplicationContext();
        this.apiClient = ApiClient.getInstance(this.context);
        this.authRepository = AuthRepository.getInstance(this.context);
    }

    public static synchronized NetGuardRepository getInstance(Context context) {
        if (instance == null) {
            instance = new NetGuardRepository(context);
        }
        return instance;
    }

    private List<TestCase> savedTestCases() {
        List<TestCase> saved = new com.google.gson.Gson().fromJson(context.getSharedPreferences("netguard_demo", Context.MODE_PRIVATE).getString("testCases", "[]"), new com.google.gson.reflect.TypeToken<List<TestCase>>() {}.getType());
        return saved == null ? new java.util.ArrayList<>() : saved;
    }
    private List<TestCase> localTestCases() {
        List<TestCase> all = new java.util.ArrayList<>(savedTestCases());
        all.addAll(MockDataProvider.getMockTestCases());
        return all;
    }

    public void login(String username, String password, RepositoryCallback<AuthUser> callback) {
        apiClient.getApiService().login(new LoginRequest(username, password)).enqueue(new Callback<LoginResponse>() {
            @Override public void onResponse(Call<LoginResponse> call, Response<LoginResponse> response) {
                if (response.isSuccessful() && response.body() != null && response.body().getAccessToken() != null && response.body().getUser() != null) {
                    authRepository.saveSession(response.body().getAccessToken(), response.body().getUser());
                    callback.onSuccess(response.body().getUser());
                } else callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
            }
            @Override public void onFailure(Call<LoginResponse> call, Throwable t) {
                callback.onError("No se pudo contactar al servidor. Puedes explorar la demostración local.");
            }
        });
    }

    public void getNodes(RepositoryCallback<List<Esp32Node>> callback) {
        if (authRepository.isDemoSession()) { callback.onSuccess(MockDataProvider.getMockNodes()); return; }
        apiClient.getApiService().getNodes().enqueue(new Callback<List<Esp32Node>>() {
            @Override
            public void onResponse(Call<List<Esp32Node>> call, Response<List<Esp32Node>> response) {
                if (response.isSuccessful() && response.body() != null) {
                    callback.onSuccess(response.body());
                } else {
                    callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
                }
            }

            @Override
            public void onFailure(Call<List<Esp32Node>> call, Throwable t) {
                callback.onError("No se pudo contactar al servidor. Revisa la dirección y la conexión de red.");
            }
        });
    }

    public void getTopology(RepositoryCallback<LogicalTopology> callback) {
        if (authRepository.isDemoSession()) { callback.onSuccess(new InfrastructureStore(context).merge(MockDataProvider.getMockTopology())); return; }
        apiClient.getApiService().getTopology().enqueue(new Callback<LogicalTopology>() {
            @Override
            public void onResponse(Call<LogicalTopology> call, Response<LogicalTopology> response) {
                if (response.isSuccessful() && response.body() != null) {
                    callback.onSuccess(response.body());
                } else {
                    callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
                }
            }

            @Override
            public void onFailure(Call<LogicalTopology> call, Throwable t) {
                callback.onError("No se pudo conectar con el servidor de topología.");
            }
        });
    }

    public void getTestCases(String auditId, RepositoryCallback<List<TestCase>> callback) {
        if (authRepository.isDemoSession()) { callback.onSuccess(localTestCases()); return; }
        apiClient.getApiService().getTestCases(auditId).enqueue(new Callback<List<TestCase>>() {
            @Override
            public void onResponse(Call<List<TestCase>> call, Response<List<TestCase>> response) {
                if (response.isSuccessful() && response.body() != null) {
                    callback.onSuccess(response.body());
                } else {
                    callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
                }
            }

            @Override
            public void onFailure(Call<List<TestCase>> call, Throwable t) {
                callback.onError("No se pudo contactar al servidor. Revisa la dirección y la conexión de red.");
            }
        });
    }

    public void createTestCase(CreateTestCaseRequest request, RepositoryCallback<TestCase> callback) {
        if (authRepository.isDemoSession()) { createLocalTestCase(request, callback); return; }
        apiClient.getApiService().createTestCase(request).enqueue(new Callback<TestCase>() {
            @Override
            public void onResponse(Call<TestCase> call, Response<TestCase> response) {
                if (response.isSuccessful() && response.body() != null) {
                    callback.onSuccess(response.body());
                } else {
                    callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
                }
            }

            @Override
            public void onFailure(Call<TestCase> call, Throwable t) {
                callback.onError("No se pudo conectar con el servidor.");
            }
        });
    }

    private void createLocalTestCase(CreateTestCaseRequest request, RepositoryCallback<TestCase> callback) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        TestCase created = new TestCase(
                "tc-" + (100 + (int)(Math.random() * 900)),
                request.getAuditId(),
                request.getSourceNodeId(),
                request.getTargetId(),
                request.getProtocol(),
                request.getPort(),
                request.getVector(),
                request.getExpectedResult(),
                sdf.format(new Date())
        );
        List<TestCase> saved = savedTestCases();
        saved.add(created);
        context.getSharedPreferences("netguard_demo", Context.MODE_PRIVATE).edit().putString("testCases", new com.google.gson.Gson().toJson(saved)).apply();
        callback.onSuccess(created);
    }

    public void executeTestCase(String testCaseId, String nodeId, RepositoryCallback<TestExecutionResponse> callback) {
        if (authRepository.isDemoSession()) { mockExecution(testCaseId, nodeId, callback); return; }
        Map<String, String> body = new HashMap<>();
        if (nodeId != null && !nodeId.isEmpty()) {
            body.put("nodeId", nodeId);
        }

        apiClient.getApiService().executeTestCase(testCaseId, body).enqueue(new Callback<TestExecutionResponse>() {
            @Override
            public void onResponse(Call<TestExecutionResponse> call, Response<TestExecutionResponse> response) {
                if (response.isSuccessful() && response.body() != null) {
                    callback.onSuccess(response.body());
                } else {
                    callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
                }
            }

            @Override
            public void onFailure(Call<TestExecutionResponse> call, Throwable t) {
                callback.onError("No se pudo conectar con el servidor.");
            }
        });
    }

    private void mockExecution(String testCaseId, String nodeId, RepositoryCallback<TestExecutionResponse> callback) {
        SimpleDateFormat sdf = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        sdf.setTimeZone(java.util.TimeZone.getTimeZone("UTC"));
        String now = sdf.format(new Date());
        TestExecutionResponse exec = new TestExecutionResponse(
                "exec-" + (1000 + (int)(Math.random() * 9000)),
                testCaseId,
                nodeId != null ? nodeId : "esp32-01",
                ExecutionStatus.PENDING,
                now,
                now
        );
        callback.onSuccess(exec);
    }

    public void getAuditDetail(String auditId, RepositoryCallback<AuditDetail> callback) {
        if (authRepository.isDemoSession()) {
            java.util.List<com.example.frontend.data.model.AuditTestCaseDetail> details = new java.util.ArrayList<>();
            com.google.gson.Gson gson = new com.google.gson.Gson();
            for (TestCase tc : localTestCases()) {
                if (!auditId.equals(tc.getAuditId())) continue;
                com.google.gson.JsonObject data = gson.toJsonTree(tc).getAsJsonObject();
                data.add("executions", new com.google.gson.JsonArray());
                details.add(gson.fromJson(data, com.example.frontend.data.model.AuditTestCaseDetail.class));
            }
            callback.onSuccess(new AuditDetail(auditId, details)); return;
        }
        apiClient.getApiService().getAuditById(auditId).enqueue(new Callback<AuditDetail>() {
            @Override public void onResponse(Call<AuditDetail> call, Response<AuditDetail> response) {
                if (response.isSuccessful() && response.body() != null) callback.onSuccess(response.body());
                else callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
            }
            @Override public void onFailure(Call<AuditDetail> call, Throwable t) { callback.onError("No se pudo conectar al servidor."); }
        });
    }

    public void getAuditHistory(int page, int pageSize, String from, String to, String nodeId, String evaluation,
                                RepositoryCallback<AuditHistoryResponse> callback) {
        if (authRepository.isDemoSession()) {
            List<AuditHistoryItem> items = new java.util.ArrayList<>(MockDataProvider.getMockAuditHistory().getItems());
            items.removeIf(item -> (nodeId != null && !nodeId.isEmpty() && !item.getNodeIds().contains(nodeId))
                    || (evaluation != null && (("PASS".equals(evaluation) && item.getResults().getPass() == 0)
                    || ("FAIL".equals(evaluation) && item.getResults().getFail() == 0)
                    || ("ERROR".equals(evaluation) && item.getResults().getError() == 0))));
            items.removeIf(item -> (from != null && java.time.Instant.parse(item.getCreatedAt()).isBefore(java.time.Instant.parse(from)))
                    || (to != null && java.time.Instant.parse(item.getCreatedAt()).isAfter(java.time.Instant.parse(to))));
            int start = Math.min(items.size(), (page - 1) * pageSize);
            callback.onSuccess(new AuditHistoryResponse(items.subList(start, Math.min(items.size(), start + pageSize)), items.size(), page, pageSize));
            return;
        }
        apiClient.getApiService().getAuditHistory().enqueue(new Callback<List<AuditHistoryItem>>() {
            @Override public void onResponse(Call<List<AuditHistoryItem>> call, Response<List<AuditHistoryItem>> response) {
                if (response.isSuccessful() && response.body() != null) {
                    callback.onSuccess(com.example.frontend.data.api.BackendContracts.history(
                            response.body(), page, pageSize, from, to, nodeId, evaluation));
                } else callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
            }
            @Override public void onFailure(Call<List<AuditHistoryItem>> call, Throwable t) {
                callback.onError("No se pudo cargar el historial. Revisa la conexión al servidor.");
            }
        });
    }

    public void getAuditEvidence(String auditId, RepositoryCallback<com.google.gson.JsonArray> callback) {
        apiClient.getApiService().getAuditEvidence(auditId).enqueue(new Callback<com.google.gson.JsonArray>() {
            @Override public void onResponse(Call<com.google.gson.JsonArray> call, Response<com.google.gson.JsonArray> response) {
                if (response.isSuccessful() && response.body() != null) callback.onSuccess(response.body());
                else callback.onError(com.example.frontend.data.api.ApiErrors.message(response));
            }
            @Override public void onFailure(Call<com.google.gson.JsonArray> call, Throwable t) { callback.onError("No se pudieron cargar las evidencias del servidor."); }
        });
    }
}
