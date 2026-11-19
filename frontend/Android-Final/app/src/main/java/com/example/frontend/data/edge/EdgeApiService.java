package com.example.frontend.data.edge;
import com.google.gson.*;
import java.util.List;
import okhttp3.ResponseBody;
import retrofit2.Call;
import retrofit2.http.*;
/** Draft endpoints: do not enable writes until edge/integration acknowledges the exact contract. */
public interface EdgeApiService {
 @GET("edge/integration") Call<JsonObject> integration();
 @GET("nodes") Call<List<JsonObject>> nodes();
 @POST("nodes/register") Call<JsonObject> register(@Body JsonObject registration);
 @POST("test-cases") Call<JsonObject> createTest(@Body JsonObject request);
 @POST("test-cases/{testId}/execute") Call<JsonObject> dispatch(@Path("testId") String testId,@Body JsonObject request);
 @GET("edge/executions") Call<List<JsonObject>> history();
 @Streaming @GET("edge/evidence/{evidenceId}/content") Call<ResponseBody> pcap(@Path("evidenceId") String evidenceId);
}
