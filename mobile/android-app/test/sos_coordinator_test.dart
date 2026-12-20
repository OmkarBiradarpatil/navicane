import 'dart:convert';

import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:navicane_android/models/api_models.dart';
import 'package:navicane_android/services/api_client.dart';
import 'package:navicane_android/services/location_service.dart';
import 'package:navicane_android/services/sos_coordinator.dart';
import 'package:shared_preferences/shared_preferences.dart';

class _FakeLocProvider implements LocationPlatformProvider {
  bool gpsOn = true;
  @override
  Future<bool> isLocationServiceEnabled() async => gpsOn;
  @override
  Future<LocationPermission> checkPermission() async =>
      LocationPermission.whileInUse;
  @override
  Future<LocationAccuracyStatus> getLocationAccuracy() async =>
      LocationAccuracyStatus.precise;
  @override
  Future<Position> getCurrentPosition(Duration timeout) async => Position(
        longitude: 77.5946,
        latitude: 12.9716,
        timestamp: DateTime.now().toUtc(),
        accuracy: 10.0,
        altitude: 0,
        altitudeAccuracy: 0,
        heading: 0,
        headingAccuracy: 0,
        speed: 0,
        speedAccuracy: 0,
      );
}

class _MemoryPendingSosStore implements PendingSosStore {
  String? _value;
  bool failWrites = false;

  @override
  Future<String?> read() async => _value;

  @override
  Future<void> write(String value) async {
    if (failWrites) throw StateError('secure storage unavailable');
    _value = value;
  }

  @override
  Future<void> clear() async {
    _value = null;
  }
}

class _FakeGateway implements SosBackendGateway {
  bool networkDown = false;
  String sharingStatus = 'ACTIVE';
  int createCalls = 0;
  int locationCalls = 0;
  String? lastIdempotencyKey;
  SosCreateIn? lastCreateRequest;
  List<SosSessionOut> activeSessions = [];

  SosSessionOut _session() => SosSessionOut(
        id: 'sos-123',
        userId: 'user-1',
        triggerSource: 'PHYSICAL_SOS_BUTTON',
        emergencyStatus: 'ACTIVE',
        sharingStatus: sharingStatus,
        locationAvailability: 'AVAILABLE',
        startedAt: DateTime.utc(2026, 12, 14),
      );

  @override
  Future<SosCreateOut> createSos(SosCreateIn request) async {
    createCalls++;
    lastCreateRequest = request;
    lastIdempotencyKey = request.idempotencyKey;
    if (networkDown) {
      throw ApiException('Offline', isNetworkError: true);
    }
    return SosCreateOut(created: true, session: _session());
  }

  @override
  Future<SosSessionOut> getSosSession(String sessionId) async => _session();

  @override
  Future<List<SosSessionOut>> listActiveSos() async => activeSessions;

  @override
  Future<LocationOut> submitLocation(String sessionId, LocationIn location) async {
    locationCalls++;
    return LocationOut(
      id: 'loc-$locationCalls',
      sessionId: sessionId,
      latitude: location.latitude,
      longitude: location.longitude,
      accuracyMeters: location.accuracyMeters,
      capturedAt: location.capturedAt,
      receivedAt: DateTime.now().toUtc(),
      source: location.source,
      freshness: 'FRESH',
    );
  }

  @override
  Future<SosStopOut> stopSosSharing(String sessionId) async {
    sharingStatus = 'STOPPED';
    return SosStopOut(alreadyStopped: false, session: _session());
  }

  @override
  Future<List<DeliveryOut>> listSessionDeliveries(String sessionId) async => [];

  @override
  Future<List<SosSessionOut>> listSosHistory() async => [_session()];
}

