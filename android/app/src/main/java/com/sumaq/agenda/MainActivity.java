package com.sumaq.agenda;

import android.os.Bundle;
import android.webkit.WebView;

import androidx.activity.OnBackPressedCallback;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // Botón atrás de Android: primero retrocede dentro de la app (cierra la ventana abierta
        // o vuelve al inicio). Solo cuando ya no hay a dónde volver, se cierra la app.
        // La web deja un paso de "guardia" en el inicio: el primer atrás avisa
        // "Presiona atrás otra vez para salir" y el segundo cierra.
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                } else {
                    setEnabled(false);
                    getOnBackPressedDispatcher().onBackPressed();
                    setEnabled(true);
                }
            }
        });
    }
}
