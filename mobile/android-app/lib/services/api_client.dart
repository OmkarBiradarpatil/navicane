import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'package:flutter/foundation.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:http/http.dart' as http;
import 'package:shared_preferences/shared_preferences.dart';
import '../core/config/app_config.dart';
import '../models/api_models.dart';
import 'api_http_transport.dart';

class ApiException implements Exception {
  ApiException(this.message, {this.statusCode, this.isNetworkError = false});

  final String message;
  final int? statusCode;
  final bool isNetworkError;

  @override
  String toString() => message;
}

class NavicaneApiClient extends ChangeNotifier {
  NavicaneApiClient({
    http.Client? httpClient,
    FlutterSecureStorage? secureStorage,
  })  : _http = httpClient ?? http.Client(),
        _secureStorage = secureStorage ?? const FlutterSecureStorage();

  static const _keyBaseUrl = 'navicane_backend_base_url';
  static const _keyAllowHttp = 'navicane_allow_http_dev';
  static const _keyPairedDeviceId = 'navicane_paired_device_id';
  static const _keyPairedDeviceIdent = 'navicane_paired_device_identifier';
  static const _keyToken = 'navicane_jwt_token';
  static const _keyRefreshToken = 'navicane_refresh_token';
  static const _keyDeviceSecret = 'navicane_device_secret';

  final http.Client _http;
  final FlutterSecureStorage _secureStorage;

  String _baseUrl = '';
  bool _allowHttpForLocalDev = false;
  String? _accessToken;
  String? _refreshToken;
  UserOut? _currentUser;
  String? _pairedDeviceId;
  String? _pairedDeviceIdentifier;
  bool _backendReachable = false;
  DateTime? _lastSyncUtc;
  String? _lastError;

  String get baseUrl => _baseUrl;
  bool get allowHttpForLocalDev => _allowHttpForLocalDev;
  bool get isConfigured => _baseUrl.isNotEmpty;
  bool get isAuthenticated => _accessToken != null && _currentUser != null;
  UserOut? get currentUser => _currentUser;
  String? get pairedDeviceId => _pairedDeviceId;
  String? get pairedDeviceIdentifier => _pairedDeviceIdentifier;
  bool get backendReachable => _backendReachable;
  DateTime? get lastSyncUtc => _lastSyncUtc;
  String? get lastError => _lastError;

  Future<void> initialize() async {
    final prefs = await SharedPreferences.getInstance();
    _baseUrl = prefs.getString(_keyBaseUrl) ?? '';
    _allowHttpForLocalDev = prefs.getBool(_keyAllowHttp) ?? false;
    _pairedDeviceId = prefs.getString(_keyPairedDeviceId);
    _pairedDeviceIdentifier = prefs.getString(_keyPairedDeviceIdent);
    _accessToken = await _secureStorage.read(key: _keyToken);
    _refreshToken = await _secureStorage.read(key: _keyRefreshToken);

    if (isConfigured && _accessToken != null) {
      try {
        _currentUser = await fetchMe();
        _backendReachable = true;
      } catch (_) {
        final restored = await restoreProvisionedDevice();
        _backendReachable = restored;
      }
    } else if (isConfigured) {
      await restoreProvisionedDevice();
    }
    notifyListeners();
  }

