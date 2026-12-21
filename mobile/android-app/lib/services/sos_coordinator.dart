import 'dart:async';
import 'dart:convert';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/config/app_config.dart';
import '../models/api_models.dart';
import '../models/ble_models.dart';
import 'api_client.dart';
import 'location_service.dart';

enum SosDeliveryPhase {
  idle,
  acquiringGps,
  submitting,
  confirmed,
  unconfirmedOfflineRetrying,
  failed,
}

class PendingSosSubmission {
  const PendingSosSubmission({
    required this.idempotencyKey,
    required this.triggerSource,
    required this.deviceId,
    required this.location,
    required this.createdAtUtc,
    required this.attemptCount,
  });

  factory PendingSosSubmission.fromJson(Map<String, dynamic> json) {
    final locJson = json['location'] as Map<String, dynamic>?;
    return PendingSosSubmission(
      idempotencyKey: json['idempotencyKey'] as String,
      triggerSource: json['triggerSource'] as String,
      deviceId: json['deviceId'] as String?,
      location: locJson != null
          ? LocationIn(
              latitude: (locJson['latitude'] as num).toDouble(),
              longitude: (locJson['longitude'] as num).toDouble(),
              accuracyMeters: (locJson['accuracy_meters'] as num?)?.toDouble(),
              capturedAt: locJson['captured_at'] != null
                  ? DateTime.tryParse(locJson['captured_at'] as String)
                  : null,
              source: (locJson['source'] as String?) ?? 'phone_gps',
            )
          : null,
      createdAtUtc: DateTime.parse(json['createdAtUtc'] as String),
      attemptCount: (json['attemptCount'] as num).toInt(),
    );
  }

  Map<String, dynamic> toJson() => {
        'idempotencyKey': idempotencyKey,
        'triggerSource': triggerSource,
        if (deviceId != null) 'deviceId': deviceId,
        if (location != null) 'location': location!.toJson(),
        'createdAtUtc': createdAtUtc.toUtc().toIso8601String(),
        'attemptCount': attemptCount,
      };

  final String idempotencyKey;
  final String triggerSource;
  final String? deviceId;
  final LocationIn? location;
  final DateTime createdAtUtc;
  final int attemptCount;

  PendingSosSubmission copyWith({int? attemptCount}) => PendingSosSubmission(
        idempotencyKey: idempotencyKey,
        triggerSource: triggerSource,
        deviceId: deviceId,
        location: location,
        createdAtUtc: createdAtUtc,
        attemptCount: attemptCount ?? this.attemptCount,
      );
}

/// Storage abstraction for unconfirmed emergency events.
abstract interface class PendingSosStore {
  Future<String?> read();
  Future<void> write(String value);
  Future<void> clear();
}

/// Stores queued SOS payloads (including GPS coordinates) using platform-backed
/// encrypted storage rather than plaintext preferences.
class SecurePendingSosStore implements PendingSosStore {
  const SecurePendingSosStore({
    FlutterSecureStorage storage = const FlutterSecureStorage(),
  }) : _storage = storage;

  static const key = 'navicane_pending_offline_sos';
  final FlutterSecureStorage _storage;

  @override
  Future<String?> read() => _storage.read(key: key);

  @override
  Future<void> write(String value) => _storage.write(key: key, value: value);

  @override
  Future<void> clear() => _storage.delete(key: key);
}

abstract class SosBackendGateway {
  Future<SosCreateOut> createSos(SosCreateIn request);
  Future<SosSessionOut> getSosSession(String sessionId);
  Future<List<SosSessionOut>> listActiveSos();
  Future<LocationOut> submitLocation(String sessionId, LocationIn location);
  Future<SosStopOut> stopSosSharing(String sessionId);
  Future<List<DeliveryOut>> listSessionDeliveries(String sessionId);
  Future<List<SosSessionOut>> listSosHistory();
}

class ApiClientSosGateway implements SosBackendGateway {
  ApiClientSosGateway(this._apiClient);
  final NavicaneApiClient _apiClient;

  @override
  Future<SosCreateOut> createSos(SosCreateIn request) =>
      _apiClient.createSos(request);

  @override
  Future<SosSessionOut> getSosSession(String sessionId) =>
      _apiClient.getSosSession(sessionId);

  @override
  Future<List<SosSessionOut>> listActiveSos() => _apiClient.listActiveSos();

  @override
  Future<LocationOut> submitLocation(String sessionId, LocationIn location) =>
      _apiClient.submitLocation(sessionId, location);

