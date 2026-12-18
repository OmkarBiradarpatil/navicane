import 'dart:convert';
import 'dart:io';

class AppConfig {
  AppConfig._();

  static const String appName = 'NAVICANE';
  static const String packageId = 'com.navicane.app';
  static const String appVersion = '1.0.0';

  /// Agreed location-sharing cadence (Part 8).
  static const Duration locationShareInterval = Duration(minutes: 10);

  /// GPS acquisition timeout for foreground fix.
  static const Duration gpsTimeout = Duration(seconds: 12);

  /// Threshold after which a captured coordinate is considered stale.
  static const Duration staleLocationThreshold = Duration(minutes: 2);

  /// HTTP request timeout.
  static const Duration apiTimeout = Duration(seconds: 15);

  /// Approved BLE GATT v1 UUIDs (firmware/include/navicane/ble/telemetry_protocol.h).
  static const String bleServiceUuid = '0000fe60-6e61-7669-6361-6e6500000000';
  static const String charSensorTelemetryUuid = '0000fe61-6e61-7669-6361-6e6500000000';
  static const String charDeviceControlUuid = '0000fe62-6e61-7669-6361-6e6500000000';
  static const String charDeviceStatusUuid = '0000fe63-6e61-7669-6361-6e6500000000';
  static const String charSosEventUuid = '0000fe64-6e61-7669-6361-6e6500000000';
  static const String charButtonEventUuid = '0000fe65-6e61-7669-6361-6e6500000000';
  static const String cccdDescriptorUuid = '00002902-0000-1000-8000-00805f9b34fb';

  static const int bleProtocolVersion = 1;
  static const int bleTargetMtu = 247;
  static const int bleMaxPayloadBytes = 256;

  /// Validates that a user-configured backend URL is safe and well-formed.
  /// Production deployments must use HTTPS; localhost is never hardcoded as default.
  static String? validateBackendUrl(String rawUrl, {bool allowHttpForLocalDev = false}) {
    final trimmed = rawUrl.trim();
    if (trimmed.isEmpty) {
      return 'Backend URL is required. Configure your NAVICANE HTTPS server URL.';
    }
    final uri = Uri.tryParse(trimmed);
    if (uri == null || !uri.hasScheme || uri.host.isEmpty) {
      return 'Enter a valid URL (for example, https://api.example.com).';
    }
    if (uri.scheme == 'https') {
      return null;
    }
    if (uri.scheme == 'http' && allowHttpForLocalDev) {
      if (_isLocalDevelopmentHost(uri.host)) {
        return null;
      }
      return 'HTTP is allowed only for localhost or a private-network IP address. Use HTTPS for remote servers.';
    }
    return 'HTTPS is required for NAVICANE backend communication.';
  }

  static bool _isLocalDevelopmentHost(String host) {
    final normalizedHost = host.toLowerCase();
    if (normalizedHost == 'localhost' ||
        normalizedHost.endsWith('.localhost')) {
      return true;
    }

    final address = InternetAddress.tryParse(normalizedHost);
    if (address == null) return false;

    final bytes = address.rawAddress;
    if (address.type == InternetAddressType.IPv4) {
      return bytes[0] == 10 ||
          (bytes[0] == 172 && bytes[1] >= 16 && bytes[1] <= 31) ||
          (bytes[0] == 192 && bytes[1] == 168) ||
          bytes[0] == 127 ||
          (bytes[0] == 169 && bytes[1] == 254);
    }

    final isLoopback = bytes.take(bytes.length - 1).every((b) => b == 0) &&
        bytes.last == 1;
    final isUniqueLocal = (bytes[0] & 0xFE) == 0xFC;
    final isLinkLocal = bytes[0] == 0xFE && (bytes[1] & 0xC0) == 0x80;
    return isLoopback || isUniqueLocal || isLinkLocal;
  }

  static String normalizeBaseUrl(String rawUrl) {
    final trimmed = rawUrl.trim();
    if (trimmed.endsWith('/')) {
      return trimmed.substring(0, trimmed.length - 1);
    }
    return trimmed;
  }

  /// Safe redaction helper for logs (never log raw coordinates or tokens).
  static String redactCoordinates(double? lat, double? lon) {
    if (lat == null || lon == null) return '[unavailable]';
    return '[redacted-coords]';
  }

  static String sanitizeJsonForLog(Map<String, dynamic> data) {
    final copy = Map<String, dynamic>.from(data);
    for (final key in const ['latitude', 'longitude', 'token', 'refresh_token', 'password']) {
      if (copy.containsKey(key)) {
        copy[key] = '[REDACTED]';
      }
    }
    return jsonEncode(copy);
  }
}
