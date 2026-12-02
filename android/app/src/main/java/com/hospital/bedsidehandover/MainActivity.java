package com.hospital.bedsidehandover;

import android.content.Context;
import android.os.Bundle;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        WebView webView = getBridge().getWebView();
        webView.addJavascriptInterface(new AndroidPrint(), "AndroidPrint");

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView view = getBridge().getWebView();
                view.evaluateJavascript(
                    "(() => { const d = document.querySelector('dialog[open]'); if (d) { d.close(); return true; } return false; })();",
                    value -> {
                        if (Boolean.parseBoolean(value)) return;
                        if (view.canGoBack()) view.goBack();
                        else finish();
                    }
                );
            }
        });
    }

    private final class AndroidPrint {
        @JavascriptInterface
        public void printPage(final String jobName) {
            runOnUiThread(() -> {
                WebView view = getBridge().getWebView();
                PrintManager manager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (view == null || manager == null) return;
                String name = jobName == null || jobName.trim().isEmpty() ? "Bedside-Handover" : jobName;
                PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(name);
                manager.print(name, adapter, new PrintAttributes.Builder().build());
            });
        }
    }
}
