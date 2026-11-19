package com.example.frontend.data.api;

import com.google.gson.*;
import retrofit2.Response;

public final class ApiErrors {
    private ApiErrors() {}
    public static String message(Response<?> response) {
        if (response.code() == 401) return "La sesión venció o las credenciales son incorrectas. Inicia sesión nuevamente.";
        try {
            if (response.errorBody() != null) {
                JsonElement message = JsonParser.parseString(response.errorBody().string()).getAsJsonObject().get("message");
                if (message != null && message.isJsonArray()) {
                    java.util.List<String> parts = new java.util.ArrayList<>();
                    for (JsonElement part : message.getAsJsonArray()) parts.add(part.getAsString());
                    return String.join("\n", parts);
                }
                if (message != null && message.isJsonPrimitive()) return message.getAsString();
            }
        } catch (Exception ignored) {}
        return "El servidor respondió HTTP " + response.code() + ". Intenta nuevamente.";
    }
}