  @override
  Future<SosStopOut> stopSosSharing(String sessionId) =>
      _apiClient.stopSosSharing(sessionId);

  @override
  Future<List<DeliveryOut>> listSessionDeliveries(String sessionId) =>
      _apiClient.listSessionDeliveries(sessionId);

  @override
  Future<List<SosSessionOut>> listSosHistory() => _apiClient.listSosHistory();
}

class SosCoordinator extends ChangeNotifier {
  SosCoordinator({
    required SosBackendGateway gateway,
    required LocationService locationService,
    PendingSosStore? pendingSosStore,
  })  : _gateway = gateway,
        _locationService = locationService,
        _pendingSosStore = pendingSosStore ?? const SecurePendingSosStore();

  final SosBackendGateway _gateway;
  final LocationService _locationService;
  final PendingSosStore _pendingSosStore;

  // Legacy plaintext key is retained only for a one-time upgrade migration.
  static const _legacyPendingSosKey = 'navicane_pending_offline_sos';

  SosDeliveryPhase _phase = SosDeliveryPhase.idle;
  SosSessionOut? _activeSession;
  List<DeliveryOut> _deliveries = [];
  List<SosSessionOut> _history = [];
  PendingSosSubmission? _pendingOfflineSos;
  String? _statusMessage;
  bool _sharingConsentGranted = true;
  bool _isForegroundActive = true;
  DateTime? _lastLocationUpdateUtc;

  Timer? _tenMinuteTimer;
  Timer? _retryTimer;
  Timer? _statusSyncTimer;

  SosDeliveryPhase get phase => _phase;
  SosSessionOut? get activeSession => _activeSession;
  List<DeliveryOut> get deliveries => List.unmodifiable(_deliveries);
  List<SosSessionOut> get history => List.unmodifiable(_history);
  PendingSosSubmission? get pendingOfflineSos => _pendingOfflineSos;
  String? get statusMessage => _statusMessage;
  bool get sharingConsentGranted => _sharingConsentGranted;
  DateTime? get lastLocationUpdateUtc => _lastLocationUpdateUtc;

  bool get isSharingActive =>
      _activeSession != null &&
      _activeSession!.isSharingActive &&
      _sharingConsentGranted &&
      _isForegroundActive;

  Future<void> initialize({required bool isAuthenticated}) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      var rawPending = await _pendingSosStore.read();

      // Migrate an SOS left by an older app version. Write encrypted storage
      // first, parse it successfully, and only then remove the plaintext copy.
      if (rawPending == null || rawPending.isEmpty) {
        final legacyPending = prefs.getString(_legacyPendingSosKey);
        if (legacyPending != null && legacyPending.isNotEmpty) {
          await _pendingSosStore.write(legacyPending);
          rawPending = legacyPending;
        }
      }

