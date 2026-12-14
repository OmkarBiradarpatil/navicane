import 'dart:async';
import 'package:flutter_test/flutter_test.dart';
import 'package:geolocator/geolocator.dart';
import 'package:navicane_android/models/location_models.dart';
import 'package:navicane_android/services/location_service.dart';

class FakeLocationProvider implements LocationPlatformProvider {
  bool enabled = true;
  LocationPermission permission = LocationPermission.whileInUse;
  LocationAccuracyStatus accuracyStatus = LocationAccuracyStatus.precise;
  Position? nextPosition;
  bool shouldTimeout = false;

  @override
  Future<bool> isLocationServiceEnabled() async => enabled;

  @override
  Future<LocationPermission> checkPermission() async => permission;

  @override
  Future<LocationAccuracyStatus> getLocationAccuracy() async => accuracyStatus;

  @override
  Future<Position> getCurrentPosition(Duration timeout) async {
    if (shouldTimeout) {
      throw TimeoutException('GPS timeout');
    }
    return nextPosition!;
  }
}

Position _makePosition({
  required double lat,
  required double lon,
  required double accuracy,
  required DateTime timestamp,
}) {
  return Position(
    longitude: lon,
    latitude: lat,
    timestamp: timestamp,
    accuracy: accuracy,
    altitude: 0,
    altitudeAccuracy: 0,
    heading: 0,
    headingAccuracy: 0,
    speed: 0,
    speedAccuracy: 0,
  );
}

void main() {
  group('LocationService', () {
    test('returns unavailable when GPS is disabled', () async {
      final fake = FakeLocationProvider()..enabled = false;
      final svc = LocationService(provider: fake);
      final snap = await svc.acquireFreshLocation();
      expect(snap.hasCoordinates, isFalse);
      expect(snap.freshness, LocationFreshness.unavailable);
      expect(snap.errorReason, 'GPS_DISABLED');
    });

    test('flags approximate-only permission accurately', () async {
      final now = DateTime.utc(2026, 12, 14, 12, 0);
      final fake = FakeLocationProvider()
        ..accuracyStatus = LocationAccuracyStatus.reduced
        ..nextPosition = _makePosition(
          lat: 12.9716,
          lon: 77.5946,
          accuracy: 80.0,
          timestamp: now,
        );
      final svc = LocationService(provider: fake, clock: () => now);
      final snap = await svc.acquireFreshLocation();
      expect(snap.hasCoordinates, isTrue);
      expect(snap.isApproximateOnly, isTrue);
      expect(snap.accuracyTier, LocationAccuracyTier.approximate);
    });

    test('detects stale coordinates after threshold', () async {
      var currentTime = DateTime.utc(2026, 12, 14, 12, 0);
      final fake = FakeLocationProvider()
        ..nextPosition = _makePosition(
          lat: 12.9716,
          lon: 77.5946,
          accuracy: 8.5,
          timestamp: currentTime,
        );
      final svc = LocationService(provider: fake, clock: () => currentTime);
      final fresh = await svc.acquireFreshLocation();
      expect(fresh.freshness, LocationFreshness.fresh);
      expect(fresh.accuracyTier, LocationAccuracyTier.high);

      currentTime = currentTime.add(const Duration(minutes: 3));
      expect(svc.latest.freshness, LocationFreshness.stale);
    });

    test('handles timeout cleanly', () async {
      final fake = FakeLocationProvider()..shouldTimeout = true;
      final svc = LocationService(provider: fake);
      final snap = await svc.acquireFreshLocation();
      expect(snap.freshness, LocationFreshness.unavailable);
      expect(snap.errorReason, 'GPS_TIMEOUT');
    });
  });
}
