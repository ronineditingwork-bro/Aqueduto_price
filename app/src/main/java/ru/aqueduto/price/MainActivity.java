package ru.aqueduto.price;

import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.pdf.PdfDocument;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;
import android.widget.FrameLayout;
import java.io.File;
import java.io.FileInputStream;
import java.io.InputStream;
import java.io.OutputStream;
import android.graphics.Color;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.os.ParcelFileDescriptor;
import android.print.PdfPrinter;
import android.print.PrintAttributes;
import android.print.PrintManager;
import android.view.View;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.webkit.WebResourceRequest;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.LinearLayout;

import org.json.JSONObject;

public class MainActivity extends Activity {
    private WebView web;
    private WebView printView; // must stay referenced until printing finishes
    private FrameLayout frame;
    private static final int A4_CSS_WIDTH = 794;            // invoice page width in CSS px (A4 at 96 dpi)
    private static final int A4_W_PT = 595, A4_H_PT = 842;  // PDF page size in points

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        final int white = Color.rgb(0xFA, 0xFA, 0xFA); // same as the light frame around the panels (--page in styles.css)
        WebView.enableSlowWholeDocumentDraw(); // lets the invoice WebView draw its whole page into the PDF; must precede any WebView
        web = new WebView(this);
        web.setBackgroundColor(white);
        // Android 15 draws apps edge-to-edge: light strips under the status bar and the
        // navigation bar / keyboard, page in between.
        final LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        final View top = new View(this), bottom = new View(this);
        top.setBackgroundColor(white);
        bottom.setBackgroundColor(white);
        root.addView(top, new LinearLayout.LayoutParams(-1, 0));
        root.addView(web, new LinearLayout.LayoutParams(-1, 0, 1));
        root.addView(bottom, new LinearLayout.LayoutParams(-1, 0));
        frame = new FrameLayout(this);
        frame.addView(root, new FrameLayout.LayoutParams(-1, -1));
        setContentView(frame);
        if (Build.VERSION.SDK_INT >= 30) {
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                Insets bars = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                Insets ime = insets.getInsets(WindowInsets.Type.ime());
                top.setLayoutParams(new LinearLayout.LayoutParams(-1, bars.top));
                bottom.setLayoutParams(new LinearLayout.LayoutParams(-1, Math.max(bars.bottom, ime.bottom)));
                root.setPadding(bars.left, 0, bars.right, 0);
                return WindowInsets.CONSUMED;
            });
            // dark status-bar and navigation icons on the light frame
            int dark = WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS | WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS;
            getWindow().getInsetsController().setSystemBarsAppearance(dark, dark);
        }
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setTextZoom(100); // Samsung font-size setting would otherwise scale the page text and break the layout
        web.setWebViewClient(new WebViewClient() {
            /** Links outside the app (www.aqueduto.ru) open in the phone's browser. */
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest req) {
                Uri uri = req.getUrl();
                if ("file".equals(uri.getScheme())) return false;
                startActivity(new Intent(Intent.ACTION_VIEW, uri));
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        web.loadUrl("file:///android_asset/index.html");
    }

    /** Back button walks back through the app's screens, then exits. */
    @Override
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    interface PdfBody { void writeTo(OutputStream out) throws Exception; }

    /** Saves the PDF to Downloads/AQUEDUTO, opens "Send" and tells the page via window.onPdf. */
    private void publish(String fileName, PdfBody body) throws Exception {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, fileName + ".pdf");
        v.put(MediaStore.MediaColumns.MIME_TYPE, "application/pdf");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, "Download/AQUEDUTO");
        Uri uri = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        if (uri == null) throw new java.io.IOException("не удалось создать файл в «Загрузках»");
        try (OutputStream out = getContentResolver().openOutputStream(uri)) { body.writeTo(out); }
        Intent send = new Intent(Intent.ACTION_SEND).setType("application/pdf")
                .putExtra(Intent.EXTRA_STREAM, uri).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivity(Intent.createChooser(send, "Отправить документ"));
        web.evaluateJavascript("onPdf(null," + JSONObject.quote(fileName + ".pdf") + ")", null);
    }

    private void pdfError(Throwable e) {
        web.evaluateJavascript("onPdf(" + JSONObject.quote(String.valueOf(e.getMessage())) + ",null)", null);
    }

    /**
     * PDF with real text through the print pipeline (pages split by CSS, rows are not cut).
     * If this phone's WebView can't do it, falls back to drawing the page as a picture.
     */
    private void vectorPdf(final WebView view, final String fileName, final Runnable fallback) {
        final File tmp = new File(getCacheDir(), "document.pdf");
        try {
            final ParcelFileDescriptor fd = ParcelFileDescriptor.open(tmp,
                    ParcelFileDescriptor.MODE_CREATE | ParcelFileDescriptor.MODE_TRUNCATE | ParcelFileDescriptor.MODE_READ_WRITE);
            PrintAttributes attrs = new PrintAttributes.Builder()
                    .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                    .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 600, 600))
                    .setMinMargins(PrintAttributes.Margins.NO_MARGINS).build();
            PdfPrinter.write(view.createPrintDocumentAdapter(fileName), attrs, fd, new PdfPrinter.Done() {
                @Override
                public void ok() {
                    Log.i("AQPDF", "vector pdf: " + tmp.length() + " bytes");
                    runOnUiThread(() -> {
                        try {
                            fd.close();
                            publish(fileName, out -> {
                                try (InputStream in = new FileInputStream(tmp)) {
                                    byte[] buf = new byte[65536];
                                    for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
                                }
                            });
                            frame.removeView(view);
                        } catch (Exception e) { pdfError(e); frame.removeView(view); }
                    });
                }

                @Override
                public void fail(String error) {
                    Log.w("AQPDF", "vector pdf failed: " + error);
                    runOnUiThread(() -> { try { fd.close(); } catch (Exception ignored) { } fallback.run(); });
                }
            });
        } catch (Throwable e) { // e.g. a WebView without the print callbacks
            Log.w("AQPDF", "vector pdf unavailable", e);
            fallback.run();
        }
    }

    private void writePdf(WebView view, int widthPx, int heightPx, String fileName) {
        Log.w("AQPDF", "picture pdf: text cannot be copied");
        PdfDocument doc = new PdfDocument();
        try {
            float scale = (float) A4_W_PT / widthPx;
            int pageHeightPx = Math.round(A4_H_PT / scale);
            // shortcut: pages are cut at fixed heights, so a long document may split a table row; fine for typical 1–2 page documents
            for (int top = 0, n = 1; top < heightPx; top += pageHeightPx, n++) {
                PdfDocument.Page page = doc.startPage(new PdfDocument.PageInfo.Builder(A4_W_PT, A4_H_PT, n).create());
                Canvas c = page.getCanvas();
                c.scale(scale, scale);
                c.translate(0, -top);
                view.draw(c);
                doc.finishPage(page);
            }
            publish(fileName, doc::writeTo);
        } catch (Exception e) {
            pdfError(e);
        } finally {
            doc.close();
            frame.removeView(view);
        }
    }

    class Bridge {
        /** Copies text (article, name) to the clipboard. */
        @JavascriptInterface
        public void copy(final String text) {
            runOnUiThread(() -> ((ClipboardManager) getSystemService(CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("AQUEDUTO", text)));
        }

        /** Opens the Android print dialog for an HTML page (there the user picks "Save as PDF" or a printer). */
        @JavascriptInterface
        public void print(final String html, final String title) {
            runOnUiThread(() -> {
                printView = new WebView(MainActivity.this);
                printView.setWebViewClient(new WebViewClient() {
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        PrintManager pm = (PrintManager) getSystemService(PRINT_SERVICE);
                        pm.print(title, view.createPrintDocumentAdapter(title),
                                new PrintAttributes.Builder().setMediaSize(PrintAttributes.MediaSize.ISO_A4).build());
                    }
                });
                printView.loadDataWithBaseURL("file:///android_asset/", html, "text/html", "UTF-8", null); // шрифты, логотип и фото — из assets
            });
        }

        /**
         * Builds a PDF from the invoice/quote HTML right in the app, saves it to Downloads/AQUEDUTO and opens "Send".
         * Answers via window.onPdf(error, fileName).
         */
        @JavascriptInterface
        public void pdf(final String html, final String fileName) {
            runOnUiThread(() -> {
                if (Build.VERSION.SDK_INT < 29) { print(html, fileName); return; } // no MediaStore Downloads before Android 10
                final float density = getResources().getDisplayMetrics().density;
                final int widthPx = Math.round(A4_CSS_WIDTH * density);
                final WebView pv = new WebView(MainActivity.this);
                pv.setBackgroundColor(Color.WHITE);
                pv.setTranslationX(-widthPx * 2); // laid out and attached, but off-screen
                frame.addView(pv, new FrameLayout.LayoutParams(widthPx, Math.round(1123 * density)));
                printView = pv;
                pv.setWebViewClient(new WebViewClient() {
                    boolean done;
                    @Override
                    public void onPageFinished(WebView view, String url) {
                        if (done) return;
                        done = true;
                        // give pictures a moment; then a text PDF, or (fallback) grow the view and draw it page by page
                        view.postDelayed(() -> vectorPdf(view, fileName, () -> {
                            int heightPx = Math.max(1, Math.round(view.getContentHeight() * density));
                            view.setLayoutParams(new FrameLayout.LayoutParams(widthPx, heightPx));
                            view.postDelayed(() -> writePdf(view, widthPx, heightPx, fileName), 400);
                        }), 600);
                    }
                });
                pv.loadDataWithBaseURL("file:///android_asset/", html, "text/html", "UTF-8", null);
            });
        }
    }
}