      if (rawPending != null && rawPending.isNotEmpty) {
        _pendingOfflineSos = PendingSosSubmission.fromJson(
          jsonDecode(rawPending) as Map<String, dynamic>,
        );
        await prefs.remove(_legacyPendingSosKey);
        _phase = SosDeliveryPhase.unconfirmedOfflineRetrying;
        _statusMessage =
            'Pending unconfirmed SOS restored from previous session. Tap Retry or wait for auto-retry.';
        _scheduleOfflineRetry();
      }
    } catch (_) {}

    if (isAuthenticated) {
      try {
        final activeList = await _gateway.listActiveSos();
        if (activeList.isNotEmpty) {
          _activeSession = activeList.first;
          _phase = SosDeliveryPhase.confirmed;
          await refreshDeliveries();
          if (_activeSession!.isSharingActive && _sharingConsentGranted) {
            _startTenMinuteLocationLoop();
          }
          if (_activeSession!.isEmergencyActive ||
              _activeSession!.isSharingActive) {
            _startStatusSyncLoop();
          }
        }
      } catch (_) {}
    }
    notifyListeners();
  }

  Future<bool> _persistPendingSos(PendingSosSubmission? submission) async {
    try {
      final prefs = await SharedPreferences.getInstance();
      if (submission == null) {
        await _pendingSosStore.clear();
      } else {
        // Persist securely before removing any legacy copy.
        await _pendingSosStore.write(jsonEncode(submission.toJson()));
      }
      await prefs.remove(_legacyPendingSosKey);
      return true;
    } catch (_) {
      return false;
    }
  }

  void setSharingConsent(bool granted) {
    _sharingConsentGranted = granted;
    if (!granted) {
      _tenMinuteTimer?.cancel();
    }
    notifyListeners();
  }

  void setForegroundActive(bool active) {
    _isForegroundActive = active;
    if (_activeSession != null &&
        _activeSession!.isSharingActive &&
        _sharingConsentGranted) {
      _startTenMinuteLocationLoop();
    }
    notifyListeners();
  }

  Future<void> triggerSosFromBle(
    SosEventFrame frame, {
    String? pairedBackendDeviceId,
  }) async {
    final key = 'ble-${frame.eventId}-${frame.seq}';
    await triggerSos(
      triggerSource: frame.triggerSource,
      deviceId: pairedBackendDeviceId,
      idempotencyKey: key,
    );
  }

  Future<void> triggerSos({
    required String triggerSource,
    String? deviceId,
    String? idempotencyKey,
  }) async {
    if (_phase == SosDeliveryPhase.submitting ||
        _phase == SosDeliveryPhase.acquiringGps) {
      return;
    }

    final effectiveKey = idempotencyKey ??
        'app-sos-${DateTime.now().toUtc().millisecondsSinceEpoch}';

    _phase = SosDeliveryPhase.acquiringGps;
    _statusMessage = 'Acquiring fresh GPS coordinates...';
    notifyListeners();

    final gps = await _locationService.acquireFreshLocation();
    final locationIn = gps.hasCoordinates
        ? LocationIn(
            latitude: gps.latitude!,
            longitude: gps.longitude!,
            accuracyMeters: gps.accuracyMeters,
            capturedAt: gps.capturedAtUtc,
            source: gps.source,
          )
        : null;

    final submission = PendingSosSubmission(
      idempotencyKey: effectiveKey,
      triggerSource: triggerSource,
      deviceId: deviceId,
      location: locationIn,
      createdAtUtc: DateTime.now().toUtc(),
      attemptCount: 1,
    );

    await _submitPendingSos(submission);
  }

  Future<void> retryPendingSos() async {
    final pending = _pendingOfflineSos;
    if (pending == null) return;
    await _submitPendingSos(
      pending.copyWith(attemptCount: pending.attemptCount + 1),
    );
  }

  Future<void> _submitPendingSos(PendingSosSubmission submission) async {
    // Persist the alert before network I/O so process termination during the
    // request cannot silently discard an unconfirmed emergency.
    _pendingOfflineSos = submission;
    _phase = SosDeliveryPhase.submitting;
    _statusMessage = 'Saving SOS securely before sending...';
    notifyListeners();
    final savedBeforeSend = await _persistPendingSos(submission);
    _statusMessage = savedBeforeSend
        ? 'Sending SOS to NAVICANE backend...'
        : 'Secure offline storage is unavailable; attempting immediate SOS delivery.';
    notifyListeners();

    try {
      final result = await _gateway.createSos(
        SosCreateIn(
          deviceId: submission.deviceId,
          triggerSource: submission.triggerSource,
          idempotencyKey: submission.idempotencyKey,
          location: submission.location,
        ),
      );
      _pendingOfflineSos = null;
      await _persistPendingSos(null);
      _retryTimer?.cancel();
      _activeSession = result.session;
      _phase = SosDeliveryPhase.confirmed;
      _statusMessage = submission.location == null
          ? 'SOS confirmed by backend (Location unavailable).'
          : 'SOS confirmed by backend and caregivers notified.';

      await refreshDeliveries();
      if (_activeSession!.isSharingActive && _sharingConsentGranted) {
        _startTenMinuteLocationLoop();
      }
      if (_activeSession!.isEmergencyActive || _activeSession!.isSharingActive) {
        _startStatusSyncLoop();
      }
      notifyListeners();
    } on ApiException catch (e) {
      final durablyQueued =
          savedBeforeSend || await _persistPendingSos(submission);
      _pendingOfflineSos = submission;
      if (e.isNetworkError) {
        _phase = SosDeliveryPhase.unconfirmedOfflineRetrying;
        _statusMessage = durablyQueued
            ? 'Emergency delivery NOT confirmed (network unavailable). Retrying safely with the same session key.'
            : 'Emergency delivery NOT confirmed. Secure offline storage failed; keep the app open while it retries.';
        _scheduleOfflineRetry();
      } else {
        _phase = SosDeliveryPhase.failed;
        _statusMessage = durablyQueued
            ? 'SOS submission rejected: ${e.message} The unconfirmed alert is saved securely for retry.'
            : 'SOS submission rejected: ${e.message} The unconfirmed alert could not be saved; keep the app open.';
      }
      notifyListeners();
    } catch (_) {
      final durablyQueued =
          savedBeforeSend || await _persistPendingSos(submission);
      _pendingOfflineSos = submission;
      _phase = SosDeliveryPhase.unconfirmedOfflineRetrying;
      _statusMessage = durablyQueued
          ? 'Emergency delivery NOT confirmed. Retrying safely with the same session key.'
          : 'Emergency delivery NOT confirmed. Secure offline storage failed; keep the app open while it retries.';
      _scheduleOfflineRetry();
      notifyListeners();
    }
  }

  void _scheduleOfflineRetry() {
    _retryTimer?.cancel();
    _retryTimer = Timer.periodic(const Duration(seconds: 10), (_) {
      if (_pendingOfflineSos != null) {
        retryPendingSos();
      } else {
        _retryTimer?.cancel();
      }
    });
  }

  void _startTenMinuteLocationLoop() {
    _tenMinuteTimer?.cancel();
    _tenMinuteTimer = Timer.periodic(AppConfig.locationShareInterval, (_) {
      sendForegroundLocationUpdate();
    });
  }

  void _startStatusSyncLoop() {
    _statusSyncTimer?.cancel();
    _statusSyncTimer = Timer.periodic(const Duration(seconds: 3), (_) {
      syncActiveSession();
    });
  }

  Future<bool> sendForegroundLocationUpdate() async {
    final session = _activeSession;
    if (session == null || !_sharingConsentGranted) {
      return false;
    }

    // Backend remains authoritative: check sharing status before posting coordinates.
    try {
      final latestSession = await _gateway.getSosSession(session.id);
      _activeSession = latestSession;
      if (!latestSession.isSharingActive) {
        _tenMinuteTimer?.cancel();
        _statusMessage = 'Location sharing stopped by backend/caregiver.';
        notifyListeners();
        return false;
      }
    } catch (_) {
      return false;
    }

    final gps = await _locationService.acquireFreshLocation();
    if (!gps.hasCoordinates) {
      _statusMessage = 'Scheduled location update skipped: GPS unavailable.';
      notifyListeners();
      return false;
    }

    try {
      await _gateway.submitLocation(
        session.id,
        LocationIn(
          latitude: gps.latitude!,
          longitude: gps.longitude!,
          accuracyMeters: gps.accuracyMeters,
          capturedAt: gps.capturedAtUtc,
          source: gps.source,
        ),
      );
      _lastLocationUpdateUtc = DateTime.now().toUtc();
      _statusMessage = 'Live location updated.';
      notifyListeners();
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<void> syncActiveSession() async {
    final session = _activeSession;
    if (session == null) return;
    try {
      final updated = await _gateway.getSosSession(session.id);
      _activeSession = updated;
      if (!updated.isSharingActive) {
        _tenMinuteTimer?.cancel();
        if (!updated.isEmergencyActive || updated.sharingStatus == 'STOPPED') {
          _statusSyncTimer?.cancel();
          _phase = SosDeliveryPhase.idle;
          _statusMessage = 'Location sharing stopped by caregiver.';
          await refreshHistory();
        }
      }
      await refreshDeliveries();
      notifyListeners();
    } catch (_) {}
  }

  Future<void> stopSharing() async {
    final session = _activeSession;
    if (session == null) return;
    try {
      final res = await _gateway.stopSosSharing(session.id);
      _activeSession = res.session;
      _tenMinuteTimer?.cancel();
      _statusSyncTimer?.cancel();
      _statusMessage =
          'Location sharing stopped. Emergency record remains preserved.';
      notifyListeners();
    } catch (e) {
      _statusMessage = 'Unable to stop sharing: $e';
      notifyListeners();
    }
  }

  Future<void> refreshDeliveries() async {
    final session = _activeSession;
    if (session == null) return;
    try {
      _deliveries = await _gateway.listSessionDeliveries(session.id);
      notifyListeners();
    } catch (_) {}
  }

  Future<void> refreshHistory() async {
    try {
      _history = await _gateway.listSosHistory();
      notifyListeners();
    } catch (_) {}
  }

  @override
  void dispose() {
    _tenMinuteTimer?.cancel();
    _retryTimer?.cancel();
    _statusSyncTimer?.cancel();
    super.dispose();
  }
}
