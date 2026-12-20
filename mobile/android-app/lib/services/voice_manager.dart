import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_tts/flutter_tts.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../models/api_models.dart';
import '../models/ble_models.dart';

enum VoiceLanguage {
  english('en', 'en-IN', 'en-US', 'English'),
  hindi('hi', 'hi-IN', 'hi-IN', 'Hindi'),
  kannada('kn', 'kn-IN', 'kn-IN', 'Kannada');

  const VoiceLanguage(
    this.code,
    this.primaryLocale,
    this.fallbackLocale,
    this.displayName,
  );

  final String code;
  final String primaryLocale;
  final String fallbackLocale;
  final String displayName;

  static VoiceLanguage fromCode(String? code) {
    switch (code) {
      case 'hi':
        return VoiceLanguage.hindi;
      case 'kn':
        return VoiceLanguage.kannada;
      default:
        return VoiceLanguage.english;
    }
  }
}

class VoicePriority {
  static const int emergency = 1;
  static const int critical = 2;
  static const int status = 3;
  static const int wall = 5;
}

abstract class TtsEngineAdapter {
  Future<void> setLanguage(String locale);
  Future<void> setSpeechRate(double rate);
  Future<void> setVolume(double volume);
  Future<bool> isLanguageAvailable(String locale);
  Future<void> speak(String text);
  Future<void> stop();
  void setCompletionHandler(VoidCallback onComplete);
}

class FlutterTtsEngineAdapter implements TtsEngineAdapter {
  FlutterTtsEngineAdapter() : _tts = FlutterTts() {
    _tts.setCompletionHandler(() {
      _onComplete?.call();
    });
    _tts.setCancelHandler(() {
      _onComplete?.call();
    });
    _tts.setErrorHandler((_) {
      _onComplete?.call();
    });
  }

  final FlutterTts _tts;
  VoidCallback? _onComplete;

  @override
  Future<void> setLanguage(String locale) async {
    await _tts.setLanguage(locale);
  }

  @override
  Future<void> setSpeechRate(double rate) async {
    await _tts.setSpeechRate(rate);
  }

  @override
  Future<void> setVolume(double volume) async {
    await _tts.setVolume(volume);
  }

  @override
  Future<bool> isLanguageAvailable(String locale) async {
    try {
      final res = await _tts.isLanguageAvailable(locale);
      if (res is bool) return res;
      if (res is num) return res > 0;
      return false;
    } catch (_) {
      return false;
    }
  }

  @override
  Future<void> speak(String text) async {
    await _tts.setVolume(1.0);
    await _tts.awaitSpeakCompletion(false);
    await _tts.speak(text);
  }

  @override
  Future<void> stop() async {
    await _tts.stop();
  }

  @override
  void setCompletionHandler(VoidCallback onComplete) {
    _onComplete = onComplete;
  }
}

class _QueuedUtterance {
  const _QueuedUtterance({
    required this.text,
    required this.priority,
    required this.dedupKey,
  });

  final String text;
  final int priority;
  final String dedupKey;
}

class VoiceManager extends ChangeNotifier {
  VoiceManager({TtsEngineAdapter? engine})
      : _engine = engine ?? FlutterTtsEngineAdapter() {
    _engine.setCompletionHandler(_onUtteranceComplete);
  }

  static const String _prefVoiceLang = 'navicane_voice_language';
  static const String _prefSpeakEmergencyDetails =
      'navicane_speak_emergency_details';
  static const Duration _dedupWindow = Duration(seconds: 4);

  final TtsEngineAdapter _engine;
  final List<_QueuedUtterance> _queue = <_QueuedUtterance>[];
  final Map<String, DateTime> _recentSpoken = <String, DateTime>{};
  final Set<String> _seenAlertEventIds = <String>{};

  VoiceLanguage _language = VoiceLanguage.english;
  bool _speakEmergencyDetails = false;
  bool _isSpeaking = false;
  int _activePriority = 99;
  String? _activeLocale;
  String? _lastError;
  String? _missingPackWarning;
  String? _lastSpokenText;

