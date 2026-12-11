package android.print;

import android.os.CancellationSignal;
import android.os.ParcelFileDescriptor;

/**
 * Saves a WebView page to a PDF file through the system print pipeline, without the print dialog.
 * The PDF keeps real text (it can be selected and copied), unlike a picture of the page.
 * Lives in android.print because the callback constructors are not public in the SDK.
 */
public class PdfPrinter {
    public interface Done { void ok(); void fail(String error); }

    public static void write(final PrintDocumentAdapter adapter, PrintAttributes attrs, final ParcelFileDescriptor out, final Done done) {
        adapter.onStart();
        adapter.onLayout(null, attrs, null, new PrintDocumentAdapter.LayoutResultCallback() {
            @Override
            public void onLayoutFinished(PrintDocumentInfo info, boolean changed) {
                adapter.onWrite(new PageRange[]{PageRange.ALL_PAGES}, out, new CancellationSignal(), new PrintDocumentAdapter.WriteResultCallback() {
                    @Override
                    public void onWriteFinished(PageRange[] pages) { adapter.onFinish(); done.ok(); }

                    @Override
                    public void onWriteFailed(CharSequence error) { adapter.onFinish(); done.fail(String.valueOf(error)); }
                });
            }

            @Override
            public void onLayoutFailed(CharSequence error) { adapter.onFinish(); done.fail(String.valueOf(error)); }
        }, null);
    }
}
