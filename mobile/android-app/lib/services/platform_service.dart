import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

class PlatformService {
  static const MethodChannel _channel =
      MethodChannel('com.navicane.app/platform');

  static Future<bool> launchVoiceAssistant() async {
    try {
      final result = await _channel.invokeMethod<bool>('launchVoiceAssistant');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> startForegroundService({
    required String title,
    required String body,
  }) async {
    try {
      final result = await _channel.invokeMethod<bool>(
        'startForegroundService',
        {'title': title, 'body': body},
      );
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> stopForegroundService() async {
    try {
      final result = await _channel.invokeMethod<bool>('stopForegroundService');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> openDialer(String phoneNumber) async {
    final cleaned = phoneNumber.replaceAll(RegExp(r'[^0-9+]'), '');
    if (cleaned.isEmpty) return false;
    final uri = Uri(scheme: 'tel', path: cleaned);
    if (await canLaunchUrl(uri)) {
      return launchUrl(uri);
    }
    return false;
  }

  static Future<bool> openWalkingNavigation(String destination) async {
    final query = Uri.encodeComponent(destination.trim());
    if (query.isEmpty) return false;
    final mapsUri = Uri.parse(
      'https://www.google.com/maps/dir/?api=1&destination=$query&travelmode=walking',
    );
    if (await canLaunchUrl(mapsUri)) {
      return launchUrl(mapsUri, mode: LaunchMode.externalApplication);
    }
    return false;
  }
}
