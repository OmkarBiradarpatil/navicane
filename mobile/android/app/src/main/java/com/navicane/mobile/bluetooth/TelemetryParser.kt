package com.navicane.mobile.bluetooth

import org.json.JSONObject

sealed class ParseResult {
    data class Telemetry(val frame: SensorTelemetryFrame) : ParseResult()
    data class Environment(val frame: EnvironmentStateFrame) : ParseResult()
    data class Alert(val frame: AlertStateFrame) : ParseResult()
    data class Sos(val frame: SosEventFrame) : ParseResult()
    data class Invalid(val reason: String) : ParseResult()
}

object TelemetryParser {
    const val PROTOCOL_VERSION = 1
    private val VALID_QUALITIES = setOf("OK", "OOR", "TO", "FLT", "UNINIT")
    private val VALID_HEALTH = setOf("OK", "DEG")

    fun parse(rawBytes: ByteArray): ParseResult {
        val text = try {
            rawBytes.toString(Charsets.UTF_8)
        } catch (_: Exception) {
            return ParseResult.Invalid("UTF8_DECODE_ERROR")
        }
        return parse(text)
    }

    fun parse(jsonText: String): ParseResult {
        val root = try {
            JSONObject(jsonText)
        } catch (_: Exception) {
            return ParseResult.Invalid("MALFORMED_JSON")
        }

        val version = root.optInt("v", -1)
        if (version != PROTOCOL_VERSION) {
            return ParseResult.Invalid("UNSUPPORTED_VERSION:$version")
        }

        val type = root.optString("type", "")
        val seq = root.optLong("seq", -1L)
        val ts = root.optLong("ts", -1L)
        if (seq < 0L || ts < 0L) {
            return ParseResult.Invalid("INVALID_SEQ_OR_TS")
        }

        return when (type) {
            "SENSOR_TELEMETRY" -> parseTelemetry(root, version, seq, ts)
            "ENVIRONMENT_STATE" -> parseEnvironment(root, version, seq, ts)
            "ALERT_STATE" -> parseAlert(root, version, seq, ts)
            "SOS_EVENT" -> parseSos(root, version, seq, ts)
            else -> ParseResult.Invalid("UNKNOWN_MESSAGE_TYPE:$type")
        }
    }

    private fun parseTelemetry(root: JSONObject, v: Int, seq: Long, ts: Long): ParseResult {
        val arr = root.optJSONArray("s") ?: return ParseResult.Invalid("MISSING_SENSOR_ARRAY")
        val map = mutableMapOf<SensorChannel, SensorObservation>()
        for (i in 0 until arr.length()) {
            val item = arr.optJSONObject(i) ?: return ParseResult.Invalid("INVALID_SENSOR_ITEM")
            val ch = SensorChannel.fromWireId(item.optString("id", ""))
                ?: return ParseResult.Invalid("UNKNOWN_SENSOR_ID")
            val cm: Double? = if (item.isNull("cm")) null else {
                val raw = item.optDouble("cm", Double.NaN)
                if (raw.isNaN() || raw.isInfinite() || raw < 0.0) {
                    return ParseResult.Invalid("INVALID_DISTANCE")
                }
                raw
            }
            val q = item.optString("q", "")
            val h = item.optString("h", "")
            val t = item.optLong("t", -1L)
            if (q !in VALID_QUALITIES || h !in VALID_HEALTH || t < 0L) {
                return ParseResult.Invalid("INVALID_OBSERVATION_METADATA")
            }
            map[ch] = SensorObservation(ch, cm, q, h, t)
        }
        return ParseResult.Telemetry(SensorTelemetryFrame(v, seq, ts, map))
    }

    private fun parseEnvironment(root: JSONObject, v: Int, seq: Long, ts: Long): ParseResult {
        val state = root.optString("state", "")
        if (state.isEmpty()) return ParseResult.Invalid("MISSING_ENV_STATE")
        return ParseResult.Environment(
            EnvironmentStateFrame(
                version = v,
                seq = seq,
                deviceTimestampMs = ts,
                state = state,
                qualityScore = root.optInt("q", 0),
                leftWallState = root.optString("lw", "UNKNOWN"),
                rightWallState = root.optString("rw", "UNKNOWN")
            )
        )
    }

    private fun parseAlert(root: JSONObject, v: Int, seq: Long, ts: Long): ParseResult {
        return ParseResult.Alert(
            AlertStateFrame(
                version = v,
                seq = seq,
                deviceTimestampMs = ts,
                alertId = root.optLong("id", 0L),
                categoryCode = root.optInt("cat", 0),
                priority = root.optInt("prio", 6),
                sourceCode = root.optInt("src", 0),
                lifecycleCode = root.optInt("life", 0)
            )
        )
    }

    private fun parseSos(root: JSONObject, v: Int, seq: Long, ts: Long): ParseResult {
        val eventId = root.optString("eventId", "sos-$seq-$ts")
        if (eventId.isEmpty()) return ParseResult.Invalid("MISSING_SOS_EVENT_ID")
        return ParseResult.Sos(SosEventFrame(v, seq, ts, eventId))
    }
}
