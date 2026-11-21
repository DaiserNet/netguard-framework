package com.example.frontend.ui.login;

import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.*;
import androidx.annotation.NonNull;
import androidx.appcompat.app.AlertDialog;
import androidx.fragment.app.DialogFragment;
import com.example.frontend.data.api.*;
import com.google.gson.JsonObject;
import retrofit2.*;

public class ServerSettingsDialog extends DialogFragment {
    private Call<JsonObject> probe;
    @NonNull @Override public android.app.Dialog onCreateDialog(Bundle state) {
        LinearLayout content = new LinearLayout(requireContext());
        content.setOrientation(LinearLayout.VERTICAL);
        int padding = (int) (24 * getResources().getDisplayMetrics().density);
        content.setPadding(padding, padding / 2, padding, padding / 2);
        TextView help = new TextView(requireContext());
        help.setText("Dirección del backend. En emulador: http://10.0.2.2:3000. En teléfono: la IP del servidor en tu red Wi-Fi. HTTP y WebSocket se configuran juntos.");
        content.addView(help);
        EditText address = new EditText(requireContext());
        address.setSingleLine(true);
        address.setInputType(android.text.InputType.TYPE_CLASS_TEXT | android.text.InputType.TYPE_TEXT_VARIATION_URI);
        address.setText(state == null ? ApiClient.getInstance(requireContext()).getSavedBaseUrl() : state.getString("address"));
        address.setId(android.R.id.edit);
        content.addView(address, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT));
        TextView status = new TextView(requireContext());
        status.setTextIsSelectable(true);
        content.addView(status);
        AlertDialog dialog = new AlertDialog.Builder(requireContext()).setTitle("Configurar servidor")
                .setView(content).setNegativeButton("Cancelar", null)
                .setNeutralButton("Probar conexión", null).setPositiveButton("Guardar", null).create();
        dialog.setOnShowListener(ignored -> {
            dialog.getButton(AlertDialog.BUTTON_POSITIVE).setOnClickListener(v -> {
                try {
                    ApiClient.getInstance(requireContext()).setServer(address.getText().toString());
                    Toast.makeText(requireContext(), "Servidor guardado", Toast.LENGTH_SHORT).show();
                    dismiss();
                } catch (IllegalArgumentException error) { status.setText(error.getMessage()); }
            });
            dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener(v -> {
                try {
                    if (probe != null) probe.cancel();
                    probe = ApiClient.probe(address.getText().toString());
                    status.setText("Comprobando conexión…");
                    probe.enqueue(new Callback<JsonObject>() {
                        @Override public void onResponse(Call<JsonObject> call, Response<JsonObject> response) {
                            if (call.isCanceled() || !isAdded()) return;
                            status.setText(response.isSuccessful() && response.body() != null
                                    ? "Respuesta del servidor:\n" + new com.google.gson.GsonBuilder().setPrettyPrinting().create().toJson(response.body())
                                    : ApiErrors.message(response));
                        }
                        @Override public void onFailure(Call<JsonObject> call, Throwable error) {
                            if (call.isCanceled() || !isAdded()) return;
                            status.setText("No se pudo conectar. Revisa la IP, el puerto, la red y que el backend esté iniciado.");
                        }
                    });
                } catch (IllegalArgumentException error) { status.setText(error.getMessage()); }
            });
        });
        return dialog;
    }
    @Override public void onSaveInstanceState(@NonNull Bundle state) {
        super.onSaveInstanceState(state);
        EditText address = getDialog() == null ? null : getDialog().findViewById(android.R.id.edit);
        if (address != null) state.putString("address", address.getText().toString());
    }
    @Override public void onDestroyView() {
        if (probe != null) probe.cancel();
        super.onDestroyView();
    }
}