void main() {
  setUp(() {
    SharedPreferences.setMockInitialValues({});
  });

  group('SosCoordinator', () {
    test('migrates a legacy offline SOS into encrypted storage before deleting plaintext', () async {
      final prefs = await SharedPreferences.getInstance();
      final legacy = PendingSosSubmission(
        idempotencyKey: 'legacy-sos-1',
        triggerSource: 'android_app',
        deviceId: 'device-1',
        location: const LocationIn(
          latitude: 12.9716,
          longitude: 77.5946,
          accuracyMeters: 8,
          source: 'phone_gps',
        ),
        createdAtUtc: DateTime.utc(2026, 12, 18),
        attemptCount: 1,
      );
      await prefs.setString(
        'navicane_pending_offline_sos',
        jsonEncode(legacy.toJson()),
      );

      final loc = LocationService(provider: _FakeLocProvider());
      final store = _MemoryPendingSosStore();
      final coordinator = SosCoordinator(
        gateway: _FakeGateway(),
        locationService: loc,
        pendingSosStore: store,
      );

      await coordinator.initialize(isAuthenticated: false);

      expect(coordinator.pendingOfflineSos?.idempotencyKey, 'legacy-sos-1');
      expect(await store.read(), isNotNull);
      expect(prefs.getString('navicane_pending_offline_sos'), isNull);
      coordinator.dispose();
    });


    test('submits SOS even when GPS is unavailable', () async {
      final loc = LocationService(provider: _FakeLocProvider()..gpsOn = false);
      final gw = _FakeGateway();
      final store = _MemoryPendingSosStore();
      final coordinator = SosCoordinator(
        gateway: gw,
        locationService: loc,
        pendingSosStore: store,
      );

      await coordinator.triggerSos(triggerSource: 'android_app');
      expect(gw.createCalls, 1);
      expect(gw.lastCreateRequest?.location, isNull);
      expect(coordinator.phase, SosDeliveryPhase.confirmed);
      coordinator.dispose();
    });

    test('persists offline SOS with same idempotency key across restart', () async {
      final loc = LocationService(provider: _FakeLocProvider());
      final gw = _FakeGateway()..networkDown = true;
      final store = _MemoryPendingSosStore();
      final coordinator = SosCoordinator(
        gateway: gw,
        locationService: loc,
        pendingSosStore: store,
      );

      await coordinator.triggerSos(
        triggerSource: 'PHYSICAL_SOS_BUTTON',
        idempotencyKey: 'ble-ev-1',
      );
      expect(coordinator.phase, SosDeliveryPhase.unconfirmedOfflineRetrying);
      expect(coordinator.activeSession, isNull);
      expect(coordinator.pendingOfflineSos?.idempotencyKey, 'ble-ev-1');
      coordinator.dispose();

      // Simulate app restart with a fresh SosCoordinator instance
      final gwRestored = _FakeGateway()..networkDown = false;
      final restored = SosCoordinator(
        gateway: gwRestored,
        locationService: loc,
        pendingSosStore: store,
      );
      await restored.initialize(isAuthenticated: true);
      expect(restored.pendingOfflineSos?.idempotencyKey, 'ble-ev-1');

      await restored.retryPendingSos();
      expect(restored.phase, SosDeliveryPhase.confirmed);
      expect(gwRestored.lastIdempotencyKey, 'ble-ev-1');
      expect(restored.pendingOfflineSos, isNull);
      restored.dispose();
    });

    test('respects caregiver stop-sharing from backend', () async {
      final loc = LocationService(provider: _FakeLocProvider());
      final gw = _FakeGateway();
      final store = _MemoryPendingSosStore();
      final coordinator = SosCoordinator(
        gateway: gw,
        locationService: loc,
        pendingSosStore: store,
      );

      await coordinator.triggerSos(triggerSource: 'android_app');
      expect(await coordinator.sendForegroundLocationUpdate(), isTrue);
      expect(gw.locationCalls, 1);

      gw.sharingStatus = 'STOPPED';
      expect(await coordinator.sendForegroundLocationUpdate(), isFalse);
      expect(gw.locationCalls, 1);
      coordinator.dispose();
    });

    test('keeps SOS retrying in memory and warns when secure queue storage fails', () async {
      final loc = LocationService(provider: _FakeLocProvider());
      final gw = _FakeGateway()..networkDown = true;
      final store = _MemoryPendingSosStore()..failWrites = true;
      final coordinator = SosCoordinator(
        gateway: gw,
        locationService: loc,
        pendingSosStore: store,
      );

      await coordinator.triggerSos(
        triggerSource: 'android_app',
        idempotencyKey: 'offline-storage-failure',
      );

      expect(coordinator.phase, SosDeliveryPhase.unconfirmedOfflineRetrying);
      expect(coordinator.pendingOfflineSos?.idempotencyKey, 'offline-storage-failure');
      expect(await store.read(), isNull);
      expect(coordinator.statusMessage, contains('Secure offline storage failed'));
      coordinator.dispose();
    });
  });
}
