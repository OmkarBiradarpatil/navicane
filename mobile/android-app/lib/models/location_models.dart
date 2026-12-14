enum LocationFreshness {
  fresh,
  stale,
  unavailable,
}

enum LocationAccuracyTier {
  high,
  good,
  approximate,
  low,
  unavailable,
}

class LocationSnapshot {
  const LocationSnapshot({
    required this.latitude,
    required this.longitude,
    required this.accuracyMeters,
    required this.capturedAtUtc,
    required this.source,
    required this.freshness,
    required this.accuracyTier,
    this.isApproximateOnly = false,
    this.errorReason,
  });

  const LocationSnapshot.unavailable({
    String? errorReason,
    bool isApproximateOnly = false,
  }) : this(
          latitude: null,
          longitude: null,
          accuracyMeters: null,
          capturedAtUtc: null,
          source: 'phone_gps',
          freshness: LocationFreshness.unavailable,
          accuracyTier: LocationAccuracyTier.unavailable,
          isApproximateOnly: isApproximateOnly,
          errorReason: errorReason,
        );

  final double? latitude;
  final double? longitude;
  final double? accuracyMeters;
  final DateTime? capturedAtUtc;
  final String source;
  final LocationFreshness freshness;
  final LocationAccuracyTier accuracyTier;
  final bool isApproximateOnly;
  final String? errorReason;

  bool get hasCoordinates => latitude != null && longitude != null;
  bool get isFresh => hasCoordinates && freshness == LocationFreshness.fresh;

  static LocationAccuracyTier classifyAccuracy(
    double? accuracyMeters, {
    bool isApproximateOnly = false,
  }) {
    if (accuracyMeters == null) return LocationAccuracyTier.unavailable;
    if (isApproximateOnly || accuracyMeters > 35 && accuracyMeters <= 150) {
      return LocationAccuracyTier.approximate;
    }
    if (accuracyMeters <= 15) return LocationAccuracyTier.high;
    if (accuracyMeters <= 35) return LocationAccuracyTier.good;
    return LocationAccuracyTier.low;
  }

  LocationSnapshot evaluateFreshness(DateTime nowUtc, Duration maxFreshAge) {
    if (!hasCoordinates || capturedAtUtc == null) {
      return this;
    }
    final age = nowUtc.difference(capturedAtUtc!);
    final updatedFreshness =
        age <= maxFreshAge ? LocationFreshness.fresh : LocationFreshness.stale;
    if (updatedFreshness == freshness) return this;
    return LocationSnapshot(
      latitude: latitude,
      longitude: longitude,
      accuracyMeters: accuracyMeters,
      capturedAtUtc: capturedAtUtc,
      source: source,
      freshness: updatedFreshness,
      accuracyTier: accuracyTier,
      isApproximateOnly: isApproximateOnly,
      errorReason: errorReason,
    );
  }
}
