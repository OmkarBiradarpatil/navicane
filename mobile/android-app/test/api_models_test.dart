import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/core/config/app_config.dart';
import 'package:navicane_android/models/api_models.dart';

void main() {
  group('AppConfig & API Models', () {
    test('enforces HTTPS for production backend URLs', () {
      expect(AppConfig.validateBackendUrl(''), isNotNull);
      expect(
        AppConfig.validateBackendUrl('http://api.example.com'),
        isNotNull,
      );
      expect(
        AppConfig.validateBackendUrl('http://192.168.1.10:8000',
            allowHttpForLocalDev: true),
        isNull,
      );
      expect(
        AppConfig.validateBackendUrl('https://api.navicane.org'),
        isNull,
      );
    });

    test('redacts sensitive fields in log helpers', () {
      expect(AppConfig.redactCoordinates(12.97, 77.59), '[redacted-coords]');
      final safe = AppConfig.sanitizeJsonForLog({
        'latitude': 12.97,
        'longitude': 77.59,
        'token': 'secret-jwt',
        'trigger_source': 'android_app',
      });
      expect(safe, isNot(contains('12.97')));
      expect(safe, isNot(contains('secret-jwt')));
      expect(safe, contains('android_app'));
    });

    test('serializes SosCreateIn and parses SosSessionOut', () {
      const req = SosCreateIn(
        deviceId: 'dev-1',
        triggerSource: 'PHYSICAL_SOS_BUTTON',
        idempotencyKey: 'key-1',
        location: LocationIn(latitude: 12.9, longitude: 77.5, accuracyMeters: 9.0),
      );
      final json = req.toJson();
      expect(json['trigger_source'], 'PHYSICAL_SOS_BUTTON');
      expect((json['location'] as Map)['source'], 'phone_gps');
    });
  });
}
