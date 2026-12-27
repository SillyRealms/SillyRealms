package com.sillyrealms.android

import android.app.Activity
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller
import android.content.pm.PackageManager
import android.net.Uri
import android.os.*
import android.provider.Settings
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.security.KeyFactory
import java.security.MessageDigest
import java.security.Signature
import java.security.spec.X509EncodedKeySpec
import java.util.zip.ZipFile
import kotlin.concurrent.thread

internal const val INSTALL = 3
internal const val INSTALL_FAILED = 4

internal fun updateBuild(context: Context): JSONObject {
    val info = context.packageManager.getPackageInfo(context.packageName, 0)
    return JSONObject().put("platform", "android-arm64").put("version", info.versionName)
        .put("versionCode", info.longVersionCode).apply {
            if (BuildConfig.UPDATE_KEY.isNotEmpty()) put("publicKey", BuildConfig.UPDATE_KEY)
        }
}

internal fun rejectInstall(reply: Messenger?, task: String?) {
    try {
        reply?.send(Message.obtain(null, INSTALL_FAILED).apply {
            data = Bundle().apply { putString("task", task) }
        })
    } catch (_: RemoteException) { }
}

// Private Activity retains the caller and session while Android owns the permission and install UI.
class AppUpdate : Activity() {
    private var sessionId = -1
    private val reply get() = intent.getParcelableExtra<Messenger>("reply")
    private val task get() = intent.getStringExtra("task")
    private val installer get() = packageManager.packageInstaller

    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        sessionId = state?.getInt("session", -1) ?: -1
        if (BuildConfig.UPDATE_KEY.isEmpty() || reply == null) { finish(); return }
        if (state != null) return
        try {
            if (packageManager.canRequestPackageInstalls()) prepare()
            else startActivityForResult(Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:$packageName")), 1)
        } catch (_: Exception) { fail() }
    }

    override fun onSaveInstanceState(out: Bundle) {
        out.putInt("session", sessionId)
        super.onSaveInstanceState(out)
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == 1 && packageManager.canRequestPackageInstalls()) prepare() else fail()
    }

    private fun fail() {
        if (sessionId >= 0) runCatching { installer.abandonSession(sessionId) }
        rejectInstall(reply, task)
        finish()
    }

    override fun onBackPressed() = fail()

    private fun prepare() {
        thread(name = "sr-package-verify") {
            try {
                val file = File(filesDir, "sr/sr-update.apk")
                val manifest = requireNotNull(intent.getStringExtra("manifest"))
                val key = KeyFactory.getInstance("EC").generatePublic(X509EncodedKeySpec(Base64.decode(BuildConfig.UPDATE_KEY, Base64.DEFAULT)))
                val verifier = Signature.getInstance("SHA256withECDSA")
                verifier.initVerify(key)
                verifier.update(manifest.toByteArray())
                check(verifier.verify(Base64.decode(intent.getStringExtra("signature"), Base64.DEFAULT)))
                val data = JSONObject(manifest)
                check(data.getInt("schema") == 2 && data.getString("repository") == "SillyRealms/SillyRealms")
                val version = data.getString("version")
                check(data.getString("tag") == "v$version")
                val targets = data.getJSONArray("targets")
                val target = (0 until targets.length()).map { targets.getJSONObject(it) }
                    .single { it.getString("platform") == "android-arm64" }
                check(target.getString("appId") == packageName && target.getLong("size") == file.length())
                check(target.getString("name") == "SillyRealms-$version-android-arm64.apk")
                val flags = PackageManager.GET_SIGNING_CERTIFICATES
                val current = packageManager.getPackageInfo(packageName, flags)
                val pkg = requireNotNull(packageManager.getPackageArchiveInfo(file.path, flags))
                check(pkg.packageName == packageName && pkg.versionName == data.getString("version"))
                check(pkg.longVersionCode == target.getLong("versionCode") && pkg.longVersionCode > current.longVersionCode)
                check(requireNotNull(pkg.applicationInfo).minSdkVersion <= Build.VERSION.SDK_INT)
                check(requireNotNull(current.signingInfo).apkContentsSigners.toSet() ==
                    requireNotNull(pkg.signingInfo).apkContentsSigners.toSet())
                ZipFile(file).use { check(it.getEntry("lib/arm64-v8a/libnode.so") != null) }
                val params = PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL)
                params.setAppPackageName(packageName)
                params.setSize(file.length())
                if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_REQUIRED)
                sessionId = installer.createSession(params)
                installer.openSession(sessionId).use { session ->
                    val digest = MessageDigest.getInstance("SHA-256")
                    session.openWrite("base.apk", 0, file.length()).use { output ->
                        java.security.DigestInputStream(file.inputStream(), digest).use { it.copyTo(output) }
                        session.fsync(output)
                    }
                    check(digest.digest().joinToString("") { "%02x".format(it) } == target.getString("sha256"))
                    check(!isFinishing && !isDestroyed)
                    val result = Intent(this, AppUpdate::class.java).setAction("sr.install.$sessionId")
                        .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP)
                    val flagsForResult = PendingIntent.FLAG_UPDATE_CURRENT or
                        (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
                    val callback = PendingIntent.getActivity(this, sessionId, result, flagsForResult)
                    session.commit(callback.intentSender)
                    file.delete()
                }
            } catch (_: Exception) { runOnUiThread { fail() } }
        }
    }

    override fun onNewIntent(result: Intent) {
        super.onNewIntent(result)
        if (result.action != "sr.install.$sessionId") return
        when (result.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)) {
            PackageInstaller.STATUS_PENDING_USER_ACTION -> try {
                startActivity(requireNotNull(result.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)))
            } catch (_: Exception) { fail() }
            PackageInstaller.STATUS_SUCCESS -> finish()
            else -> fail()
        }
    }
}
