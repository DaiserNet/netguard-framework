package com.example.frontend.data.model;

import com.google.gson.annotations.SerializedName;
import java.io.Serializable;

public class AuthUser implements Serializable {
    @SerializedName("id")
    private String id;

    @SerializedName("username")
    private String username;

    public AuthUser() {}

    public AuthUser(String id, String username) {
        this.id = id;
        this.username = username;
    }

    public String getId() { return id; }
    public void setId(String id) { this.id = id; }

    public String getUsername() { return username; }
    public void setUsername(String username) { this.username = username; }
}
