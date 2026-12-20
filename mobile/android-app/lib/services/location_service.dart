import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:geolocator/geolocator.dart';
import '../core/config/app_config.dart';
import '../models/location_models.dart';

abstract class LocationPlatformProvider {
  Future<bool> isLocationServiceEnabled();
  Future<LocationPermission> checkPermission();
  Future<LocationAccuracyStatus> getLocationAccuracy();
  Future<Position> getCurrentPosition(Duration timeout);
}

class GeolocatorPlatformProvider implements LocationPlatformProvider {
  @override
  Future<bool> isLocationServiceEnabled() =>
      Geolocator.isLocationServiceEnabled();

  @override
  Future<LocationPermission> checkPermission() => Geolocator.checkPermission();

  @override
  Future<LocationAccuracyStatus> getLocationAccuracy() =>
      Geolocator.getLocationAccuracy();

  @override
  Future<Position> getCurrentPosition(Duration timeout) {
    return Geolocator.getCurrentPosition(
      locationSettings: LocationSettings(
        accuracy: LocationAccuracy.high,
        timeLimit: timeout,
      ),
    );
  }
}

class LocationService extends ChangeNotifier {
  LocationService({
    LocationPlatformProvider? provider,
    DateTime Function()? clock,
  })  : _provider = provider ?? GeolocatorPlatformProvider(),
        _clock = clock ?? (() => DateTime.now().toUtc());

  final LocationPlatformProvider _provider;
  final DateTime Function() _clock;

  LocationSnapshot _latest = const LocationSnapshot.unavailable();
  bool _gpsEnabled = false;
  bool _isAcquiring = false;
  String? _statusMessage;

  LocationSnapshot get latest {
    if (_latest.hasCoordinates) {
      return _latest.evaluateFreshness(_clock(), AppConfig.staleLocationThreshold);
    }
    return _latest;
  }

  bool get gpsEnabled => _gpsEnabled;
  bool get isAcquiring => _isAcquiring;
  String? get statusMessage => _statusMessage;

  Future<bool> checkGpsServiceEnabled() async {
    _gpsEnabled = await _provider.isLocationServiceEnabled();
    if (!_gpsEnabled) {
      _statusMessage = 'GPS / Location services are turned off on this phone.';
    }
    notifyListeners();
    return _gpsEnabled;
  }

  Future<LocationSnapshot> acquireFreshLocation({
    Duration timeout = AppConfig.gpsTimeout,
  }) async {
    _isAcquiring = true;
    _statusMessage = 'Acquiring fresh GPS fix...';
    notifyListeners();

    try {
      _gpsEnabled = await _provider.isLocationServiceEnabled();
      if (!_gpsEnabled) {
        _latest = const LocationSnapshot.unavailable(
          errorReason: 'GPS_DISABLED',
        );
        _statusMessage = 'Location services are disabled. Enable GPS in Android Settings.';
        return _latest;
      }

      final permission = await _provider.checkPermission();
      if (permission == LocationPermission.denied ||
          permission == LocationPermission.deniedForever ||
          permission == LocationPermission.unableToDetermine) {
        _latest = const LocationSnapshot.unavailable(
          errorReason: 'PERMISSION_REVOKED',
        );
        _statusMessage = 'Location permission is missing or revoked.';
        return _latest;
      }

      final accuracyStatus = await _provider.getLocationAccuracy();
      final isApproxOnly = accuracyStatus == LocationAccuracyStatus.reduced;

      final pos = await _provider.getCurrentPosition(timeout);
      if (pos.isMocked) {
        _latest = const LocationSnapshot.unavailable(
          errorReason: 'MOCK_LOCATION_REJECTED',
        );
        _statusMessage =
            'Mock or spoofed GPS location detected and rejected for safety.';
        return _latest;
      }
      final validCoords = pos.latitude.isFinite &&
          pos.longitude.isFinite &&
          pos.latitude >= -90.0 &&
          pos.latitude <= 90.0 &&
          pos.longitude >= -180.0 &&
          pos.longitude <= 180.0 &&
          !(pos.latitude == 0.0 && pos.longitude == 0.0) &&
          pos.accuracy >= 0.0;
      if (!validCoords) {
        _latest = const LocationSnapshot.unavailable(
          errorReason: 'INVALID_COORDINATES',
        );
        _statusMessage = 'Invalid GPS coordinates rejected.';
        return _latest;
      }
      final capturedAt = pos.timestamp.toUtc();
      if (capturedAt.isAfter(_clock().add(const Duration(minutes: 5)))) {
        _latest = const LocationSnapshot.unavailable(
          errorReason: 'TAMPERED_TIMESTAMP',
        );
        _statusMessage = 'GPS timestamp integrity check failed.';
        return _latest;
      }
      final tier = LocationSnapshot.classifyAccuracy(
        pos.accuracy,
        isApproximateOnly: isApproxOnly,
      );

      _latest = LocationSnapshot(
        latitude: pos.latitude,
        longitude: pos.longitude,
        accuracyMeters: pos.accuracy,
        capturedAtUtc: capturedAt,
        source: 'phone_gps',
        freshness: LocationFreshness.fresh,
        accuracyTier: tier,
        isApproximateOnly: isApproxOnly,
      );
      _statusMessage = isApproxOnly
          ? 'Approximate location only (±${pos.accuracy.toStringAsFixed(0)} m). Enable Precise location for emergency accuracy.'
          : 'Fresh GPS fix (±${pos.accuracy.toStringAsFixed(0)} m).';
      return _latest;
    } on TimeoutException {
      _latest = const LocationSnapshot.unavailable(
        errorReason: 'GPS_TIMEOUT',
      );
      _statusMessage = 'GPS acquisition timed out. Move to an open area and retry.';
      return _latest;
    } catch (_) {
      _latest = const LocationSnapshot.unavailable(
        errorReason: 'GPS_ERROR',
      );
      _statusMessage = 'Unable to acquire GPS location.';
      return _latest;
    } finally {
      _isAcquiring = false;
      notifyListeners();
    }
  }

  void clearSessionCache() {
    _latest = const LocationSnapshot.unavailable();
    _statusMessage = null;
    notifyListeners();
  }
}
