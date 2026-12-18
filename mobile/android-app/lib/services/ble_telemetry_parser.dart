import 'dart:convert';
import '../core/config/app_config.dart';
import '../models/ble_models.dart';

class SequenceTracker {
  int _lastSeq = -1;

  int get lastSeq => _lastSeq;

  bool accept(int seq) {
    if (seq < 0) return false;
    if (seq <= _lastSeq) return false;
    _lastSeq = seq;
    return true;
  }

  void reset() {
    _lastSeq = -1;
  }
}

class SosEventDeduplicator {
  final Set<String> _seenEventIds = <String>{};
  int _lastSosSeq = -1;

  bool shouldProcess(SosEventFrame event) {
    if (event.seq <= _lastSosSeq) {
      return false;
    }
    if (event.eventId.isNotEmpty && _seenEventIds.contains(event.eventId)) {
      return false;
    }
    _lastSosSeq = event.seq;
    if (event.eventId.isNotEmpty) {
      _seenEventIds.add(event.eventId);
    }
    return true;
  }

  void reset() {
    _seenEventIds.clear();
    _lastSosSeq = -1;
  }
}

class BleTelemetryParser {
  BleTelemetryParser._();

  static const Set<String> _validQualities = {'OK', 'OOR', 'TO', 'FLT', 'UNINIT'};
  static const Set<String> _validHealth = {'OK', 'DEG'};
  static const Set<String> _knownTypes = {
    'SENSOR_TELEMETRY',
    'ENVIRONMENT_STATE',
    'ALERT_STATE',
    'ALERT_EVENT',
    'FEEDBACK_STATUS',
    'ACTUATOR_STATUS',
    'DEVICE_STATUS',
    'BUTTON_EVENT',
    'FALL_CONFIRMATION_REQUIRED',
    'SOS_EVENT',
    'ASSISTANT_EVENT',
    'DEVICE_CONTROL',
  };

  static BleParseResult parseBytes(List<int> bytes) {
    if (bytes.isEmpty) {
      return const BleParseResult.failure('EMPTY_PAYLOAD');
    }
    if (bytes.length > AppConfig.bleMaxPayloadBytes) {
      return const BleParseResult.failure('PAYLOAD_TOO_LARGE');
    }
    String text;
    try {
      text = utf8.decode(bytes, allowMalformed: false);
    } on FormatException {
      return const BleParseResult.failure('UTF8_DECODE_ERROR');
    }
    return parseString(text);
  }

  static BleParseResult parseString(String text) {
    dynamic decoded;
    try {
      decoded = jsonDecode(text);
    } on FormatException {
      return const BleParseResult.failure('MALFORMED_JSON');
    }

    if (decoded is! Map<String, dynamic>) {
      return const BleParseResult.failure('INVALID_FRAME_OBJECT');
    }

    final version = decoded['v'];
    if (version is! int || version != AppConfig.bleProtocolVersion) {
      return BleParseResult.failure('UNSUPPORTED_VERSION:$version');
    }

    final type = decoded['type'];
    if (type is! String || !_knownTypes.contains(type)) {
      return BleParseResult.failure('UNKNOWN_MESSAGE_TYPE:$type');
    }

    final seq = decoded['seq'];
    if (seq is! int || seq < 0) {
      return const BleParseResult.failure('INVALID_SEQUENCE_NUMBER');
    }

    final ts = decoded['ts'];
    if (ts is! num || !ts.isFinite || ts < 0) {
      return const BleParseResult.failure('INVALID_TIMESTAMP');
    }
    final tsInt = ts.toInt();

    switch (type) {
      case 'SENSOR_TELEMETRY':
        return _parseSensorTelemetry(decoded, seq, tsInt);
      case 'ENVIRONMENT_STATE':
        return _parseEnvironmentState(decoded, seq, tsInt);
      case 'DEVICE_STATUS':
        return _parseDeviceStatus(decoded, seq, tsInt);
      case 'SOS_EVENT':
        return _parseSosEvent(decoded, seq, tsInt);
      case 'BUTTON_EVENT':
        return _parseButtonEvent(decoded, seq, tsInt);
      case 'FALL_CONFIRMATION_REQUIRED':
        return _parseFallConfirmation(decoded, seq, tsInt);
      case 'ALERT_EVENT':
        return _parseAlertEvent(decoded, seq, tsInt);
      case 'ASSISTANT_EVENT':
        return _parseAssistantEvent(decoded, seq, tsInt);
      default:
        return BleParseResult.success(
          type: type,
          seq: seq,
          deviceTimestampMs: tsInt,
          rawPayload: decoded,
        );
    }
  }

