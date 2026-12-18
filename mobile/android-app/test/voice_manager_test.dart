import 'package:flutter/foundation.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/models/api_models.dart';
import 'package:navicane_android/models/ble_models.dart';
import 'package:navicane_android/services/ble_telemetry_parser.dart';
import 'package:navicane_android/services/voice_manager.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeTtsEngine implements TtsEngineAdapter {
  final List<String> spoken = <String>[];
  final List<String> locales = <String>[];
  bool stopCalled = false;
  bool hindiAvailable = true;
  bool kannadaAvailable = true;
  VoidCallback? _onComplete;

  @override
  Future<bool> isLanguageAvailable(String locale) async {
    if (locale.startsWith('hi')) return hindiAvailable;
    if (locale.startsWith('kn')) return kannadaAvailable;
    return true;
  }

  @override
  void setCompletionHandler(VoidCallback onComplete) {
    _onComplete = onComplete;
  }

  @override
  Future<void> setLanguage(String locale) async {
    locales.add(locale);
  }

  @override
  Future<void> setSpeechRate(double rate) async {}

  @override
  Future<void> setVolume(double volume) async {}

  @override
  Future<void> speak(String text) async {
    spoken.add(text);
  }

  @override
  Future<void> stop() async {
    stopCalled = true;
  }

  void finishCurrent() {
    _onComplete?.call();
  }
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  test('VoiceManager speaks English, Hindi, and Kannada announcements', () async {
    final engine = _FakeTtsEngine();
    final voice = VoiceManager(engine: engine);
    await voice.initialize();

    expect(voice.language, VoiceLanguage.english);
    await voice.handleBleAlertEvent(
      const AlertEventFrame(
        version: 1,
        seq: 1,
        deviceTimestampMs: 1000,
        eventId: 'e1',
        event: 'CRITICAL_OBSTACLE',
        direction: 'FRONT',
        severity: 'CRITICAL',
        valid: true,
      ),
    );
    expect(engine.spoken.last, 'Obstacle very close ahead.');
    engine.finishCurrent();

    await voice.setLanguage(VoiceLanguage.hindi);
    await voice.handleBleAlertEvent(
      const AlertEventFrame(
        version: 1,
        seq: 2,
        deviceTimestampMs: 2000,
        eventId: 'e2',
        event: 'WALL_DETECTED',
        direction: 'LEFT',
        severity: 'INFO',
        valid: true,
      ),
    );
    expect(engine.spoken.last, 'आपकी बाईं ओर दीवार है।');
    engine.finishCurrent();

    await voice.setLanguage(VoiceLanguage.kannada);
    await voice.handleBleAlertEvent(
      const AlertEventFrame(
        version: 1,
        seq: 3,
        deviceTimestampMs: 3000,
        eventId: 'e3',
        event: 'WALL_ENDED',
        direction: 'RIGHT',
        severity: 'INFO',
        valid: true,
      ),
    );
    expect(engine.spoken.last, 'ನಿಮ್ಮ ಬಲಭಾಗದ ಗೋಡೆ ಮುಗಿದಿದೆ.');
  });

  test('VoiceManager interrupts wall speech for emergency SOS and speaks profile only when enabled', () async {
    final engine = _FakeTtsEngine();
    final voice = VoiceManager(engine: engine);
    await voice.initialize();

    await voice.handleBleAlertEvent(
      const AlertEventFrame(
        version: 1,
        seq: 10,
        deviceTimestampMs: 1000,
        eventId: 'wall-1',
        event: 'WALL_DETECTED',
        direction: 'RIGHT',
        severity: 'INFO',
        valid: true,
      ),
    );
    expect(voice.isSpeaking, isTrue);

    const profile = EmergencyProfile(
      fullName: 'Asha',
      bloodGroup: 'O+',
      primaryContactName: 'Meera',
      primaryContactPhone: '+91 9876543210',
    );

    // Without setting enabled, personal details are omitted
    await voice.announceSosActivated(profile: profile);
    expect(engine.stopCalled, isTrue);
    expect(engine.spoken.last.contains('Blood group O+'), isFalse);
    engine.finishCurrent();

    // With setting enabled, details are spoken
    await voice.setSpeakEmergencyDetails(true);
    await voice.announceSosActivated(
      profile: profile,
      locationStatusText: 'GPS acquired',
    );
    expect(engine.spoken.last, contains('Blood group O+'));
    expect(engine.spoken.last, contains('Meera'));
  });

  test('VoiceManager warns when Hindi/Kannada voice pack is missing', () async {
    final engine = _FakeTtsEngine()..kannadaAvailable = false;
    final voice = VoiceManager(engine: engine);
    await voice.initialize();
    await voice.setLanguage(VoiceLanguage.kannada);
    expect(voice.missingPackWarning, isNotNull);
    expect(voice.missingPackWarning, contains('Kannada'));
  });

  test('BleTelemetryParser parses ALERT_EVENT and ASSISTANT_EVENT', () {
    final alertRes = BleTelemetryParser.parseString(
      '{"v":1,"type":"ALERT_EVENT","seq":40,"ts":4000,"eventId":"a-1","event":"CRITICAL_OBSTACLE","dir":"FRONT","sev":"CRITICAL","valid":true}',
    );
    expect(alertRes.ok, isTrue);
    expect(alertRes.alertEvent?.event, 'CRITICAL_OBSTACLE');
    expect(alertRes.alertEvent?.direction, 'FRONT');

    final assistRes = BleTelemetryParser.parseString(
      '{"v":1,"type":"ASSISTANT_EVENT","seq":41,"ts":4100,"eventId":"ast-1","action":"VOICE_ASSISTANT"}',
    );
    expect(assistRes.ok, isTrue);
    expect(assistRes.assistantEvent?.eventId, 'ast-1');
    expect(assistRes.assistantEvent?.action, 'VOICE_ASSISTANT');
  });
}
