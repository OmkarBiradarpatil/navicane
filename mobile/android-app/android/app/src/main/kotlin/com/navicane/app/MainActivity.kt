package com.navicane.app

import android.content.Intent
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "com.navicane.app/platform")
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "getSdkInt" -> result.success(Build.VERSION.SDK_INT)
                    "launchVoiceAssistant" -> {
                        val intent = Intent(Intent.ACTION_VOICE_COMMAND).apply {
                            flags = Intent.FLAG_ACTIVITY_NEW_TASK
                        }
                        val resolved = intent.resolveActivity(packageManager)
                        if (resolved != null) {
                            startActivity(intent)
                            result.success(true)
                        } else {
                            result.success(false)
                        }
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
                    else -> result.notImplemented()
                }
            }
    }
}
