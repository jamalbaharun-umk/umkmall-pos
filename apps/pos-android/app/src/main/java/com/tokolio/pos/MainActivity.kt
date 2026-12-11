package com.tokolio.pos

import android.Manifest
import android.annotation.SuppressLint
import android.app.DownloadManager
import android.content.ActivityNotFoundException
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.webkit.CookieManager
import android.webkit.PermissionRequest
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.activity.ComponentActivity
import androidx.activity.OnBackPressedCallback
import com.tokolio.pos.print.PrinterBridge
import com.tokolio.pos.print.Sunmi

/**
 * UMK-2385 RM8: the POS (pos-web) in a WebView, like Servana's Kasir Android shell. The page does everything; the app
 * adds the device's printers (window.TokolioPrinter), the camera for the barcode scanner, file uploads and downloads.
 * Only the POS's own origin stays inside: any other address opens in the phone's browser or app.
 */
class MainActivity : ComponentActivity() {
    private lateinit var web: WebView
    private val posOrigin: String = Uri.parse(BuildConfig.POS_URL).let { "${it.scheme}://${it.authority}" }

    @Volatile
    private var currentOrigin: String? = null
    private var fileCallback: ValueCallback<Array<Uri>>? = null
    private var pendingCamera: PermissionRequest? = null

    @SuppressLint("SetJavaScriptEnabled", "JavascriptInterface")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        Sunmi.bind(this)
        web = WebView(this)
        setContentView(web)

        web.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_NEVER_ALLOW
            mediaPlaybackRequiresUserGesture = false
            userAgentString = "$userAgentString TokolioPOS/${BuildConfig.VERSION_NAME}"
        }
        CookieManager.getInstance().setAcceptCookie(true)

        web.addJavascriptInterface(
            PrinterBridge(this, web, BuildConfig.VERSION_NAME) { currentOrigin == posOrigin },
            "TokolioPrinter",
        )

        web.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url
                if (originOf(url) == posOrigin) return false
                openOutside(url)
                return true
            }

            override fun onPageStarted(view: WebView, url: String, favicon: android.graphics.Bitmap?) {
                currentOrigin = originOf(Uri.parse(url))
            }

            override fun doUpdateVisitedHistory(view: WebView, url: String, isReload: Boolean) {
                currentOrigin = originOf(Uri.parse(url))
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) showOffline()
            }
        }

        web.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(view: WebView, callback: ValueCallback<Array<Uri>>, params: FileChooserParams): Boolean {
                fileCallback?.onReceiveValue(null)
                fileCallback = callback
                return try {
                    startActivityForResult(params.createIntent(), FILE_REQUEST)
                    true
                } catch (_: ActivityNotFoundException) {
                    fileCallback = null
                    false
                }
            }

            override fun onPermissionRequest(request: PermissionRequest) {
                runOnUiThread {
                    val camera = PermissionRequest.RESOURCE_VIDEO_CAPTURE
                    if (originOf(request.origin) != posOrigin || camera !in request.resources) return@runOnUiThread request.deny()
                    if (checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                        request.grant(arrayOf(camera))
                    } else {
                        pendingCamera = request
                        requestPermissions(arrayOf(Manifest.permission.CAMERA), CAMERA_REQUEST)
                    }
                }
            }
        }

        // Report PDFs and exports: the download carries the POS session cookie, never anything else.
        web.setDownloadListener { url, userAgent, disposition, mime, _ ->
            val uri = Uri.parse(url)
            if (originOf(uri) != posOrigin) return@setDownloadListener openOutside(uri)
            val name = URLUtil.guessFileName(url, disposition, mime)
            val req = DownloadManager.Request(uri)
                .addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url) ?: "")
                .addRequestHeader("User-Agent", userAgent)
                .setMimeType(mime)
                .setTitle(name)
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED)
                .setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name)
            getSystemService(DownloadManager::class.java)?.enqueue(req)
        }

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                if (web.canGoBack()) web.goBack() else finish()
            }
        })

        if (savedInstanceState != null) web.restoreState(savedInstanceState) else web.loadUrl(BuildConfig.POS_URL)
    }

    override fun onSaveInstanceState(outState: Bundle) {
        super.onSaveInstanceState(outState)
        web.saveState(outState)
    }

    @Deprecated("The WebView file chooser hands back its result here")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode != FILE_REQUEST) return
        fileCallback?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(resultCode, data))
        fileCallback = null
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, results: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, results)
        if (requestCode != CAMERA_REQUEST) return
        val req = pendingCamera ?: return
        pendingCamera = null
        if (results.firstOrNull() == PackageManager.PERMISSION_GRANTED) req.grant(arrayOf(PermissionRequest.RESOURCE_VIDEO_CAPTURE)) else req.deny()
    }

    private fun originOf(uri: Uri?): String? = uri?.scheme?.let { s -> uri.authority?.let { "$s://$it" } }

    private fun openOutside(uri: Uri) {
        if (uri.scheme !in setOf("http", "https", "tel", "mailto", "whatsapp", "intent")) return
        try {
            startActivity(Intent(Intent.ACTION_VIEW, uri))
        } catch (_: ActivityNotFoundException) {
            // nothing on the phone opens it; the page stays as it is
        }
    }

    /** No signal while loading: a plain page in the app's words with a button that loads the POS again. */
    private fun showOffline() {
        val html = """
            <html><head><meta name="viewport" content="width=device-width,initial-scale=1"></head>
            <body style="font-family:sans-serif;padding:24px;color:#1f1147">
            <p style="font-size:18px">${getString(R.string.offline)}</p>
            <button style="min-height:44px;padding:0 20px;border-radius:12px;border:0;background:#6C3BE2;color:#fff;font-size:16px"
              onclick="location.replace('${BuildConfig.POS_URL}')">${getString(R.string.retry)}</button>
            </body></html>
        """.trimIndent()
        web.loadDataWithBaseURL(null, html, "text/html", "utf-8", null)
    }

    companion object {
        private const val FILE_REQUEST = 7
        private const val CAMERA_REQUEST = 8
    }
}

