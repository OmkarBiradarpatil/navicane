import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/core/theme/navicane_theme.dart';
import 'package:navicane_android/features/bluetooth/ble_diagnostics_screen.dart';
import 'package:navicane_android/features/caregivers/caregivers_screen.dart';
import 'package:navicane_android/features/dashboard/home_dashboard_screen.dart';
import 'package:navicane_android/features/emergency/emergency_sos_screen.dart';
import 'package:navicane_android/features/onboarding/onboarding_screen.dart';
import 'package:navicane_android/features/permissions/permissions_screen.dart';
import 'package:navicane_android/features/settings/emergency_profile_screen.dart';
import 'package:navicane_android/features/settings/settings_screen.dart';
import 'package:navicane_android/features/setup/device_setup_screen.dart';
import 'package:navicane_android/services/api_client.dart';
import 'package:navicane_android/services/ble_service.dart';
import 'package:navicane_android/services/location_service.dart';
import 'package:navicane_android/services/permission_service.dart';
import 'package:navicane_android/services/sos_coordinator.dart';
import 'package:navicane_android/services/voice_manager.dart';
import 'package:permission_handler/permission_handler.dart';
import 'package:provider/provider.dart';

class _TestPermAdapter implements PermissionPlatformAdapter {
  @override
  Future<int> getAndroidSdkInt() async => 34;

  @override
  Future<PermissionStatus> status(Permission permission) async =>
      PermissionStatus.denied;

  @override
  Future<Map<Permission, PermissionStatus>> request(
          List<Permission> permissions) async =>
      {for (final p in permissions) p: PermissionStatus.denied};

  @override
  Future<bool> openSettings() async => true;
}

class _TestTtsEngine implements TtsEngineAdapter {
  @override
  Future<bool> isLanguageAvailable(String locale) async => true;

  @override
  void setCompletionHandler(VoidCallback onComplete) {}

  @override
  Future<void> setLanguage(String locale) async {}

  @override
  Future<void> setSpeechRate(double rate) async {}

  @override
  Future<void> setVolume(double volume) async {}

  @override
  Future<void> speak(String text) async {}

  @override
  Future<void> stop() async {}
}

Widget _wrapWithProviders(
  Widget child, {
  required Size size,
  double textScale = 1.0,
}) {
  final api = NavicaneApiClient();
  final loc = LocationService();
  return MultiProvider(
    providers: [
      ChangeNotifierProvider(
        create: (_) => PermissionService(adapter: _TestPermAdapter()),
      ),
      ChangeNotifierProvider.value(value: loc),
      ChangeNotifierProvider.value(value: api),
      ChangeNotifierProvider(create: (_) => BleService()),
      ChangeNotifierProvider(
        create: (_) => VoiceManager(engine: _TestTtsEngine()),
      ),
      ChangeNotifierProvider(
        create: (_) => SosCoordinator(
          gateway: ApiClientSosGateway(api),
          locationService: loc,
        ),
      ),
    ],
    child: MaterialApp(
      theme: NavicaneTheme.build(),
      home: MediaQuery(
        data: MediaQueryData(
          size: size,
          textScaler: TextScaler.linear(textScale),
        ),
        child: child,
      ),
    ),
  );
}

void main() {
  const sizes = [
    Size(360, 640),
    Size(360, 800),
    Size(393, 873),
    Size(480, 960),
  ];

  for (final size in sizes) {
    testWidgets(
        'OnboardingScreen has no overflow at ${size.width.toInt()}x${size.height.toInt()} with 1.6x text scale',
        (tester) async {
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      var continued = false;
      await tester.pumpWidget(
        _wrapWithProviders(
          OnboardingScreen(onContinue: () => continued = true),
          size: size,
          textScale: 1.6,
        ),
      );
      await tester.pumpAndSettle();

      expect(tester.takeException(), isNull);
      expect(find.text('Continue to Permissions'), findsOneWidget);
      await tester.tap(find.text('Continue to Permissions'));
      expect(continued, isTrue);
    });
  }

  final screens = <(String, Widget)>[
    ('PermissionsScreen', const PermissionsScreen()),
    ('HomeDashboardScreen', HomeDashboardScreen(onOpenSosTab: () {})),
    ('EmergencySosScreen', const EmergencySosScreen()),
    ('BleDiagnosticsScreen', const BleDiagnosticsScreen()),
    ('SettingsScreen', const SettingsScreen()),
    ('DeviceSetupScreen', DeviceSetupScreen(onSetupComplete: () {})),
    ('EmergencyProfileScreen', const EmergencyProfileScreen()),
    ('CaregiversScreen', const CaregiversScreen()),
  ];

  for (final entry in screens) {
    testWidgets('${entry.$1} renders cleanly at 360x640 with 1.4x text scale',
        (tester) async {
      const size = Size(360, 640);
      tester.view.physicalSize = size;
      tester.view.devicePixelRatio = 1.0;
      addTearDown(() {
        tester.view.resetPhysicalSize();
        tester.view.resetDevicePixelRatio();
      });

      await tester.pumpWidget(
        _wrapWithProviders(entry.$2, size: size, textScale: 1.4),
      );
      await tester.pump();
      expect(tester.takeException(), isNull);
    });
  }
}
