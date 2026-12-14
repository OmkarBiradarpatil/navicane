import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:navicane_android/models/api_models.dart';
import 'package:navicane_android/services/api_client.dart';
import 'package:navicane_android/services/location_service.dart';
import 'package:navicane_android/services/sos_coordinator.dart';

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

class _FakeGateway implements SosBackendGateway {
  bool networkDown = false;
  String sharingStatus = 'ACTIVE';
  int createCalls = 0;
  int locationCalls = 0;
  String? lastIdempotencyKey;
  SosCreateIn? lastCreateRequest;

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
  group('SosCoordinator', () {
    test('submits SOS even when GPS is unavailable', () async {
      final loc = LocationService(provider: _FakeLocProvider()..gpsOn = false);
      final gw = _FakeGateway();
      final coordinator = SosCoordinator(gateway: gw, locationService: loc);

      await coordinator.triggerSos(triggerSource: 'android_app');
      expect(gw.createCalls, 1);
      expect(gw.lastCreateRequest?.location, isNull);
      expect(coordinator.phase, SosDeliveryPhase.confirmed);
      coordinator.dispose();
    });

    test('queues offline SOS with same idempotency key and never claims confirmed', () async {
      final loc = LocationService(provider: _FakeLocProvider());
      final gw = _FakeGateway()..networkDown = true;
      final coordinator = SosCoordinator(gateway: gw, locationService: loc);

      await coordinator.triggerSos(
        triggerSource: 'PHYSICAL_SOS_BUTTON',
        idempotencyKey: 'ble-ev-1',
      );
      expect(coordinator.phase, SosDeliveryPhase.unconfirmedOfflineRetrying);
      expect(coordinator.activeSession, isNull);
      expect(coordinator.pendingOfflineSos?.idempotencyKey, 'ble-ev-1');

      gw.networkDown = false;
      await coordinator.retryPendingSos();
      expect(coordinator.phase, SosDeliveryPhase.confirmed);
      expect(gw.lastIdempotencyKey, 'ble-ev-1');
      expect(coordinator.pendingOfflineSos, isNull);
      coordinator.dispose();
    });

    test('respects caregiver stop-sharing from backend', () async {
      final loc = LocationService(provider: _FakeLocProvider());
      final gw = _FakeGateway();
      final coordinator = SosCoordinator(gateway: gw, locationService: loc);

      await coordinator.triggerSos(triggerSource: 'android_app');
      expect(await coordinator.sendForegroundLocationUpdate(), isTrue);
      expect(gw.locationCalls, 1);

      // Simulate caregiver stopping sharing on backend
      gw.sharingStatus = 'STOPPED';
      expect(await coordinator.sendForegroundLocationUpdate(), isFalse);
      expect(gw.locationCalls, 1);
      coordinator.dispose();
    });
  });
}
