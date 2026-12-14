import 'dart:async';
import 'package:flutter/foundation.dart';
import '../core/config/app_config.dart';
import '../models/api_models.dart';
import '../models/ble_models.dart';
import '../models/location_models.dart';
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

abstract class SosBackendGateway {
  Future<SosCreateOut> createSos(SosCreateIn request);
  Future<SosSessionOut> getSosSession(String sessionId);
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
  })  : _gateway = gateway,
        _locationService = locationService;

  final SosBackendGateway _gateway;
  final LocationService _locationService;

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

  void setSharingConsent(bool granted) {
    _sharingConsentGranted = granted;
    if (!granted) {
      _tenMinuteTimer?.cancel();
    }
    notifyListeners();
  }

  void setForegroundActive(bool active) {
    _isForegroundActive = active;
    if (!active) {
      _tenMinuteTimer?.cancel();
    } else if (_activeSession != null &&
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
    _phase = SosDeliveryPhase.submitting;
    _statusMessage = 'Sending SOS to NAVICANE backend...';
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
      _retryTimer?.cancel();
      _activeSession = result.session;
      _phase = SosDeliveryPhase.confirmed;
      _statusMessage = submission.location == null
          ? 'SOS confirmed by backend (Location unavailable).'
          : 'SOS confirmed by backend and caregivers notified.';

      await refreshDeliveries();
      if (_activeSession!.isSharingActive &&
          _sharingConsentGranted &&
          _isForegroundActive) {
        _startTenMinuteLocationLoop();
      }
      notifyListeners();
    } on ApiException catch (e) {
      if (e.isNetworkError) {
        _pendingOfflineSos = submission;
        _phase = SosDeliveryPhase.unconfirmedOfflineRetrying;
        _statusMessage =
            'Emergency delivery NOT confirmed (network unavailable). Retrying safely with same session key.';
        _scheduleOfflineRetry();
      } else {
        _phase = SosDeliveryPhase.failed;
        _statusMessage = 'SOS submission rejected: ${e.message}';
      }
      notifyListeners();
    } catch (e) {
      _pendingOfflineSos = submission;
      _phase = SosDeliveryPhase.unconfirmedOfflineRetrying;
      _statusMessage =
          'Emergency delivery NOT confirmed. Retrying safely.';
      _scheduleOfflineRetry();
      notifyListeners();
    }
  }

  void _scheduleOfflineRetry() {
    _retryTimer?.cancel();
    _retryTimer = Timer(const Duration(seconds: 15), () {
      if (_pendingOfflineSos != null && _isForegroundActive) {
        retryPendingSos();
      }
    });
  }

  void _startTenMinuteLocationLoop() {
    _tenMinuteTimer?.cancel();
    _tenMinuteTimer = Timer.periodic(AppConfig.locationShareInterval, (_) {
      sendForegroundLocationUpdate();
    });
  }

  Future<bool> sendForegroundLocationUpdate() async {
    final session = _activeSession;
    if (session == null || !_sharingConsentGranted || !_isForegroundActive) {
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
    super.dispose();
  }
}