  VoiceLanguage get language => _language;
  bool get speakEmergencyDetails => _speakEmergencyDetails;
  bool get isSpeaking => _isSpeaking;
  String? get lastError => _lastError;
  String? get missingPackWarning => _missingPackWarning;
  String? get lastSpokenText => _lastSpokenText;

  Future<void> initialize() async {
    final prefs = await SharedPreferences.getInstance();
    _language = VoiceLanguage.fromCode(prefs.getString(_prefVoiceLang));
    _speakEmergencyDetails =
        prefs.getBool(_prefSpeakEmergencyDetails) ?? false;
    await _configureLanguage(_language);
    notifyListeners();
  }

  Future<void> setLanguage(VoiceLanguage lang) async {
    _language = lang;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setString(_prefVoiceLang, lang.code);
    await _configureLanguage(lang);
    notifyListeners();
  }

  Future<void> setSpeakEmergencyDetails(bool enabled) async {
    _speakEmergencyDetails = enabled;
    final prefs = await SharedPreferences.getInstance();
    await prefs.setBool(_prefSpeakEmergencyDetails, enabled);
    notifyListeners();
  }

  Future<bool> checkLanguageAvailability(VoiceLanguage lang) async {
    final primaryOk = await _engine.isLanguageAvailable(lang.primaryLocale);
    if (primaryOk) return true;
    return _engine.isLanguageAvailable(lang.fallbackLocale);
  }

  Future<void> _configureLanguage(VoiceLanguage lang) async {
    _missingPackWarning = null;
    _lastError = null;
    try {
      await _engine.setSpeechRate(0.48);
      await _engine.setVolume(1.0);
      final primaryOk = await _engine.isLanguageAvailable(lang.primaryLocale);
      if (primaryOk) {
        _activeLocale = lang.primaryLocale;
        await _engine.setLanguage(lang.primaryLocale);
        return;
      }
      final fallbackOk = await _engine.isLanguageAvailable(lang.fallbackLocale);
      if (fallbackOk) {
        _activeLocale = lang.fallbackLocale;
        await _engine.setLanguage(lang.fallbackLocale);
        return;
      }
      _activeLocale = lang.primaryLocale;
      await _engine.setLanguage(lang.primaryLocale);
      _missingPackWarning =
          '${lang.displayName} voice data (${lang.primaryLocale}) is not installed on this phone. Open Android Settings > Accessibility > Text-to-speech output > Speech Services by Google to download ${lang.displayName}.';
    } catch (e) {
      _lastError = 'TTS configuration error: $e';
    }
  }

  Future<void> speakText(
    String text, {
    int priority = VoicePriority.status,
    String? dedupKey,
    bool bypassDedup = false,
  }) async {
    final trimmed = text.trim();
    if (trimmed.isEmpty) return;

    final key = dedupKey ?? trimmed;
    final now = DateTime.now();
    if (!bypassDedup) {
      final prev = _recentSpoken[key];
      if (prev != null && now.difference(prev) < _dedupWindow) {
        return;
      }
    }
    _recentSpoken[key] = now;
    if (_recentSpoken.length > 64) {
      _recentSpoken.remove(_recentSpoken.keys.first);
    }

    if (_isSpeaking && priority < _activePriority) {
      _queue.removeWhere((item) => item.priority >= priority);
      _queue.insert(
        0,
        _QueuedUtterance(text: trimmed, priority: priority, dedupKey: key),
      );
      await _engine.stop();
      _isSpeaking = false;
      _activePriority = 99;
      await _drainQueue();
      return;
    }

    if (_isSpeaking && priority >= _activePriority) {
      if (priority <= VoicePriority.critical) {
        _queue.add(
          _QueuedUtterance(text: trimmed, priority: priority, dedupKey: key),
        );
      }
      return;
    }

    _queue.add(
      _QueuedUtterance(text: trimmed, priority: priority, dedupKey: key),
    );
    await _drainQueue();
  }

  Future<void> _drainQueue() async {
    if (_isSpeaking || _queue.isEmpty) return;
    _queue.sort((a, b) => a.priority.compareTo(b.priority));
    final next = _queue.removeAt(0);
    _isSpeaking = true;
    _activePriority = next.priority;
    _lastSpokenText = next.text;
    _lastError = null;
    notifyListeners();
    try {
      if (_activeLocale != null) {
        await _engine.setLanguage(_activeLocale!);
      }
      await _engine.speak(next.text);
    } catch (e) {
      _lastError = 'TTS playback failed: $e';
      _isSpeaking = false;
      _activePriority = 99;
      notifyListeners();
    }
  }

