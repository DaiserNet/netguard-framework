package com.example.frontend.data.api;

import com.example.frontend.data.model.AuditDetail;
import com.example.frontend.data.model.AuditHistoryResponse;
import com.example.frontend.data.model.CreateTestCaseRequest;
import com.example.frontend.data.model.Esp32Node;
import com.example.frontend.data.model.LogicalTopology;
import com.example.frontend.data.model.LoginRequest;
import com.example.frontend.data.model.LoginResponse;
import com.example.frontend.data.model.TestCase;
import com.example.frontend.data.model.TestExecutionResponse;

import java.util.List;
import java.util.Map;

import retrofit2.Call;
import retrofit2.http.Body;
import retrofit2.http.GET;
import retrofit2.http.POST;
import retrofit2.http.Path;
import retrofit2.http.Query;

public interface NetGuardApiService {

    @POST("auth/login")
    Call<LoginResponse> login(@Body LoginRequest credentials);

    @GET("nodes")
    Call<List<Esp32Node>> getNodes();

    @GET("nodes/{nodeId}")
    Call<Esp32Node> getNodeById(@Path("nodeId") String nodeId);

    @GET("topology")
    Call<LogicalTopology> getTopology();

    @GET("test-cases")
    Call<List<TestCase>> getTestCases(@Query("auditId") String auditId);

    @POST("test-cases")
    Call<TestCase> createTestCase(@Body CreateTestCaseRequest request);

    @POST("test-cases/{id}/execute")
    Call<TestExecutionResponse> executeTestCase(
            @Path("id") String id,
            @Body Map<String, String> body
    );

    @GET("audits")
    Call<AuditHistoryResponse> getAuditHistory(
            @Query("page") int page,
            @Query("pageSize") int pageSize,
            @Query("from") String from,
            @Query("to") String to,
            @Query("nodeId") String nodeId,
            @Query("evaluation") String evaluation
    );

    @GET("audits/{auditId}")
    Call<AuditDetail> getAuditById(@Path("auditId") String auditId);
}
