package com.navicane.app

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.provider.Settings
import android.speech.RecognitionListener
import android.speech.RecognizerIntent
import android.speech.SpeechRecognizer
import android.view.WindowManager
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    companion object {
        private const val CHANNEL_NAME = "com.navicane.app/platform"
        private const val ALEXA_PACKAGE = "com.amazon.dee.app"
        private const val REQ_RECORD_AUDIO = 4102
    }

    private var platformChannel: MethodChannel? = null
    private var pendingMicResult: MethodChannel.Result? = null
    private var speechRecognizer: SpeechRecognizer? = null
    private var fallMicActive = false
    private val mainHandler = Handler(Looper.getMainLooper())

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        platformChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL_NAME)
        platformChannel?.setMethodCallHandler { call, result ->
            when (call.method) {
                "getSdkInt" -> result.success(Build.VERSION.SDK_INT)
                "canDrawOverlays" -> result.success(
                    Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this),
                )
                "requestOverlayPermission" -> {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(this)) {
                        val intent = Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:$packageName"),
                        ).apply {
                            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(intent)
                    }
                    result.success(true)
                }
                "bringToFront" -> {
                    val allowed = Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(this)
                    if (allowed) {
                        val intent = Intent(this, MainActivity::class.java).apply {
                            addFlags(
                                Intent.FLAG_ACTIVITY_NEW_TASK or
                                    Intent.FLAG_ACTIVITY_REORDER_TO_FRONT or
                                    Intent.FLAG_ACTIVITY_SINGLE_TOP,
                            )
                        }
                        startActivity(intent)
                    }
                    result.success(allowed)
                }
                "launchVoiceAssistant" -> result.success(openAlexaOrAssistant())
                "requestMicPermission" -> handleMicPermissionRequest(result)
                "startFallVoiceListening" -> {
                    result.success(beginFallMicLoop())
                }
                "stopFallVoiceListening" -> {
                    haltFallMicLoop()
                    result.success(true)
                }
                "startForegroundService", "updateForegroundNotification" -> {
                    val title = call.argument<String>("title") ?: "NAVICANE Companion Active"
                    val body = call.argument<String>("body") ?: "Monitoring smart cane BLE & emergency readiness"
                    val svcIntent = Intent(this, NavicaneForegroundService::class.java).apply {
                        putExtra(NavicaneForegroundService.EXTRA_TITLE, title)
                        putExtra(NavicaneForegroundService.EXTRA_BODY, body)
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        startForegroundService(svcIntent)
                    } else {
                        startService(svcIntent)
                    }
                    result.success(true)
                }
                "stopForegroundService" -> {
                    stopService(Intent(this, NavicaneForegroundService::class.java))
                    result.success(true)
                }
                "setKeepScreenOn" -> {
                    val enabled = call.argument<Boolean>("enabled") ?: false
                    runOnUiThread {
                        if (enabled) {
                            window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
                                setTurnScreenOn(true)
                                setShowWhenLocked(true)
                            }
                        } else {
                            window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
                        }
                    }
                    result.success(true)
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun openAlexaOrAssistant(): Boolean {
        val candidates = listOfNotNull(
            Intent(Intent.ACTION_VOICE_COMMAND).setPackage(ALEXA_PACKAGE),
            Intent(Intent.ACTION_ASSIST).setPackage(ALEXA_PACKAGE),
            packageManager.getLaunchIntentForPackage(ALEXA_PACKAGE),
            Intent(Intent.ACTION_VOICE_COMMAND),
            Intent(Intent.ACTION_ASSIST),
        )
        for (intent in candidates) {
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            if (intent.resolveActivity(packageManager) != null) {
                return try {
                    startActivity(intent)
                    true
                } catch (_: Exception) {
                    false
                }
            }
        }
        return false
    }

    private fun hasRecordAudioPermission(): Boolean =
        ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED

    private fun handleMicPermissionRequest(result: MethodChannel.Result) {
        if (hasRecordAudioPermission()) {
            result.success(true)
            return
        }
        pendingMicResult?.success(false)
        pendingMicResult = result
        ActivityCompat.requestPermissions(
            this,
            arrayOf(Manifest.permission.RECORD_AUDIO),
            REQ_RECORD_AUDIO,
        )
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_RECORD_AUDIO) {
            val granted = grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED
            pendingMicResult?.success(granted)
            pendingMicResult = null
        }
    }

    private fun beginFallMicLoop(): Boolean {
        if (!hasRecordAudioPermission() || !SpeechRecognizer.isRecognitionAvailable(this)) {
            return false
        }
        fallMicActive = true
        mainHandler.post { startRecognizerSession() }
        return true
    }

    private fun haltFallMicLoop() {
        fallMicActive = false
        mainHandler.removeCallbacksAndMessages(null)
        mainHandler.post {
            speechRecognizer?.cancel()
            speechRecognizer?.destroy()
            speechRecognizer = null
        }
    }

    private fun scheduleMicRestart() {
        if (!fallMicActive) return
        mainHandler.postDelayed({
            if (fallMicActive) {
                startRecognizerSession()
            }
        }, 350L)
    }

    private fun startRecognizerSession() {
        if (!fallMicActive) return
        speechRecognizer?.destroy()
        speechRecognizer = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onReadyForSpeech(params: Bundle?) {}
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(rmsdB: Float) {}
                override fun onBufferReceived(buffer: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onEvent(eventType: Int, params: Bundle?) {}

                override fun onError(error: Int) {
                    if (error == SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS) {
                        fallMicActive = false
                        return
                    }
                    scheduleMicRestart()
                }

                override fun onPartialResults(partialResults: Bundle?) {
                    val matches = partialResults?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val text = matches?.firstOrNull()?.trim().orEmpty()
                    if (text.isNotEmpty()) {
                        platformChannel?.invokeMethod(
                            "onFallVoiceResult",
                            mapOf("text" to text, "final" to false),
                        )
                    }
                }

                override fun onResults(results: Bundle?) {
                    val matches = results?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)
                    val text = matches?.firstOrNull()?.trim().orEmpty()
                    if (text.isNotEmpty()) {
                        platformChannel?.invokeMethod(
                            "onFallVoiceResult",
                            mapOf("text" to text, "final" to true),
                        )
                    }
                    scheduleMicRestart()
                }
            })
        }

        val intent = Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH).apply {
            putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true)
            putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 3)
        }
        try {
            speechRecognizer?.startListening(intent)
        } catch (_: Exception) {
            scheduleMicRestart()
        }
    }

    override fun onDestroy() {
        haltFallMicLoop()
        super.onDestroy()
    }
}