  void _onUtteranceComplete() {
    _isSpeaking = false;
    _activePriority = 99;
    notifyListeners();
    unawaited(_drainQueue());
  }

  Future<void> stopSpeaking() async {
    _queue.clear();
    _isSpeaking = false;
    _activePriority = 99;
    await _engine.stop();
    notifyListeners();
  }

  /// Maps BLE FE65 ALERT_EVENT identically to the website voiceAlertGuidance.js.
  Future<void> handleBleAlertEvent(AlertEventFrame alert) async {
    if (!alert.valid) return;
    if (alert.event == 'EMERGENCY_SOS') return;
    if (_seenAlertEventIds.contains(alert.eventId)) return;
    _seenAlertEventIds.add(alert.eventId);
    if (_seenAlertEventIds.length > 150) {
      _seenAlertEventIds.remove(_seenAlertEventIds.first);
    }

    final mapped = mapAlertToPhrase(alert.event, alert.direction);
    if (mapped == null) return;

    await speakText(
      mapped.phrase,
      priority: mapped.priority,
      dedupKey: '${alert.event}:${alert.direction}',
    );
  }

  ({String phrase, int priority})? mapAlertToPhrase(
    String event,
    String direction,
  ) {
    if (event == 'CRITICAL_OBSTACLE' && direction == 'FRONT') {
      return (
        phrase: _phrase('critical_obstacle_front'),
        priority: VoicePriority.critical,
      );
    }
    if (event == 'WALL_DETECTED' && direction == 'LEFT') {
      return (
        phrase: _phrase('wall_detected_left'),
        priority: VoicePriority.wall,
      );
    }
    if (event == 'WALL_DETECTED' && direction == 'RIGHT') {
      return (
        phrase: _phrase('wall_detected_right'),
        priority: VoicePriority.wall,
      );
    }
    if (event == 'WALL_ENDED' && direction == 'LEFT') {
      return (
        phrase: _phrase('wall_ended_left'),
        priority: VoicePriority.wall,
      );
    }
    if (event == 'WALL_ENDED' && direction == 'RIGHT') {
      return (
        phrase: _phrase('wall_ended_right'),
        priority: VoicePriority.wall,
      );
    }
    if (event.startsWith('GROUND_POSSIBLE_DEPRESSION')) {
      return (
        phrase: _phrase('ground_depression'),
        priority: VoicePriority.critical,
      );
    }
    if (event.startsWith('GROUND_POSSIBLE_RAISED_SURFACE')) {
      return (
        phrase: _phrase('ground_raised'),
        priority: VoicePriority.critical,
      );
    }
    // OBSTACLE_APPROACHING remains vibration-only.
    return null;
  }

  Future<void> announceAppReady() => speakText(
        _phrase('app_ready'),
        priority: VoicePriority.status,
        dedupKey: 'app_ready',
      );

  Future<void> announceBleConnected() => speakText(
        _phrase('ble_connected'),
        priority: VoicePriority.status,
        dedupKey: 'ble_connected',
      );

  Future<void> announceBleDisconnected() => speakText(
        _phrase('ble_disconnected'),
        priority: VoicePriority.status,
        dedupKey: 'ble_disconnected',
      );

  Future<void> announceFallConfirmationPrompt() => speakText(
        _phrase('fall_prompt'),
        priority: VoicePriority.critical,
        dedupKey: 'fall_prompt',
        bypassDedup: true,
      );

  Future<void> announceFallCancelled() => speakText(
        _phrase('fall_cancelled'),
        priority: VoicePriority.status,
        dedupKey: 'fall_cancelled',
        bypassDedup: true,
      );

  Future<void> announceGpsAcquired() => speakText(
        _phrase('gps_acquired'),
        priority: VoicePriority.status,
        dedupKey: 'gps_acquired',
      );

  Future<void> announceGpsUnavailable() => speakText(
        _phrase('gps_unavailable'),
        priority: VoicePriority.status,
        dedupKey: 'gps_unavailable',
      );