  static BleParseResult _parseSensorTelemetry(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    final sList = json['s'];
    if (sList is! List) {
      return const BleParseResult.failure('MISSING_SENSOR_ARRAY');
    }
    final sensors = <SensorChannel, SensorObservation>{};
    for (final entry in sList) {
      if (entry is! Map<String, dynamic>) {
        return const BleParseResult.failure('INVALID_SENSOR_ENTRY');
      }
      final id = entry['id'];
      final channel = SensorChannel.fromWireId(id is String ? id : null);
      if (channel == null) {
        return BleParseResult.failure('UNKNOWN_SENSOR_ID:$id');
      }
      final cmRaw = entry['cm'];
      if (cmRaw != null && (cmRaw is! num || !cmRaw.isFinite || cmRaw < 0)) {
        return BleParseResult.failure('INVALID_DISTANCE:${channel.name}');
      }
      final q = entry['q'];
      if (q is! String || !_validQualities.contains(q)) {
        return BleParseResult.failure('INVALID_QUALITY:$q');
      }
      final h = entry['h'];
      if (h is! String || !_validHealth.contains(h)) {
        return BleParseResult.failure('INVALID_HEALTH:$h');
      }
      final obsTs = entry['t'];
      if (obsTs is! num || !obsTs.isFinite || obsTs < 0) {
        return BleParseResult.failure('INVALID_SENSOR_TIMESTAMP:${channel.name}');
      }
      sensors[channel] = SensorObservation(
        channel: channel,
        distanceCm: cmRaw?.toDouble(),
        quality: q,
        health: h,
        timestampMs: obsTs.toInt(),
      );
    }

    return BleParseResult.success(
      type: 'SENSOR_TELEMETRY',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      telemetry: SensorTelemetryFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        sensors: sensors,
      ),
    );
  }

  static BleParseResult _parseEnvironmentState(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    return BleParseResult.success(
      type: 'ENVIRONMENT_STATE',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      environment: EnvironmentStateFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        state: (json['state'] as String?) ?? 'UNKNOWN',
        qualityScore: (json['q'] as num?)?.toInt() ?? 0,
        leftWallState: (json['lw'] as String?) ?? 'UNKNOWN',
        rightWallState: (json['rw'] as String?) ?? 'UNKNOWN',
      ),
    );
  }

  static BleParseResult _parseDeviceStatus(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    return BleParseResult.success(
      type: 'DEVICE_STATUS',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      deviceStatus: DeviceStatusFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        healthyCount: (json['ok'] as num?)?.toInt() ?? 0,
        degradedCount: (json['deg'] as num?)?.toInt() ?? 0,
        firmwareVersion: (json['fw'] as String?) ?? 'unknown',
        mpuAvailable: json['mpu'] as bool?,
        tiltDegrees: (json['tilt'] as num?)?.toDouble(),
        fallActive: json['fall'] is num ? (json['fall'] as num) != 0 : null,
      ),
    );
  }

  static BleParseResult _parseSosEvent(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    final eventId = (json['eventId'] as String?) ??
        (json['event_id'] as String?) ??
        'esp32-sos-$seq-$ts';
    final src = (json['src'] as String?) ?? 'esp32_ble';
    return BleParseResult.success(
      type: 'SOS_EVENT',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      sosEvent: SosEventFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        eventId: eventId,
        triggerSource: src,
      ),
    );
  }

  static BleParseResult _parseButtonEvent(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    return BleParseResult.success(
      type: 'BUTTON_EVENT',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      buttonEvent: ButtonEventFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        eventName: (json['event'] as String?) ?? 'BUTTON_EVENT',
        command: json['cmd'] as String?,
        eventId: json['eventId'] as String?,
      ),
    );
  }

  static BleParseResult _parseFallConfirmation(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    final eventId = (json['eventId'] as String?) ?? 'fall-$seq-$ts';
    final timeoutSec = (json['timeoutSec'] as num?)?.toInt() ?? 15;
    return BleParseResult.success(
      type: 'FALL_CONFIRMATION_REQUIRED',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      fallConfirmation: FallConfirmationFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        eventId: eventId,
        timeoutSeconds: timeoutSec,
      ),
    );
  }

  static BleParseResult _parseAlertEvent(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    final eventId = (json['eventId'] as String?) ??
        (json['event_id'] as String?) ??
        'alert-$seq-$ts';
    return BleParseResult.success(
      type: 'ALERT_EVENT',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      alertEvent: AlertEventFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        eventId: eventId,
        event: (json['event'] as String?) ?? 'UNKNOWN',
        direction: (json['dir'] as String?) ?? 'NONE',
        severity: (json['sev'] as String?) ?? 'INFO',
        valid: (json['valid'] as bool?) ?? true,
        confidence: (json['conf'] as num?)?.toInt(),
      ),
    );
  }

  static BleParseResult _parseAssistantEvent(
    Map<String, dynamic> json,
    int seq,
    int ts,
  ) {
    final eventId = (json['eventId'] as String?) ??
        (json['event_id'] as String?) ??
        'assist-$seq-$ts';
    final action = (json['action'] as String?) ??
        (json['event'] as String?) ??
        'VOICE_ASSISTANT';
    return BleParseResult.success(
      type: 'ASSISTANT_EVENT',
      seq: seq,
      deviceTimestampMs: ts,
      rawPayload: json,
      assistantEvent: AssistantEventFrame(
        version: AppConfig.bleProtocolVersion,
        seq: seq,
        deviceTimestampMs: ts,
        eventId: eventId,
        action: action,
      ),
    );
  }

  static List<int> encodeDeviceControlCommand({
    required String command,
    required int seq,
    required int tsMs,
    String? eventId,
  }) {
    final payload = <String, dynamic>{
      'v': AppConfig.bleProtocolVersion,
      'type': 'DEVICE_CONTROL',
      'cmd': command,
      'seq': seq,
      'ts': tsMs,
      if (eventId != null) 'eventId': eventId,
    };
    return utf8.encode(jsonEncode(payload));
  }
}
