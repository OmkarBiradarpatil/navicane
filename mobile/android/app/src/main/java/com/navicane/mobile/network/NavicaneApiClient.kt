package com.navicane.mobile.network

import com.navicane.mobile.emergency.ActiveSosRecord
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class AuthSession(
    val accessToken: String,
    val refreshToken: String?,
    val userId: String,
    val email: String,
    val fullName: String,
    val role: String
)

data class SosDispatchResult(
    val success: Boolean,
    val sessionId: String?,
    val alreadyStopped: Boolean = false,
    val error: String? = null
)

/**
 * Production-grade HTTP API client for NAVICANE Android Companion App.
 * Connects native mobile events to Developer B's FastAPI backend (/api/v1/*).
 * Zero third-party dependencies (uses Android standard library java.net and org.json).
 */
class NavicaneApiClient(
    var baseUrl: String = "http://10.0.2.2:8000"
) {
    var session: AuthSession? = null
    var defaultDeviceId: String? = null

    private val isoDateFormat = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US).apply {
        timeZone = TimeZone.getTimeZone("UTC")
    }

    private fun openConnection(path: String, method: String, authBearer: Boolean = true): HttpURLConnection {
        val cleanBase = baseUrl.trimEnd('/')
        val url = URL("$cleanBase$path")
        val conn = url.openConnection() as HttpURLConnection
        conn.requestMethod = method
        conn.connectTimeout = 8_000
        conn.readTimeout = 8_000
        conn.setRequestProperty("Content-Type", "application/json")
        conn.setRequestProperty("Accept", "application/json")

        if (authBearer && session != null) {
            conn.setRequestProperty("Authorization", "Bearer ${session!!.accessToken}")
        }
        return conn
    }

    private fun postJson(conn: HttpURLConnection, json: JSONObject) {
        conn.doOutput = true
        OutputStreamWriter(conn.outputStream, "UTF-8").use { writer ->
            writer.write(json.toString())
            writer.flush()
        }
    }

    private fun readResponse(conn: HttpURLConnection): Pair<Int, String> {
        val code = conn.responseCode
        val stream = if (code in 200..299) conn.inputStream else conn.errorStream
        val text = stream?.let {
            BufferedReader(InputStreamReader(it, "UTF-8")).use { r -> r.readText() }
        } ?: ""
        return Pair(code, text)
    }

    /**
     * Authenticate user with FastAPI backend.
     */
    fun login(email: String, pass: String): Result<AuthSession> {
        return try {
            val conn = openConnection("/api/v1/auth/login", "POST", authBearer = false)
            val req = JSONObject().apply {
                put("email", email)
                put("password", pass)
            }
            postJson(conn, req)
            val (code, respText) = readResponse(conn)
            if (code in 200..299) {
                val root = JSONObject(respText)
                val token = root.getString("token")
                val refresh = if (root.isNull("refresh_token")) null else root.optString("refresh_token")
                val u = root.getJSONObject("user")
                val auth = AuthSession(
                    accessToken = token,
                    refreshToken = refresh,
                    userId = u.getString("id"),
                    email = u.getString("email"),
                    fullName = u.optString("full_name", ""),
                    role = u.optString("role", "user")
                )
                session = auth
                Result.success(auth)
            } else {
                Result.failure(Exception("Login failed (HTTP $code): $respText"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Pair hardware device identifier with owner account.
     */
    fun pairDevice(identifier: String, label: String = "Navicane Smart Stick"): Result<String> {
        return try {
            val conn = openConnection("/api/v1/devices/pair", "POST")
            val req = JSONObject().apply {
                put("device_identifier", identifier)
                put("label", label)
            }
            postJson(conn, req)
            val (code, respText) = readResponse(conn)
            if (code in 200..201) {
                val root = JSONObject(respText)
                val devId = root.getString("id")
                defaultDeviceId = devId
                Result.success(devId)
            } else {
                Result.failure(Exception("Device pair failed (HTTP $code): $respText"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Dispatch an emergency SOS event to the backend.
     * Enforces the explicit schema mapping:
     * - eventId -> idempotency_key
     * - triggerType -> trigger_source ("hardware_button")
     * - accuracyMeters -> accuracy_meters
     */
    fun createSos(record: ActiveSosRecord, deviceId: String? = defaultDeviceId): Result<SosDispatchResult> {
        return try {
            val conn = openConnection("/api/v1/sos", "POST")
            val req = JSONObject().apply {
                if (!deviceId.isNullOrBlank()) put("device_id", deviceId)
                put("trigger_source", "hardware_button")
                put("idempotency_key", record.eventId)

                if (record.latitude != null && record.longitude != null) {
                    val loc = JSONObject().apply {
                        put("latitude", record.latitude)
                        put("longitude", record.longitude)
                        put("accuracy_meters", 10.0) // default 10m accuracy estimate
                        put("captured_at", isoDateFormat.format(Date(record.receivedAtMs)))
                        put("source", "phone_gps")
                    }
                    put("location", loc)
                }
            }
            postJson(conn, req)
            val (code, respText) = readResponse(conn)
            if (code in 200..201) {
                val root = JSONObject(respText)
                val sess = root.getJSONObject("session")
                val sessId = sess.getString("id")
                Result.success(SosDispatchResult(success = true, sessionId = sessId))
            } else {
                Result.failure(Exception("SOS dispatch failed (HTTP $code): $respText"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Submit an ongoing location update for an active emergency session.
     */
    fun sendLocation(sessionId: String, lat: Double, lng: Double, accuracyMeters: Float? = null): Result<Boolean> {
        return try {
            val conn = openConnection("/api/v1/sos/$sessionId/locations", "POST")
            val req = JSONObject().apply {
                put("latitude", lat)
                put("longitude", lng)
                if (accuracyMeters != null) put("accuracy_meters", accuracyMeters.toDouble())
                put("captured_at", isoDateFormat.format(Date()))
                put("source", "phone_gps")
            }
            postJson(conn, req)
            val (code, respText) = readResponse(conn)
            if (code in 200..200) {
                Result.success(true)
            } else if (code == 409) {
                // Sharing already stopped on backend
                Result.success(false)
            } else {
                Result.failure(Exception("Location send failed (HTTP $code): $respText"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Stop active emergency location sharing.
     */
    fun stopSos(sessionId: String, reason: String = "User arrived safely"): Result<Boolean> {
        return try {
            val conn = openConnection("/api/v1/sos/$sessionId/stop", "POST")
            val req = JSONObject().apply {
                put("reason", reason)
            }
            postJson(conn, req)
            val (code, respText) = readResponse(conn)
            if (code in 200..200) {
                Result.success(true)
            } else {
                Result.failure(Exception("Stop SOS failed (HTTP $code): $respText"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }

    /**
     * Ingest a telemetry event frame on POST /api/v1/devices/{device_id}/events.
     */
    fun sendDeviceEvent(deviceId: String, payload: JSONObject): Result<Boolean> {
        return try {
            val conn = openConnection("/api/v1/devices/$deviceId/events", "POST")
            postJson(conn, payload)
            val (code, respText) = readResponse(conn)
            if (code in 200..200) {
                Result.success(true)
            } else {
                Result.failure(Exception("Device event send failed (HTTP $code): $respText"))
            }
        } catch (e: Exception) {
            Result.failure(e)
        }
    }
}
