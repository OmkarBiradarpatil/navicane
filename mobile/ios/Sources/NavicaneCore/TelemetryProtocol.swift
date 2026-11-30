import Foundation
import CoreBluetooth

public enum NavicaneBleUuids {
    public static let service        = CBUUID(string: "0000FE60-6E61-7669-6361-6E6500000000")
    public static let telemetryChar  = CBUUID(string: "0000FE61-6E61-7669-6361-6E6500000000")
    public static let controlChar    = CBUUID(string: "0000FE62-6E61-7669-6361-6E6500000000")
    public static let statusChar     = CBUUID(string: "0000FE63-6E61-7669-6361-6E6500000000")
    public static let sosEventChar   = CBUUID(string: "0000FE64-6E61-7669-6361-6E6500000000")
    public static let buttonChar     = CBUUID(string: "0000FE65-6E61-7669-6361-6E6500000000")
}

public enum BleConnectionState: String {
    case bluetoothUnavailable = "BLUETOOTH_UNAVAILABLE"
    case permissionRequired   = "PERMISSION_REQUIRED"
    case scanning             = "SCANNING"
    case deviceFound          = "DEVICE_FOUND"
    case connecting           = "CONNECTING"
    case discoveringServices  = "DISCOVERING_SERVICES"
    case connected            = "CONNECTED"
    case disconnected         = "DISCONNECTED"
    case reconnecting         = "RECONNECTING"
    case connectionFailed     = "CONNECTION_FAILED"
}

public struct SensorObservationItem: Codable {
    public let id: String
    public let cm: Double?
    public let q: String
    public let h: String
    public let t: UInt64
}

public struct SensorTelemetryPayload: Codable {
    public let v: Int
    public let type: String
    public let seq: UInt64
    public let ts: UInt64
    public let s: [SensorObservationItem]
}

public struct SosEventPayload: Codable {
    public let v: Int
    public let type: String
    public let seq: UInt64
    public let ts: UInt64
    public let eventId: String?
}

public final class SequenceTracker {
    private var lastSeq: Int64 = -1

    public init() {}

    public func accept(_ seq: UInt64) -> Bool {
        let signed = Int64(seq)
        if signed <= lastSeq { return false }
        lastSeq = signed
        return true
    }

    public func reset() {
        lastSeq = -1
    }
}

public enum TelemetryParseResult {
    case telemetry(SensorTelemetryPayload)
    case sos(SosEventPayload)
    case invalid(String)
}

public enum TelemetryParser {
    public static let protocolVersion = 1

    public static func parse(data: Data) -> TelemetryParseResult {
        guard let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let v = obj["v"] as? Int, v == protocolVersion,
              let type = obj["type"] as? String else {
            return .invalid("INVALID_FRAME_OR_VERSION")
        }

        let decoder = JSONDecoder()
        switch type {
        case "SENSOR_TELEMETRY":
            guard let frame = try? decoder.decode(SensorTelemetryPayload.self, from: data) else {
                return .invalid("MALFORMED_SENSOR_TELEMETRY")
            }
            if frame.s.contains(where: { ($0.cm ?? 0) < 0 }) {
                return .invalid("NEGATIVE_DISTANCE")
            }
            return .telemetry(frame)
        case "SOS_EVENT":
            guard let frame = try? decoder.decode(SosEventPayload.self, from: data) else {
                return .invalid("MALFORMED_SOS_EVENT")
            }
            return .sos(frame)
        default:
            return .invalid("UNHANDLED_TYPE:\(type)")
        }
    }
}
