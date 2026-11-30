package com.navicane.mobile.emergency

import android.content.Context
import android.content.Intent
import android.net.Uri

object PlatformHandoffs {

    fun openWalkingNavigation(context: Context, lat: Double, lng: Double): Boolean {
        return try {
            val uri = Uri.parse("google.navigation:q=$lat,$lng&mode=w")
            val intent = Intent(Intent.ACTION_VIEW, uri).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    /**
     * Opens native Android dialer pre-filled with the selected contact number.
     * Never places a call silently without user interaction.
     */
    fun openDialer(context: Context, phoneNumber: String): Boolean {
        if (phoneNumber.isBlank()) return false
        return try {
            val intent = Intent(Intent.ACTION_DIAL, Uri.parse("tel:$phoneNumber")).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }

    fun openSystemVoiceAssistant(context: Context): Boolean {
        return try {
            val intent = Intent(Intent.ACTION_VOICE_COMMAND).apply {
                flags = Intent.FLAG_ACTIVITY_NEW_TASK
            }
            context.startActivity(intent)
            true
        } catch (_: Exception) {
            false
        }
    }
}