  Future<void> announceTelegramDelivered() => speakText(
        _phrase('telegram_delivered'),
        priority: VoicePriority.status,
        dedupKey: 'telegram_delivered',
        bypassDedup: true,
      );

  Future<void> announceTelegramFailed() => speakText(
        _phrase('telegram_failed'),
        priority: VoicePriority.critical,
        dedupKey: 'telegram_failed',
        bypassDedup: true,
      );

  Future<void> announceBackendAccepted() => speakText(
        _phrase('backend_accepted'),
        priority: VoicePriority.status,
        dedupKey: 'backend_accepted',
        bypassDedup: true,
      );

  Future<void> announceAssistantActivated() => speakText(
        _phrase('assistant_activated'),
        priority: VoicePriority.status,
        dedupKey: 'assistant_activated',
        bypassDedup: true,
      );

  Future<void> announceSample() => speakText(
        _phrase('sample_voice'),
        priority: VoicePriority.status,
        dedupKey: 'sample_${_language.code}',
        bypassDedup: true,
      );

  Future<void> announceSosActivated({
    EmergencyProfile? profile,
    String? locationStatusText,
  }) async {
    final buffer = StringBuffer(_phrase('sos_activated'));
    if (_speakEmergencyDetails && profile != null) {
      buffer.write(' ');
      buffer.write(_formatEmergencyDetailsSpeech(profile, locationStatusText));
    }
    await speakText(
      buffer.toString(),
      priority: VoicePriority.emergency,
      dedupKey: 'sos_activated',
      bypassDedup: true,
    );
  }

  String _formatEmergencyDetailsSpeech(
    EmergencyProfile profile,
    String? locationStatusText,
  ) {
    final sec = (profile.secondaryContactName != null &&
            profile.secondaryContactName!.trim().isNotEmpty &&
            profile.secondaryContactPhone != null &&
            profile.secondaryContactPhone!.trim().isNotEmpty)
        ? '${profile.secondaryContactName}, ${profile.secondaryContactPhone}'
        : null;
    final loc = locationStatusText ?? _phrase('gps_pending');

    switch (_language) {
      case VoiceLanguage.english:
        final base =
            'Blood group ${profile.bloodGroup}. Primary emergency contact ${profile.primaryContactName}, ${profile.primaryContactPhone}.';
        final secPart = sec != null ? ' Secondary contact $sec.' : '';
        return '$base$secPart Location status: $loc.';
      case VoiceLanguage.hindi:
        final base =
            'रक्त समूह ${profile.bloodGroup}। मुख्य आपातकालीन संपर्क ${profile.primaryContactName}, ${profile.primaryContactPhone}।';
        final secPart = sec != null ? ' दूसरा संपर्क $sec।' : '';
        return '$base$secPart स्थान की स्थिति: $loc।';
      case VoiceLanguage.kannada:
        final base =
            'ರಕ್ತದ ಗುಂಪು ${profile.bloodGroup}. ಪ್ರಾಥಮಿಕ ತುರ್ತು ಸಂಪರ್ಕ ${profile.primaryContactName}, ${profile.primaryContactPhone}.';
        final secPart = sec != null ? ' ಎರಡನೇ ಸಂಪರ್ಕ $sec.' : '';
        return '$base$secPart ಸ್ಥಳದ ಸ್ಥಿತಿ: $loc.';
    }
  }

  String _phrase(String key) {
    final table = _phrases[_language] ?? _phrases[VoiceLanguage.english]!;
    return table[key] ?? _phrases[VoiceLanguage.english]![key] ?? '';
  }

