enum BleConnectionStatus {
  bluetoothUnavailable,
  bluetoothDisabled,
  permissionRequired,
  idle,
  scanning,
  discovered,
  connecting,
  discoveringServices,
  notificationsSubscribed,
  connected,
  liveTelemetry,
  reconnecting,
  disconnected,
  failed,
}

enum SensorChannel {
  front('F', 'Front'),
  left('L', 'Left'),
  right('R', 'Right'),
  downward('D', 'Downward');

  const SensorChannel(this.wireId, this.label);
  final String wireId;
  final String label;

  static SensorChannel? fromWireId(String? id) {
    switch (id) {
      case 'F':
        return SensorChannel.front;
      case 'L':
        return SensorChannel.left;
      case 'R':
        return SensorChannel.right;
      case 'D':
        return SensorChannel.downward;
      default:
        return null;
    }
  }
}

class DiscoveredBleDevice {
  const DiscoveredBleDevice({
    required this.id,
    required this.name,
    required this.rssi,
    required this.advertisesNavicaneService,
  });

  final String id;
  final String name;
  final int rssi;
  final bool advertisesNavicaneService;
}

class SensorObservation {
  const SensorObservation({
    required this.channel,
    required this.distanceCm,
    required this.quality,
    required this.health,
    required this.timestampMs,
  });

  final SensorChannel channel;
  final double? distanceCm;
  final String quality;
  final String health;
  final int timestampMs;

  Map<String, dynamic> toBackendItem() => {
        'id': channel.wireId,
        'cm': distanceCm,
        'q': quality,
        'h': health,
        't': timestampMs,
      };
}

class SensorTelemetryFrame {
  const SensorTelemetryFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.sensors,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final Map<SensorChannel, SensorObservation> sensors;
}

class EnvironmentStateFrame {
  const EnvironmentStateFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.state,
    required this.qualityScore,
    required this.leftWallState,
    required this.rightWallState,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final String state;
  final int qualityScore;
  final String leftWallState;
  final String rightWallState;
}

class DeviceStatusFrame {
  const DeviceStatusFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.healthyCount,
    required this.degradedCount,
    required this.firmwareVersion,
    this.mpuAvailable,
    this.tiltDegrees,
    this.fallActive,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final int healthyCount;
  final int degradedCount;
  final String firmwareVersion;
  final bool? mpuAvailable;
  final double? tiltDegrees;
  final bool? fallActive;
}

class SosEventFrame {
  const SosEventFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.eventId,
    required this.triggerSource,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final String eventId;
  final String triggerSource;
}

class ButtonEventFrame {
  const ButtonEventFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.eventName,
    this.command,
    this.eventId,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final String eventName;
  final String? command;
  final String? eventId;
}

class FallConfirmationFrame {
  const FallConfirmationFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.eventId,
    required this.timeoutSeconds,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final String eventId;
  final int timeoutSeconds;
}

class AlertEventFrame {
  const AlertEventFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.eventId,
    required this.event,
    required this.direction,
    required this.severity,
    required this.valid,
    this.confidence,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final String eventId;
  final String event;
  final String direction;
  final String severity;
  final bool valid;
  final int? confidence;
}

class AssistantEventFrame {
  const AssistantEventFrame({
    required this.version,
    required this.seq,
    required this.deviceTimestampMs,
    required this.eventId,
    required this.action,
  });

  final int version;
  final int seq;
  final int deviceTimestampMs;
  final String eventId;
  final String action;
}

class BleParseResult {
  const BleParseResult.success({
    required this.type,
    required this.seq,
    required this.deviceTimestampMs,
    required this.rawPayload,
    this.telemetry,
    this.environment,
    this.deviceStatus,
    this.sosEvent,
    this.buttonEvent,
    this.fallConfirmation,
    this.alertEvent,
    this.assistantEvent,
  })  : ok = true,
        errorCode = null;

  const BleParseResult.failure(this.errorCode)
      : ok = false,
        type = null,
        seq = null,
        deviceTimestampMs = null,
        rawPayload = null,
        telemetry = null,
        environment = null,
        deviceStatus = null,
        sosEvent = null,
        buttonEvent = null,
        fallConfirmation = null,
        alertEvent = null,
        assistantEvent = null;

  final bool ok;
  final String? errorCode;
  final String? type;
  final int? seq;
  final int? deviceTimestampMs;
  final Map<String, dynamic>? rawPayload;
  final SensorTelemetryFrame? telemetry;
  final EnvironmentStateFrame? environment;
  final DeviceStatusFrame? deviceStatus;
  final SosEventFrame? sosEvent;
  final ButtonEventFrame? buttonEvent;
  final FallConfirmationFrame? fallConfirmation;
  final AlertEventFrame? alertEvent;
  final AssistantEventFrame? assistantEvent;
}
