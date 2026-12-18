import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/core/config/app_config.dart';

void main() {
  group('AppConfig.validateBackendUrl', () {
    test('allows HTTPS production endpoints', () {
      expect(
        AppConfig.validateBackendUrl('https://api.navicane.example'),
        isNull,
      );
    });

    test('allows private laptop IP over HTTP only when local testing is enabled', () {
      expect(
        AppConfig.validateBackendUrl(
          'http://192.168.1.25:8000',
          allowHttpForLocalDev: true,
        ),
        isNull,
      );
    });

    test('rejects public hosts over HTTP even when local testing is enabled', () {
      expect(
        AppConfig.validateBackendUrl(
          'http://203.0.113.10:8000',
          allowHttpForLocalDev: true,
        ),
        contains('private-network'),
      );
    });

    test('rejects private HTTP when local testing is disabled', () {
      expect(
        AppConfig.validateBackendUrl('http://192.168.1.25:8000'),
        contains('HTTPS'),
      );
    });

    test('allows loopback for local emulator development', () {
      expect(
        AppConfig.validateBackendUrl(
          'http://127.0.0.1:8000',
          allowHttpForLocalDev: true,
        ),
        isNull,
      );
    });
  });
}
