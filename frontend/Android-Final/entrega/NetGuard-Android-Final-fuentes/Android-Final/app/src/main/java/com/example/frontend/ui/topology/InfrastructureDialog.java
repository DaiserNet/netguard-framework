package com.example.frontend.ui.topology;

import android.app.Dialog;
import android.os.Bundle;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.ArrayAdapter;
import android.widget.Toast;
import androidx.annotation.NonNull;
import androidx.fragment.app.DialogFragment;
import com.example.frontend.data.model.InfrastructureDraft;
import com.example.frontend.data.repository.InfrastructureStore;
import com.example.frontend.databinding.DialogInfrastructureBinding;

public class InfrastructureDialog extends DialogFragment {
    private DialogInfrastructureBinding binding;
    private boolean saved;
    private com.example.frontend.data.repository.InfrastructureRegistration registration;
    private static final String EXAMPLE = "{\n  \"host\": \"srv-01\",\n  \"dirIp\": \"192.168.10.20\",\n  \"mask\": \"255.255.255.0\",\n  \"gateway\": \"192.168.10.1\"\n}";

    @NonNull @Override public Dialog onCreateDialog(Bundle state) {
        binding = DialogInfrastructureBinding.inflate(getLayoutInflater());
        Dialog dialog = new Dialog(requireContext());
        dialog.setContentView(binding.getRoot());
        binding.spinnerInfraType.setAdapter(new ArrayAdapter<>(requireContext(), android.R.layout.simple_spinner_dropdown_item, new String[]{"Servidor", "Host"}));
        if (state == null) binding.etInfraConfig.setText(EXAMPLE);
        android.text.TextWatcher clearError = new android.text.TextWatcher() {
            @Override public void beforeTextChanged(CharSequence s, int start, int count, int after) {}
            @Override public void onTextChanged(CharSequence s, int start, int before, int count) { if (binding != null) binding.tvInfraError.setVisibility(View.GONE); }
            @Override public void afterTextChanged(android.text.Editable s) {}
        };
        binding.etInfraName.addTextChangedListener(clearError);
        binding.etInfraAlias.addTextChangedListener(clearError);
        binding.etInfraAction.addTextChangedListener(clearError);
        binding.etInfraConfig.addTextChangedListener(clearError);
        boolean demo = com.example.frontend.data.repository.AuthRepository.getInstance(requireContext()).isDemoSession();
        binding.btnInfraSave.setText(demo ? "Guardar borrador local" : "Registrar en servidor");
        binding.btnInfraCancel.setOnClickListener(v -> dismiss());
        binding.btnInfraCopy.setOnClickListener(v -> {
            InfrastructureDraft draft = validate();
            if (draft == null) return;
            ClipboardManager clipboard = (ClipboardManager) requireContext().getSystemService(Context.CLIPBOARD_SERVICE);
            clipboard.setPrimaryClip(ClipData.newPlainText("Infraestructura JSON", draft.toJson()));
            Toast.makeText(requireContext(), "Payload JSON copiado", Toast.LENGTH_SHORT).show();
        });
        binding.btnInfraSave.setOnClickListener(v -> {
            if (saved) return;
            InfrastructureDraft draft = validate();
            if (draft == null) return;
            if (!demo) {
                saved = true;
                binding.btnInfraSave.setEnabled(false);
                setCancelable(false);
                binding.btnInfraCancel.setEnabled(false);
                registration = new com.example.frontend.data.repository.InfrastructureRegistration(
                        com.example.frontend.data.api.ApiClient.getInstance(requireContext()).getApiService());
                registration.register(draft, new com.example.frontend.data.repository.NetGuardRepository.RepositoryCallback<com.google.gson.JsonObject>() {
                    @Override public void onSuccess(com.google.gson.JsonObject asset) {
                        if (binding == null || !isAdded()) return;
                        getParentFragmentManager().setFragmentResult("infrastructure-saved", new Bundle());
                        Toast.makeText(requireContext(), asset.has("registrationWarning") ? asset.get("registrationWarning").getAsString()
                                : "Activo registrado: " + asset.get("id").getAsString(), Toast.LENGTH_LONG).show();
                        dismiss();
                    }
                    @Override public void onError(String message) {
                        if (binding == null) return;
                        saved = false;
                        binding.btnInfraSave.setEnabled(true);
                        binding.btnInfraCancel.setEnabled(true);
                        setCancelable(true);
                        showError(message);
                    }
                });
                return;
            }
            try {
                new InfrastructureStore(requireContext()).save(draft);
                saved = true;
                getParentFragmentManager().setFragmentResult("infrastructure-saved", new Bundle());
                Toast.makeText(requireContext(), "Borrador guardado en este dispositivo", Toast.LENGTH_SHORT).show();
                dismiss();
            } catch (IllegalArgumentException | IllegalStateException e) { showError(e.getMessage()); }
        });
        return dialog;
    }

    @Override public void onStart() {
        super.onStart();
        if (getDialog() != null && getDialog().getWindow() != null) {
            int width = Math.min(getResources().getDisplayMetrics().widthPixels, (int)(600 * getResources().getDisplayMetrics().density));
            getDialog().getWindow().setLayout(width, ViewGroup.LayoutParams.MATCH_PARENT);
            getDialog().getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        }
    }

    private InfrastructureDraft validate() {
        binding.tvInfraError.setVisibility(View.GONE);
        try {
            return InfrastructureDraft.create(binding.etInfraName.getText().toString(), binding.etInfraAlias.getText().toString(),
                    binding.spinnerInfraType.getSelectedItem().toString(), binding.etInfraAction.getText().toString(), binding.etInfraConfig.getText().toString());
        } catch (IllegalArgumentException e) { showError(e.getMessage()); return null; }
    }

    private void showError(String message) {
        binding.tvInfraError.setText(message);
        binding.tvInfraError.setVisibility(View.VISIBLE);
        binding.getRoot().post(() -> { if (binding != null) binding.getRoot().smoothScrollTo(0, binding.tvInfraError.getTop()); });
    }

    @Override public void onDestroyView() { if (registration != null) registration.cancel(); super.onDestroyView(); binding = null; }
}