  Future<String?> configureBackendUrl(
    String rawUrl, {
    bool allowHttpForLocalDev = false,
  }) async {
    final validationError = AppConfig.validateBackendUrl(
      rawUrl,
      allowHttpForLocalDev: allowHttpForLocalDev,
    );
    if (validationError != null) return validationError;

    _baseUrl = AppConfig.normalizeBaseUrl(rawUrl);
    _allowHttpForLocalDev = allowHttpForLocalDev;

    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyBaseUrl, _baseUrl);
    await prefs.setBool(_keyAllowHttp, _allowHttpForLocalDev);
    await checkHealth();
    notifyListeners();
    return null;
  }

  Future<bool> checkHealth() async {
    if (!isConfigured) {
      _backendReachable = false;
      _lastError = 'Backend URL not configured.';
      notifyListeners();
      return false;
    }
    try {
      final res = await _http
          .get(Uri.parse('$_baseUrl/api/v1/health'))
          .timeout(AppConfig.apiTimeout);
      _backendReachable = res.statusCode >= 200 && res.statusCode < 300;
      if (_backendReachable) {
        _lastSyncUtc = DateTime.now().toUtc();
        _lastError = null;
      } else {
        _lastError = 'Backend health check returned HTTP ${res.statusCode}.';
      }
    } catch (e) {
      _backendReachable = false;
      _lastError = 'Backend unreachable: $e';
    }
    notifyListeners();
    return _backendReachable;
  }

  Future<AuthOut> login({
    required String email,
    required String password,
  }) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/auth/login',
      body: {'email': email.trim(), 'password': password},
      requiresAuth: false,
    );
    final auth = AuthOut.fromJson(json as Map<String, dynamic>);
    await _persistAuth(auth);
    return auth;
  }

  Future<AuthOut> register({
    required String email,
    required String password,
    required String fullName,
  }) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/auth/register',
      body: {
        'email': email.trim(),
        'password': password,
        'role': 'user',
        'full_name': fullName.trim(),
      },
      requiresAuth: false,
    );
    final auth = AuthOut.fromJson(json as Map<String, dynamic>);
    await _persistAuth(auth);
    return auth;
  }

  Future<void> logout() async {
    try {
      if (_accessToken != null && _refreshToken != null && isConfigured) {
        await _requestJson(
          'POST',
          '/api/v1/auth/logout',
          body: {'refresh_token': _refreshToken},
        );
      }
    } catch (_) {
      // Clear local credentials even if server is offline.
    }
    _accessToken = null;
    _refreshToken = null;
    _currentUser = null;
    _pairedDeviceId = null;
    _pairedDeviceIdentifier = null;
    final prefs = await SharedPreferences.getInstance();
    await prefs.remove(_keyPairedDeviceId);
    await prefs.remove(_keyPairedDeviceIdent);
    await _secureStorage.delete(key: _keyToken);
    await _secureStorage.delete(key: _keyRefreshToken);
    await _secureStorage.delete(key: _keyDeviceSecret);
    notifyListeners();
  }

  Future<DeviceProvisionOut> provisionDevice({
    required String deviceIdentifier,
    String label = 'My NAVICANE',
    String fullName = 'NAVICANE User',
    String? deviceSecret,
  }) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/auth/device-provision',
      body: {
        'device_identifier': deviceIdentifier.trim(),
        'label': label.trim().isEmpty ? 'My NAVICANE' : label.trim(),
        'full_name': fullName.trim().isEmpty ? 'NAVICANE User' : fullName.trim(),
        if (deviceSecret != null && deviceSecret.isNotEmpty)
          'device_secret': deviceSecret,
      },
      requiresAuth: false,
    );
    final provisioned =
        DeviceProvisionOut.fromJson(json as Map<String, dynamic>);
    await _persistAuth(
      AuthOut(
        token: provisioned.token,
        refreshToken: provisioned.refreshToken,
        user: provisioned.user,
      ),
    );
    _pairedDeviceId = provisioned.device.id;
    _pairedDeviceIdentifier = provisioned.device.deviceIdentifier;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyPairedDeviceId, provisioned.device.id);
    await prefs.setString(
      _keyPairedDeviceIdent,
      provisioned.device.deviceIdentifier,
    );
    if (provisioned.deviceSecret != null &&
        provisioned.deviceSecret!.isNotEmpty) {
      await _secureStorage.write(
        key: _keyDeviceSecret,
        value: provisioned.deviceSecret,
      );
    }
    notifyListeners();
    return provisioned;
  }

  Future<bool> restoreProvisionedDevice() async {
    if (!isConfigured) return false;
    final ident = _pairedDeviceIdentifier;
    final secret = await _secureStorage.read(key: _keyDeviceSecret);
    if (ident == null || ident.isEmpty || secret == null || secret.isEmpty) {
      return false;
    }
    try {
      await provisionDevice(
        deviceIdentifier: ident,
        deviceSecret: secret,
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<void> revokeCurrentDevice() async {
    if (_pairedDeviceId != null && _accessToken != null && isConfigured) {
      try {
        await _requestJson(
          'POST',
          '/api/v1/devices/$_pairedDeviceId/revoke',
          body: {},
        );
      } catch (_) {
        // Proceed with local credential wipe if device is already revoked or offline.
      }
    }
    await logout();
  }

  Future<EmergencyProfile?> getEmergencyProfile() async {
    try {
      final json = await _requestJson('GET', '/api/v1/profile/emergency');
      return EmergencyProfile.fromJson(json as Map<String, dynamic>);
    } on ApiException catch (e) {
      if (e.statusCode == 404) return null;
      rethrow;
    }
  }

  Future<EmergencyProfile> saveEmergencyProfile(
    EmergencyProfile profile,
  ) async {
    final json = await _requestJson(
      'PUT',
      '/api/v1/profile/emergency',
      body: profile.toJson(),
    );
    final saved = EmergencyProfile.fromJson(json as Map<String, dynamic>);
    if (_currentUser != null) {
      _currentUser = UserOut(
        id: _currentUser!.id,
        email: _currentUser!.email,
        role: _currentUser!.role,
        fullName: saved.fullName,
        accountStatus: _currentUser!.accountStatus,
      );
    }
    notifyListeners();
    return saved;
  }

  Future<UserOut> fetchMe() async {
    final json = await _requestJson('GET', '/api/v1/me');
    final user = UserOut.fromJson(json as Map<String, dynamic>);
    _currentUser = user;
    notifyListeners();
    return user;
  }

  Future<List<DeviceOut>> listDevices() async {
    final json = await _requestJson('GET', '/api/v1/devices');
    return (json as List)
        .map((e) => DeviceOut.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<DeviceOut> pairDevice({
    required String deviceIdentifier,
    String label = 'NAVICANE Smart Cane',
  }) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/devices/pair',
      body: {'device_identifier': deviceIdentifier, 'label': label},
    );
    final device = DeviceOut.fromJson(json as Map<String, dynamic>);
    _pairedDeviceId = device.id;
    _pairedDeviceIdentifier = device.deviceIdentifier;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_keyPairedDeviceId, device.id);
    await prefs.setString(_keyPairedDeviceIdent, device.deviceIdentifier);
    notifyListeners();
    return device;
  }

  Future<DeviceEventOut> ingestDeviceEvent(
    String deviceId,
    Map<String, dynamic> eventPayload,
  ) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/devices/$deviceId/events',
      body: eventPayload,
    );
    return DeviceEventOut.fromJson(json as Map<String, dynamic>);
  }

  Future<List<CaregiverSummary>> listCaregivers() async {
    final json = await _requestJson('GET', '/api/v1/caregivers');
    final list = (json as Map<String, dynamic>)['caregivers'] as List? ?? [];
    return list
        .map((e) => CaregiverSummary.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<Map<String, dynamic>> inviteCaregiver(String email) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/caregivers/invitations',
      body: {'caregiver_email': email.trim()},
    );
    return json as Map<String, dynamic>;
  }

  Future<TelegramLinkOut> createTelegramLink(String relationshipId) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/telegram/link',
      body: {'relationship_id': relationshipId},
    );
    return TelegramLinkOut.fromJson(json as Map<String, dynamic>);
  }

  Future<TelegramLinkOut> createDirectTelegramLink({
    String caregiverName = 'Telegram Caregiver',
  }) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/telegram/direct-link',
      body: {'caregiver_name': caregiverName},
    );
    return TelegramLinkOut.fromJson(json as Map<String, dynamic>);
  }

  Future<void> unlinkTelegram(String relationshipId) async {
    await _requestJson(
      'POST',
      '/api/v1/telegram/unlink/$relationshipId',
      body: {},
    );
  }

  Future<void> revokeCaregiver(String relationshipId) async {
    await _requestJson(
      'POST',
      '/api/v1/caregivers/$relationshipId/revoke',
      body: {},
    );
  }

  Future<Map<String, List<PendingInvitationItem>>>
      listPendingInvitations() async {
    final json =
        await _requestJson('GET', '/api/v1/caregivers/invitations/pending')
            as Map<String, dynamic>;
    final sent = ((json['sent'] as List?) ?? [])
        .map((e) => PendingInvitationItem.fromJson(e as Map<String, dynamic>))
        .toList();
    final received = ((json['received'] as List?) ?? [])
        .map((e) => PendingInvitationItem.fromJson(e as Map<String, dynamic>))
        .toList();
    return {'sent': sent, 'received': received};
  }

  Future<void> acceptInvitation(String invitationId) async {
    await _requestJson(
      'POST',
      '/api/v1/caregivers/invitations/$invitationId/accept',
      body: {},
    );
  }

  Future<void> revokeInvitation(String invitationId) async {
    await _requestJson(
      'POST',
      '/api/v1/caregivers/invitations/$invitationId/revoke',
      body: {},
    );
  }

  Future<List<DeliveryOut>> listAllDeliveries({int limit = 50}) async {
    final json = await _requestJson('GET', '/api/v1/deliveries?limit=$limit');
    return (json as List)
        .map((e) => DeliveryOut.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<SosCreateOut> createSos(SosCreateIn request) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/sos',
      body: request.toJson(),
    );
    return SosCreateOut.fromJson(json as Map<String, dynamic>);
  }

  Future<List<SosSessionOut>> listActiveSos() async {
    final json = await _requestJson('GET', '/api/v1/sos/active');
    return (json as List)
        .map((e) => SosSessionOut.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<List<SosSessionOut>> listSosHistory() async {
    final json = await _requestJson('GET', '/api/v1/sos/history');
    return (json as List)
        .map((e) => SosSessionOut.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<SosSessionOut> getSosSession(String sessionId) async {
    final json = await _requestJson('GET', '/api/v1/sos/$sessionId');
    return SosSessionOut.fromJson(json as Map<String, dynamic>);
  }

  Future<LocationOut> submitLocation(
    String sessionId,
    LocationIn location,
  ) async {
    final json = await _requestJson(
      'POST',
      '/api/v1/sos/$sessionId/locations',
      body: location.toJson(),
    );
    return LocationOut.fromJson(json as Map<String, dynamic>);
  }

  Future<List<LocationOut>> listSessionLocations(String sessionId) async {
    final json = await _requestJson('GET', '/api/v1/sos/$sessionId/locations');
    return (json as List)
        .map((e) => LocationOut.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<SosStopOut> stopSosSharing(String sessionId) async {
    final json = await _requestJson('POST', '/api/v1/sos/$sessionId/stop', body: {});
    return SosStopOut.fromJson(json as Map<String, dynamic>);
  }

  Future<List<DeliveryOut>> listSessionDeliveries(String sessionId) async {
    final json = await _requestJson('GET', '/api/v1/sos/$sessionId/deliveries');
    return (json as List)
        .map((e) => DeliveryOut.fromJson(e as Map<String, dynamic>))
        .toList();
  }

  Future<void> _persistAuth(AuthOut auth) async {
    _accessToken = auth.token;
    _refreshToken = auth.refreshToken;
    _currentUser = auth.user;
    _backendReachable = true;
    _lastSyncUtc = DateTime.now().toUtc();
    await _secureStorage.write(key: _keyToken, value: auth.token);
    if (auth.refreshToken != null) {
      await _secureStorage.write(key: _keyRefreshToken, value: auth.refreshToken);
    }
    notifyListeners();
  }

  Future<bool> _tryRefreshToken() async {
    if (_refreshToken == null || !isConfigured) return false;
    try {
      final res = await _http
          .post(
            Uri.parse('$_baseUrl/api/v1/auth/refresh'),
            headers: {'Content-Type': 'application/json'},
            body: jsonEncode({'refresh_token': _refreshToken}),
          )
          .timeout(AppConfig.apiTimeout);
      if (res.statusCode == 200) {
        final auth = AuthOut.fromJson(jsonDecode(res.body) as Map<String, dynamic>);
        await _persistAuth(auth);
        return true;
      }
    } catch (_) {}
    return false;
  }

  Future<dynamic> _requestJson(
    String method,
    String path, {
    Map<String, dynamic>? body,
    bool requiresAuth = true,
    bool allowRetryAfterRefresh = true,
  }) async {
    if (!isConfigured) {
      throw ApiException('Backend URL is not configured.');
    }
    if (requiresAuth && _accessToken == null) {
      throw ApiException('Authentication required.', statusCode: 401);
    }

    final uri = Uri.parse('$_baseUrl$path');
    final headers = <String, String>{
      'Content-Type': 'application/json',
      if (requiresAuth && _accessToken != null)
        'Authorization': 'Bearer $_accessToken',
    };

    http.Response response;
    try {
      response = await ApiHttpTransport.send(
        client: _http,
        method: method,
        uri: uri,
        headers: headers,
        body: body,
        timeout: AppConfig.apiTimeout,
      );
    } on ArgumentError {
      rethrow;
    } on TimeoutException {
      _backendReachable = false;
      _lastError = 'Request timed out.';
      notifyListeners();
      throw ApiException('Request timed out.', isNetworkError: true);
    } on SocketException {
      _backendReachable = false;
      _lastError = 'No internet connection or backend unreachable.';
      notifyListeners();
      throw ApiException(
        'No internet connection or backend unreachable.',
        isNetworkError: true,
      );
    } catch (e) {
      _backendReachable = false;
      _lastError = 'Network error: $e';
      notifyListeners();
      throw ApiException('Network error: $e', isNetworkError: true);
    }

    if (response.statusCode == 401 && requiresAuth && allowRetryAfterRefresh) {
      final refreshed = await _tryRefreshToken();
      if (refreshed) {
        return _requestJson(
          method,
          path,
          body: body,
          requiresAuth: requiresAuth,
          allowRetryAfterRefresh: false,
        );
      }
    }

    if (response.statusCode >= 200 && response.statusCode < 300) {
      _backendReachable = true;
      _lastSyncUtc = DateTime.now().toUtc();
      _lastError = null;
      notifyListeners();
      if (response.body.isEmpty) return {};
      return jsonDecode(response.body);
    }

    String detail = 'HTTP ${response.statusCode}';
    try {
      final parsed = jsonDecode(response.body);
      if (parsed is Map<String, dynamic> && parsed['detail'] != null) {
        detail = parsed['detail'].toString();
      }
    } catch (_) {}

    throw ApiException(detail, statusCode: response.statusCode);
  }
}
