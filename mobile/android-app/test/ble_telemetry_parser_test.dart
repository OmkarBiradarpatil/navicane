import 'dart:convert';
import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/models/ble_models.dart';
import 'package:navicane_android/services/ble_telemetry_parser.dart';

void main() {
  group('BleTelemetryParser', () {
    test('parses valid SENSOR_TELEMETRY with null cm for OOR', () {
      const payload =
          '{"v":1,"type":"SENSOR_TELEMETRY","seq":42,"ts":1050,"s":['
          '{"id":"F","cm":115,"q":"OK","h":"OK","t":1000},'
          '{"id":"L","cm":null,"q":"OOR","h":"OK","t":1010},'
          '{"id":"R","cm":85,"q":"OK","h":"OK","t":1020},'
          '{"id":"D","cm":null,"q":"TO","h":"DEG","t":1030}]}';

      final res = BleTelemetryParser.parseBytes(utf8.encode(payload));
      expect(res.ok, isTrue);
      expect(res.type, 'SENSOR_TELEMETRY');
      expect(res.seq, 42);
      expect(res.telemetry, isNotNull);
      expect(res.telemetry!.sensors[SensorChannel.front]!.distanceCm, 115.0);
      expect(res.telemetry!.sensors[SensorChannel.left]!.distanceCm, isNull);
      expect(res.telemetry!.sensors[SensorChannel.left]!.quality, 'OOR');
      expect(res.telemetry!.sensors[SensorChannel.downward]!.health, 'DEG');
    });

    test('parses SOS_EVENT and DEVICE_STATUS and FALL_CONFIRMATION_REQUIRED', () {
      const sosJson =
          '{"v":1,"type":"SOS_EVENT","seq":101,"ts":5000,"src":"PHYSICAL_SOS_BUTTON","eventId":"esp32-sos-101"}';
      final sosRes = BleTelemetryParser.parseString(sosJson);
      expect(sosRes.ok, isTrue);
      expect(sosRes.sosEvent?.eventId, 'esp32-sos-101');
      expect(sosRes.sosEvent?.triggerSource, 'PHYSICAL_SOS_BUTTON');

      const statusJson =
          '{"v":1,"type":"DEVICE_STATUS","seq":102,"ts":5100,"ok":4,"deg":0,"fw":"0.4.0-arduino","mpu":true,"tilt":12.5,"fall":0}';
      final statusRes = BleTelemetryParser.parseString(statusJson);
      expect(statusRes.ok, isTrue);
      expect(statusRes.deviceStatus?.firmwareVersion, '0.4.0-arduino');
      expect(statusRes.deviceStatus?.healthyCount, 4);
      expect(statusRes.deviceStatus?.mpuAvailable, isTrue);

      const fallJson =
          '{"v":1,"type":"FALL_CONFIRMATION_REQUIRED","seq":103,"ts":5200,"eventId":"fall-103","timeoutSec":15}';
      final fallRes = BleTelemetryParser.parseString(fallJson);
      expect(fallRes.ok, isTrue);
      expect(fallRes.fallConfirmation?.timeoutSeconds, 15);
    });

    test('rejects malformed JSON, invalid UTF-8, wrong version, and oversized payload', () {
      expect(BleTelemetryParser.parseString('{bad').ok, isFalse);
      expect(BleTelemetryParser.parseBytes([0xFF, 0xFE]).ok, isFalse);
      expect(
        BleTelemetryParser.parseString('{"v":2,"type":"SOS_EVENT","seq":1,"ts":1}').ok,
        isFalse,
      );
      expect(
        BleTelemetryParser.parseBytes(List<int>.filled(300, 65)).errorCode,
        'PAYLOAD_TOO_LARGE',
      );
    });

    test('SequenceTracker and SosEventDeduplicator reject duplicates', () {
      final tracker = SequenceTracker();
      expect(tracker.accept(1), isTrue);
      expect(tracker.accept(1), isFalse);
      expect(tracker.accept(0), isFalse);
      expect(tracker.accept(2), isTrue);

      final dedup = SosEventDeduplicator();
      const first = SosEventFrame(
        version: 1,
        seq: 10,
        deviceTimestampMs: 100,
        eventId: 'ev-1',
        triggerSource: 'PHYSICAL_SOS_BUTTON',
      );
      const replaySameId = SosEventFrame(
        version: 1,
        seq: 11,
        deviceTimestampMs: 200,
        eventId: 'ev-1',
        triggerSource: 'PHYSICAL_SOS_BUTTON',
      );
      expect(dedup.shouldProcess(first), isTrue);
      expect(dedup.shouldProcess(first), isFalse);
      expect(dedup.shouldProcess(replaySameId), isFalse);
    });
  });
}
