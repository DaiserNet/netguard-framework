package com.example.frontend.data.edge;
import com.google.gson.*;
import java.util.List;
import okhttp3.ResponseBody;
import retrofit2.Call;
import retrofit2.http.*;
/** Current HTTP routes of the external NetGuard server. */
public interface EdgeApiService {
 @GET("topology") Call<JsonObject> topology();
 @GET("nodes/{nodeId}") Call<JsonObject> node(@Path("nodeId") String nodeId);
 @GET("audits/executions/{executionId}") Call<JsonObject> execution(@Path("executionId") String executionId);
 @GET("nodes") Call<List<JsonObject>> nodes();
 @POST("nodes/register") Call<JsonObject> register(@Body JsonObject registration);
 @POST("test-cases") Call<JsonObject> createTest(@Body JsonObject request);
 @POST("test-cases/{testId}/execute") Call<JsonObject> dispatch(@Path("testId") String testId,@Body JsonObject request);
 @GET("audits/history?limit=50") Call<List<JsonObject>> history();
 @Streaming @GET("evidence/pcap/{evidenceId}/download") Call<ResponseBody> pcap(@Path("evidenceId") String evidenceId);
}
