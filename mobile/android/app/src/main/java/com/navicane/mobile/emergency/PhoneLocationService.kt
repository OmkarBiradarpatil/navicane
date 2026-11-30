package com.navicane.mobile.emergency

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.pm.PackageManager
import android.location.Location
import android.location.LocationManager
import androidx.core.content.ContextCompat

data class PhoneLocationResult(
    val available: Boolean,
    val latitude: Double?,
    val longitude: Double?,
    val accuracyMeters: Float?,
    val capturedAtMs: Long,
    val stale: Boolean,
    val reason: String
)

class PhoneLocationService(private val context: Context) {

    fun hasLocationPermission(): Boolean {
        val fine = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
        val coarse = ContextCompat.checkSelfPermission(context, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
        return fine || coarse
    }

    @SuppressLint("MissingPermission")
    fun getBestAvailableLocation(nowMs: Long = System.currentTimeMillis(), maxStaleAgeMs: Long = 120_000L): PhoneLocationResult {
        if (!hasLocationPermission()) {
            return PhoneLocationResult(false, null, null, null, nowMs, true, "LOCATION_PERMISSION_DENIED")
        }

        val lm = context.getSystemService(Context.LOCATION_SERVICE) as? LocationManager
            ?: return PhoneLocationResult(false, null, null, null, nowMs, true, "LOCATION_SERVICE_UNAVAILABLE")

        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER)
        var best: Location? = null
        for (p in providers) {
            val loc = try { lm.getLastKnownLocation(p) } catch (_: Exception) { null }
            if (loc != null && (best == null || loc.time > best.time)) {
                best = loc
            }
        }

        if (best == null) {
            return PhoneLocationResult(false, null, null, null, nowMs, true, "GPS_FIX_UNAVAILABLE")
        }

        val age = nowMs - best.time
        return PhoneLocationResult(
            available = true,
            latitude = best.latitude,
            longitude = best.longitude,
            accuracyMeters = best.accuracy,
            capturedAtMs = best.time,
            stale = age > maxStaleAgeMs,
            reason = if (age > maxStaleAgeMs) "STALE_LAST_KNOWN" else "FRESH_FIX"
        )
    }
}
