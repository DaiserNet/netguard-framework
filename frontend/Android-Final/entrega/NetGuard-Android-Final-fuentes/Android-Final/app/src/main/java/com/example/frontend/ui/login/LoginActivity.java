package com.example.frontend.ui.login;

import android.content.Intent;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.Toast;

import androidx.appcompat.app.AppCompatActivity;

import com.example.frontend.R;
import com.example.frontend.data.model.AuthUser;
import com.example.frontend.data.repository.AuthRepository;
import com.example.frontend.data.repository.NetGuardRepository;
import com.example.frontend.databinding.ActivityLoginBinding;
import com.example.frontend.ui.main.MainActivity;

public class LoginActivity extends AppCompatActivity {

    private ActivityLoginBinding binding;
    private AuthRepository authRepository;
    private NetGuardRepository netGuardRepository;
    private boolean isPasswordVisible = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        authRepository = AuthRepository.getInstance(this);
        netGuardRepository = NetGuardRepository.getInstance(this);

        // Auto-login check
        if (authRepository.isAuthenticated()) {
            goToMain();
            return;
        }

        binding = ActivityLoginBinding.inflate(getLayoutInflater());
        setContentView(binding.getRoot());

        setupListeners();
        binding.btnServerSettings.setOnClickListener(v -> new ServerSettingsDialog().show(getSupportFragmentManager(), "server-settings"));
        binding.btnDemo.setOnClickListener(v -> { authRepository.startDemoSession(); goToMain(); });
        androidx.core.view.ViewCompat.setOnApplyWindowInsetsListener(binding.getRoot(), (v, insets) -> {
            androidx.core.graphics.Insets bars = insets.getInsets(androidx.core.view.WindowInsetsCompat.Type.systemBars());
            v.setPadding(bars.left, bars.top, bars.right, bars.bottom);
            return insets;
        });
    }

    private void setupListeners() {
        binding.btnTogglePassword.setOnClickListener(v -> {
            isPasswordVisible = !isPasswordVisible;
            if (isPasswordVisible) {
                binding.etPassword.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_VISIBLE_PASSWORD);
                binding.btnTogglePassword.setImageResource(R.drawable.ic_visibility_off);
            } else {
                binding.etPassword.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_PASSWORD);
                binding.btnTogglePassword.setImageResource(R.drawable.ic_visibility);
            }
            binding.etPassword.setSelection(binding.etPassword.length());
        });

        binding.btnLogin.setOnClickListener(v -> attemptLogin());
    }

    private void attemptLogin() {
        String username = binding.etUsername.getText().toString().trim();
        String password = binding.etPassword.getText().toString();

        if (username.isEmpty()) {
            showError("Ingresa tu nombre de usuario.");
            binding.etUsername.requestFocus();
            return;
        }

        if (password.isEmpty()) {
            showError("Ingresa tu contraseña.");
            binding.etPassword.requestFocus();
            return;
        }

        setLoading(true);
        hideError();

        netGuardRepository.login(username, password, new NetGuardRepository.RepositoryCallback<AuthUser>() {
            @Override
            public void onSuccess(AuthUser result) {
                if (isFinishing() || isDestroyed()) return;
                setLoading(false);
                Toast.makeText(LoginActivity.this, "Bienvenido " + result.getUsername(), Toast.LENGTH_SHORT).show();
                goToMain();
            }

            @Override
            public void onError(String errorMessage) {
                if (isFinishing() || isDestroyed()) return;
                setLoading(false);
                showError(errorMessage);
            }
        });
    }

    private void setLoading(boolean loading) {
        binding.btnLogin.setEnabled(!loading);
        binding.btnDemo.setEnabled(!loading);
        binding.btnServerSettings.setEnabled(!loading);
        binding.btnLogin.setText(loading ? "" : getString(R.string.login_btn));
        binding.pbLoading.setVisibility(loading ? View.VISIBLE : View.GONE);
    }

    private void showError(String msg) {
        binding.layoutError.setVisibility(View.VISIBLE);
        binding.tvErrorMsg.setText(msg);
    }

    private void hideError() {
        binding.layoutError.setVisibility(View.GONE);
    }

    private void goToMain() {
        Intent intent = new Intent(this, MainActivity.class);
        startActivity(intent);
        finish();
    }
}
