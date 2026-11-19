package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;

public class LoginResponse {
    @SerializedName(value = "access_token", alternate = {"accessToken"})
    private String accessToken;

    @SerializedName("tokenType")
    private String tokenType;

    @SerializedName("expiresIn")
    private String expiresIn;

    @SerializedName("user")
    private AuthUser user;

    public LoginResponse() {}

    public String getAccessToken() { return accessToken; }
    public String getTokenType() { return tokenType; }
    public String getExpiresIn() { return expiresIn; }
    public AuthUser getUser() { return user; }
}