  static const Map<VoiceLanguage, Map<String, String>> _phrases = {
    VoiceLanguage.english: {
      'app_ready': 'NAVICANE companion is ready.',
      'ble_connected': 'Smart cane connected.',
      'ble_disconnected': 'Smart cane disconnected.',
      'critical_obstacle_front': 'Obstacle very close ahead.',
      'wall_detected_left': 'Wall on your left.',
      'wall_detected_right': 'Wall on your right.',
      'wall_ended_left': 'Wall ended on your left.',
      'wall_ended_right': 'Wall ended on your right.',
      'ground_depression': 'Possible pothole or drop ahead.',
      'ground_raised': 'Possible raised ground ahead.',
      'fall_prompt':
          "Possible fall detected. Are you okay? Tap I'm OK to cancel, or Send SOS Now.",
      'fall_cancelled':
          'Okay. Emergency alert cancelled. NAVICANE is returning to normal monitoring.',
      'sos_activated':
          'Emergency alert activated. Check mobile for the emergency details.',
      'backend_accepted': 'Emergency session accepted by server.',
      'telegram_delivered': 'Telegram alert delivered to caregiver.',
      'telegram_failed':
          'Telegram alert delivery failed. Check caregiver link or internet connection.',
      'gps_acquired': 'Current GPS location acquired.',
      'gps_unavailable': 'GPS location is currently unavailable.',
      'gps_pending': 'waiting for GPS location',
      'assistant_activated': 'NAVICANE voice assistant ready.',
      'sample_voice': 'NAVICANE English voice guidance is active.',
    },
    VoiceLanguage.hindi: {
      'app_ready': 'नेविकेन साथी ऐप तैयार है।',
      'ble_connected': 'स्मार्ट छड़ी जुड़ गई है।',
      'ble_disconnected': 'स्मार्ट छड़ी का संपर्क टूट गया है।',
      'critical_obstacle_front': 'सामने बहुत पास बाधा है।',
      'wall_detected_left': 'आपकी बाईं ओर दीवार है।',
      'wall_detected_right': 'आपकी दाईं ओर दीवार है।',
      'wall_ended_left': 'आपकी बाईं ओर दीवार समाप्त हो गई है।',
      'wall_ended_right': 'आपकी दाईं ओर दीवार समाप्त हो गई है।',
      'ground_depression': 'आगे संभावित गड्ढा या ढलान है।',
      'ground_raised': 'आगे संभावित ऊँची सतह है।',
      'fall_prompt':
          'संभावित गिरावट का पता चला है। क्या आप ठीक हैं? रद्द करने के लिए मैं ठीक हूँ दबाएं, या अभी एसओएस भेजें।',
      'fall_cancelled':
          'ठीक है। आपातकालीन अलर्ट रद्द कर दिया गया है। नेविकेन सामान्य निगरानी पर लौट रहा है।',
      'sos_activated':
          'आपातकालीन अलर्ट सक्रिय हो गया है। आपातकालीन विवरण के लिए मोबाइल देखें।',
      'backend_accepted': 'सर्वर द्वारा आपातकालीन सत्र स्वीकार कर लिया गया है।',
      'telegram_delivered': 'देखभालकर्ता को टेलीग्राम अलर्ट भेज दिया गया है।',
      'telegram_failed':
          'टेलीग्राम अलर्ट भेजने में विफल रहा। इंटरनेट या देखभालकर्ता लिंक जांचें।',
      'gps_acquired': 'वर्तमान जीपीएस स्थान प्राप्त हो गया है।',
      'gps_unavailable': 'जीपीएस स्थान अभी उपलब्ध नहीं है।',
      'gps_pending': 'जीपीएस स्थान की प्रतीक्षा है',
      'assistant_activated': 'नेविकेन वॉइस सहायक तैयार है।',
      'sample_voice': 'नेविकेन हिंदी वॉइस मार्गदर्शन सक्रिय है।',
    },
    VoiceLanguage.kannada: {
      'app_ready': 'ನ್ಯಾವಿಕೇನ್ ಸಹಾಯಕ ಆ್ಯಪ್ ಸಿದ್ಧವಾಗಿದೆ.',
      'ble_connected': 'ಸ್ಮಾರ್ಟ್ ಕೋಲು ಸಂಪರ್ಕಗೊಂಡಿದೆ.',
      'ble_disconnected': 'ಸ್ಮಾರ್ಟ್ ಕೋಲಿನ ಸಂಪರ್ಕ ಕಡಿತಗೊಂಡಿದೆ.',
      'critical_obstacle_front': 'ಮುಂದೆ ತುಂಬಾ ಹತ್ತಿರದಲ್ಲಿ ಅಡಚಣೆ ಇದೆ.',
      'wall_detected_left': 'ನಿಮ್ಮ ಎಡಭಾಗದಲ್ಲಿ ಗೋಡೆ ಇದೆ.',
      'wall_detected_right': 'ನಿಮ್ಮ ಬಲಭಾಗದಲ್ಲಿ ಗೋಡೆ ಇದೆ.',
      'wall_ended_left': 'ನಿಮ್ಮ ಎಡಭಾಗದ ಗೋಡೆ ಮುಗಿದಿದೆ.',
      'wall_ended_right': 'ನಿಮ್ಮ ಬಲಭಾಗದ ಗೋಡೆ ಮುಗಿದಿದೆ.',
      'ground_depression': 'ಮುಂದೆ ಗುಂಡಿ ಅಥವಾ ತಗ್ಗು ಇರುವ ಸಾಧ್ಯತೆ ಇದೆ.',
      'ground_raised': 'ಮುಂದೆ ಎತ್ತರದ ನೆಲ ಇರುವ ಸಾಧ್ಯತೆ ಇದೆ.',
      'fall_prompt':
          'ಬಿದ್ದಿರುವ ಸಾಧ್ಯತೆ ಕಂಡುಬಂದಿದೆ. ನೀವು ಕ್ಷೇಮವಾಗಿದ್ದೀರಾ? ರದ್ದುಗೊಳಿಸಲು ನಾನು ಕ್ಷೇಮವಾಗಿದ್ದೇನೆ ಒತ್ತಿರಿ, ಅಥವಾ ಈಗಲೇ ಎಸ್‌ಒಎಸ್ ಕಳುಹಿಸಿ.',
      'fall_cancelled':
          'ಸರಿ. ತುರ್ತು ಎಚ್ಚರಿಕೆಯನ್ನು ರದ್ದುಗೊಳಿಸಲಾಗಿದೆ. ನ್ಯಾವಿಕೇನ್ ಸಾಮಾನ್ಯ ಮೇಲ್ವಿಚಾರಣೆಗೆ ಮರಳಿದೆ.',
      'sos_activated':
          'ತುರ್ತು ಎಚ್ಚರಿಕೆ ಸಕ್ರಿಯಗೊಂಡಿದೆ. ತುರ್ತು ವಿವರಗಳಿಗಾಗಿ ಮೊಬೈಲ್ ಪರಿಶೀಲಿಸಿ.',
      'backend_accepted': 'ತುರ್ತು ಸೆಷನ್ ಅನ್ನು ಸರ್ವರ್ ಸ್ವೀಕರಿಸಿದೆ.',
      'telegram_delivered': 'ಆರೈಕೆದಾರರಿಗೆ ಟೆಲಿಗ್ರಾಮ್ ಎಚ್ಚರಿಕೆ ತಲುಪಿದೆ.',
      'telegram_failed':
          'ಟೆಲಿಗ್ರಾಮ್ ಎಚ್ಚರಿಕೆ ಕಳುಹಿಸಲು ವಿಫಲವಾಗಿದೆ. ಇಂಟರ್ನೆಟ್ ಅಥವಾ ಆರೈಕೆದಾರರ ಲಿಂಕ್ ಪರಿಶೀಲಿಸಿ.',
      'gps_acquired': 'ಪ್ರಸ್ತುತ ಜಿಪಿಎಸ್ ಸ್ಥಳ ಲಭ್ಯವಾಗಿದೆ.',
      'gps_unavailable': 'ಜಿಪಿಎಸ್ ಸ್ಥಳ ಪ್ರಸ್ತುತ ಲಭ್ಯವಿಲ್ಲ.',
      'gps_pending': 'ಜಿಪಿಎಸ್ ಸ್ಥಳಕ್ಕಾಗಿ ಕಾಯಲಾಗುತ್ತಿದೆ',
      'assistant_activated': 'ನ್ಯಾವಿಕೇನ್ ಧ್ವನಿ ಸಹಾಯಕ ಸಿದ್ಧವಾಗಿದೆ.',
      'sample_voice': 'ನ್ಯಾವಿಕೇನ್ ಕನ್ನಡ ಧ್ವನಿ ಮಾರ್ಗದರ್ಶನ ಸಕ್ರಿಯವಾಗಿದೆ.',
    },
  };
}
