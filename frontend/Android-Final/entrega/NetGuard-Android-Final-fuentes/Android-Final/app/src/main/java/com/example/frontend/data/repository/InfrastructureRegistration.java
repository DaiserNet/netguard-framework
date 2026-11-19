package com.example.frontend.data.repository;

import com.example.frontend.data.api.*;
import com.example.frontend.data.model.InfrastructureDraft;
import com.google.gson.JsonObject;
import java.util.List;
import retrofit2.*;

/** Uses the existing topology API. A created segment is reusable if asset creation fails. */
public final class InfrastructureRegistration {
    private final NetGuardApiService api;
    private Call<?> pending;
    private boolean canceled;
    public InfrastructureRegistration(NetGuardApiService api) { this.api = api; }
    public void cancel() { canceled = true; if (pending != null) pending.cancel(); }
    public void register(InfrastructureDraft draft, NetGuardRepository.RepositoryCallback<JsonObject> callback) {
        JsonObject segment;
        try { segment = InfrastructurePayloads.segment(draft); }
        catch (IllegalArgumentException e) { callback.onError(e.getMessage()); return; }
        findSegment(draft, segment, true, callback);
    }
    private void findSegment(InfrastructureDraft draft, JsonObject proposed, boolean allowCreate,
            NetGuardRepository.RepositoryCallback<JsonObject> callback) {
        Call<List<JsonObject>> call = api.getSegments(); pending = call;
        call.enqueue(new Callback<List<JsonObject>>() {
            @Override public void onResponse(Call<List<JsonObject>> call, Response<List<JsonObject>> response) {
                if (canceled) return;
                if (!response.isSuccessful() || response.body() == null) { callback.onError(ApiErrors.message(response)); return; }
                for (JsonObject segment : response.body()) {
                    if (segment.get("name").getAsString().equalsIgnoreCase(draft.infrastructure)) {
                        createAsset(draft, segment.get("id").getAsString(), callback); return;
                    }
                }
                if (allowCreate) createSegment(draft, proposed, callback);
                else callback.onError("El segmento cambió en el servidor. Actualiza la topología e intenta nuevamente.");
            }
            @Override public void onFailure(Call<List<JsonObject>> call, Throwable t) {
                if (!canceled) callback.onError("No se pudo consultar la infraestructura del servidor.");
            }
        });
    }
    private void createSegment(InfrastructureDraft draft, JsonObject body, NetGuardRepository.RepositoryCallback<JsonObject> callback) {
        Call<JsonObject> call = api.createSegment(body); pending = call;
        call.enqueue(new Callback<JsonObject>() {
            @Override public void onResponse(Call<JsonObject> call, Response<JsonObject> response) {
                if (canceled) return;
                if (response.isSuccessful() && response.body() != null) createAsset(draft, response.body().get("id").getAsString(), callback);
                else if (response.code() == 409) findSegment(draft, body, false, callback);
                else callback.onError(ApiErrors.message(response));
            }
            @Override public void onFailure(Call<JsonObject> call, Throwable t) {
                if (!canceled) callback.onError("No se confirmó el segmento. Consulta la topología antes de reintentar.");
            }
        });
    }
    private void createMembership(String segmentId, JsonObject asset, NetGuardRepository.RepositoryCallback<JsonObject> callback) {
        JsonObject body = new JsonObject();
        JsonObject source = new JsonObject(); source.addProperty("id", segmentId); source.addProperty("kind", "SEGMENT");
        JsonObject target = new JsonObject(); target.addProperty("id", asset.get("id").getAsString()); target.addProperty("kind", "ASSET");
        body.add("source", source); body.add("target", target); body.addProperty("relation", "PERTENECE_A");
        Call<JsonObject> call = api.createEdge(body); pending = call;
        call.enqueue(new Callback<JsonObject>() {
            @Override public void onResponse(Call<JsonObject> call, Response<JsonObject> response) {
                if (canceled) return;
                if (!response.isSuccessful() && response.code() != 409)
                    asset.addProperty("registrationWarning", "Activo registrado; no se pudo registrar la relación: " + ApiErrors.message(response));
                callback.onSuccess(asset);
            }
            @Override public void onFailure(Call<JsonObject> call, Throwable t) {
                if (canceled) return;
                asset.addProperty("registrationWarning", "Activo registrado; no se confirmó la relación de pertenencia. Actualiza la topología.");
                callback.onSuccess(asset);
            }
        });
    }
    private void createAsset(InfrastructureDraft draft, String segmentId, NetGuardRepository.RepositoryCallback<JsonObject> callback) {
        Call<JsonObject> call = api.createAsset(InfrastructurePayloads.asset(draft, segmentId)); pending = call;
        call.enqueue(new Callback<JsonObject>() {
            @Override public void onResponse(Call<JsonObject> call, Response<JsonObject> response) {
                if (canceled) return;
                if (response.isSuccessful() && response.body() != null) createMembership(segmentId, response.body(), callback);
                else callback.onError(ApiErrors.message(response) + "\nEl segmento se conserva; puedes reutilizarlo.");
            }
            @Override public void onFailure(Call<JsonObject> call, Throwable t) {
                if (!canceled) callback.onError("No se confirmó el activo. Actualiza la topología antes de reintentar; el segmento puede estar registrado.");
            }
        });
    }
}
