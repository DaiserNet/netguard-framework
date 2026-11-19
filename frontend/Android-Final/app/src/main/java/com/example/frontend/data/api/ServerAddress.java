package com.example.frontend.data.api;

import okhttp3.HttpUrl;

/** Validates an origin or API URL and derives both transports from one address. */
public final class ServerAddress {
    private ServerAddress() {}
    public static String apiUrl(String input) {
        HttpUrl url;
        try { url = HttpUrl.get(input.trim()); }
        catch (Exception e) { throw new IllegalArgumentException("Usa una dirección http:// o https:// válida."); }
        if (!url.username().isEmpty() || !url.password().isEmpty() || url.query() != null || url.fragment() != null)
            throw new IllegalArgumentException("La dirección no debe incluir credenciales, parámetros ni fragmentos.");
        String path = url.encodedPath().replaceAll("/+$", "");
        if (!path.endsWith("/api/v1")) path += "/api/v1";
        return url.newBuilder().encodedPath(path + "/").build().toString();
    }
    public static String websocketUrl(String input) {
        String api = apiUrl(input);
        String socket = api.substring(0, api.length() - "api/v1/".length()) + "ws";
        return socket.replaceFirst("^http", "ws");
    }
}
