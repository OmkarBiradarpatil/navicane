import 'package:flutter/services.dart';
import 'package:url_launcher/url_launcher.dart';

class PlatformService {
  static const MethodChannel _channel =
      MethodChannel('com.navicane.app/platform');
  static void Function(String text, bool isFinal)? _fallVoiceHandler;
  static bool _handlerRegistered = false;

  static void setFallVoiceResultHandler(
    void Function(String text, bool isFinal)? handler,
  ) {
    _fallVoiceHandler = handler;
    if (!_handlerRegistered) {
      _handlerRegistered = true;
      _channel.setMethodCallHandler((call) async {
        if (call.method == 'onFallVoiceResult') {
          final args = call.arguments as Map?;
          final text = (args?['text'] as String?)?.trim() ?? '';
          final isFinal = (args?['final'] as bool?) ?? false;
          if (text.isNotEmpty) {
            _fallVoiceHandler?.call(text, isFinal);
          }
        }
      });
    }
  }

  static Future<bool> requestMicPermission() async {
    try {
      final result = await _channel.invokeMethod<bool>('requestMicPermission');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> startFallVoiceListening() async {
    try {
      final result =
          await _channel.invokeMethod<bool>('startFallVoiceListening');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> stopFallVoiceListening() async {
    try {
      final result =
          await _channel.invokeMethod<bool>('stopFallVoiceListening');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> canDrawOverlays() async {
    try {
      final result = await _channel.invokeMethod<bool>('canDrawOverlays');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> requestOverlayPermission() async {
    try {
      final result =
          await _channel.invokeMethod<bool>('requestOverlayPermission');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

  static Future<bool> bringToFront() async {
    try {
      final result = await _channel.invokeMethod<bool>('bringToFront');
      return result ?? false;
    } catch (_) {
      return false;
    }
  }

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

  static Future<bool> setKeepScreenOn(bool enabled) async {
    try {
      final result = await _channel.invokeMethod<bool>(
        'setKeepScreenOn',
        {'enabled': enabled},
      );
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
