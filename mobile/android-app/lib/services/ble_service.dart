import 'dart:async';
import 'package:flutter/foundation.dart';
import 'package:flutter_blue_plus/flutter_blue_plus.dart';
import '../core/config/app_config.dart';
import '../models/ble_models.dart';
import 'ble_telemetry_parser.dart';

enum GattDiscoveryState {
  notStarted,
  discovering,
  serviceFound,
  serviceMissing,
  failed,
}

class BleDiagnosticSnapshot {
  const BleDiagnosticSnapshot({
    required this.adapterStateLabel,
    required this.connectionStatus,
    required this.gattDiscoveryState,
    required this.subscribedCharacteristics,
    required this.negotiatedMtu,
    required this.discoveredCount,
    this.connectedDeviceName,
    this.connectedDeviceId,
    this.lastEventSummary,
    this.lastTelemetryAtUtc,
    this.lastProtocolError,
    this.statusMessage,
  });

  final String adapterStateLabel;
  final BleConnectionStatus connectionStatus;
  final GattDiscoveryState gattDiscoveryState;
  final List<String> subscribedCharacteristics;
  final int? negotiatedMtu;
  final int discoveredCount;
  final String? connectedDeviceName;
  final String? connectedDeviceId;
  final String? lastEventSummary;
  final DateTime? lastTelemetryAtUtc;
  final String? lastProtocolError;
  final String? statusMessage;
}

class BleService extends ChangeNotifier {
  BleService();

  final SequenceTracker _sequenceTracker = SequenceTracker();
  final SosEventDeduplicator _sosDeduplicator = SosEventDeduplicator();

  final List<DiscoveredBleDevice> _discoveredDevices = [];
  final Map<String, BluetoothDevice> _rawDevices = {};
  final List<String> _subscribedCharacteristics = [];

  BleConnectionStatus _status = BleConnectionStatus.idle;
  GattDiscoveryState _gattDiscoveryState = GattDiscoveryState.notStarted;
  String _adapterStateLabel = 'UNKNOWN';
  String? _statusMessage;
  String? _connectedDeviceId;
  String? _connectedDeviceName;
  int? _negotiatedMtu;
  bool _userRequestedDisconnect = false;
  bool _isForegroundActive = true;

  BluetoothDevice? _connectedDevice;
  BluetoothCharacteristic? _controlCharacteristic;

  SensorTelemetryFrame? _latestTelemetry;
  EnvironmentStateFrame? _latestEnvironment;
  DeviceStatusFrame? _latestDeviceStatus;
  ButtonEventFrame? _latestButtonEvent;
  AlertEventFrame? _latestAlertEvent;
  AssistantEventFrame? _latestAssistantEvent;
  FallConfirmationFrame? _pendingFallConfirmation;
  final List<String> _recentEvents = <String>[];
  final Set<String> _seenAssistantIds = <String>{};
  String? _lastProtocolError;
  String? _lastEventSummary;
  DateTime? _lastTelemetryAtUtc;
  int _outgoingCommandSeq = 1;

  StreamSubscription<BluetoothAdapterState>? _adapterSub;
  StreamSubscription<List<ScanResult>>? _scanSub;
  StreamSubscription<BluetoothConnectionState>? _connSub;
  final List<StreamSubscription<List<int>>> _charSubs = [];
  Timer? _reconnectTimer;

  void Function(SosEventFrame event)? onValidatedSosEvent;
  void Function(FallConfirmationFrame event)? onFallConfirmationRequired;
  void Function(AlertEventFrame event)? onAlertEvent;
  void Function(AssistantEventFrame event)? onAssistantEvent;
  void Function(BleParseResult result)? onTelemetryForBackend;

  BleConnectionStatus get status => _status;
  GattDiscoveryState get gattDiscoveryState => _gattDiscoveryState;
  String? get statusMessage => _statusMessage;
  String? get connectedDeviceId => _connectedDeviceId;
  String? get connectedDeviceName => _connectedDeviceName;
  List<DiscoveredBleDevice> get discoveredDevices =>
      List.unmodifiable(_discoveredDevices);
  List<String> get subscribedCharacteristics =>
      List.unmodifiable(_subscribedCharacteristics);
  int? get negotiatedMtu => _negotiatedMtu;
  SensorTelemetryFrame? get latestTelemetry => _latestTelemetry;
  EnvironmentStateFrame? get latestEnvironment => _latestEnvironment;
  DeviceStatusFrame? get latestDeviceStatus => _latestDeviceStatus;
  ButtonEventFrame? get latestButtonEvent => _latestButtonEvent;
  AlertEventFrame? get latestAlertEvent => _latestAlertEvent;
  AssistantEventFrame? get latestAssistantEvent => _latestAssistantEvent;
  FallConfirmationFrame? get pendingFallConfirmation =>
      _pendingFallConfirmation;
  List<String> get recentEvents => List.unmodifiable(_recentEvents);
  String? get lastProtocolError => _lastProtocolError;
  String? get lastEventSummary => _lastEventSummary;
  DateTime? get lastTelemetryAtUtc => _lastTelemetryAtUtc;
  bool get isTelemetryFresh =>
      _lastTelemetryAtUtc != null &&
      DateTime.now().toUtc().difference(_lastTelemetryAtUtc!) <=
          const Duration(seconds: 15);
  bool get hasImuFallDetector => _latestDeviceStatus?.mpuAvailable == true;
  bool get isConnected =>
      _status == BleConnectionStatus.connected ||
      _status == BleConnectionStatus.notificationsSubscribed ||
      _status == BleConnectionStatus.liveTelemetry;

  BleDiagnosticSnapshot get diagnostics => BleDiagnosticSnapshot(
        adapterStateLabel: _adapterStateLabel,
        connectionStatus: _status,
        gattDiscoveryState: _gattDiscoveryState,
        subscribedCharacteristics: subscribedCharacteristics,
        negotiatedMtu: _negotiatedMtu,
        discoveredCount: _discoveredDevices.length,
        connectedDeviceName: _connectedDeviceName,
        connectedDeviceId: _connectedDeviceId,
        lastEventSummary: _lastEventSummary,
        lastTelemetryAtUtc: _lastTelemetryAtUtc,
        lastProtocolError: _lastProtocolError,
        statusMessage: _statusMessage,
      );

  void setForegroundActive(bool active) {
    _isForegroundActive = active;
    if (!active) {
      _reconnectTimer?.cancel();
      stopScan();
    }
  }

  Future<void> initializeAdapterListener() async {
    await _adapterSub?.cancel();
    _adapterSub = FlutterBluePlus.adapterState.listen((state) {
      _adapterStateLabel = state.name.toUpperCase();
      if (state == BluetoothAdapterState.unavailable) {
        _setStatus(
          BleConnectionStatus.bluetoothUnavailable,
          'Bluetooth LE is unavailable on this device.',
        );
      } else if (state == BluetoothAdapterState.off) {
        _setStatus(
          BleConnectionStatus.bluetoothDisabled,
          'Bluetooth is turned off. Enable Bluetooth to connect to NAVICANE.',
        );
      } else if (state == BluetoothAdapterState.on &&
          (_status == BleConnectionStatus.bluetoothDisabled ||
              _status == BleConnectionStatus.bluetoothUnavailable)) {
        _setStatus(BleConnectionStatus.idle, 'Bluetooth is ready.');
      } else {
        notifyListeners();
      }
    });
  }

  Future<void> startScan({Duration timeout = const Duration(seconds: 12)}) async {
    if (!_isForegroundActive) return;

    final adapterState = await FlutterBluePlus.adapterState.first;
    _adapterStateLabel = adapterState.name.toUpperCase();
    if (adapterState != BluetoothAdapterState.on) {
      _setStatus(
        BleConnectionStatus.bluetoothDisabled,
        'Enable Bluetooth before scanning for NAVICANE.',
      );
      return;
    }

    _discoveredDevices.clear();
    _rawDevices.clear();
    _setStatus(
      BleConnectionStatus.scanning,
      'Scanning for NAVICANE ESP32 cane...',
    );

    await _scanSub?.cancel();
    _scanSub = FlutterBluePlus.scanResults.listen((results) {
      for (final result in results) {
        final dev = result.device;
        final name = result.advertisementData.advName.isNotEmpty
            ? result.advertisementData.advName
            : (dev.platformName.isNotEmpty ? dev.platformName : 'Unknown BLE Device');
        final advUuids = result.advertisementData.serviceUuids
            .map((u) => u.str.toLowerCase())
            .toList();
        final matchesService = advUuids.contains(AppConfig.bleServiceUuid) ||
            name.toLowerCase().contains('navicane');

        _rawDevices[dev.remoteId.str] = dev;
        final idx = _discoveredDevices.indexWhere((d) => d.id == dev.remoteId.str);
        final item = DiscoveredBleDevice(
          id: dev.remoteId.str,
          name: name,
          rssi: result.rssi,
          advertisesNavicaneService: matchesService,
        );
        if (idx >= 0) {
          _discoveredDevices[idx] = item;
        } else {
          _discoveredDevices.add(item);
        }
      }
      _discoveredDevices.sort((a, b) {
        if (a.advertisesNavicaneService != b.advertisesNavicaneService) {
          return a.advertisesNavicaneService ? -1 : 1;
        }
        return b.rssi.compareTo(a.rssi);
      });
      notifyListeners();
    });

    try {
      await FlutterBluePlus.startScan(timeout: timeout);
    } catch (e) {
      _setStatus(
        BleConnectionStatus.failed,
        'BLE scan failed: $e',
      );
      return;
    }

    if (_status == BleConnectionStatus.scanning) {
      _setStatus(
        _discoveredDevices.isEmpty
            ? BleConnectionStatus.idle
            : BleConnectionStatus.discovered,
        _discoveredDevices.isEmpty
            ? 'No NAVICANE devices found nearby.'
            : 'Found ${_discoveredDevices.length} BLE device(s). Tap Connect.',
      );
    }
  }

  Future<void> stopScan() async {
    try {
      await FlutterBluePlus.stopScan();
    } catch (_) {}
    await _scanSub?.cancel();
    _scanSub = null;
    if (_status == BleConnectionStatus.scanning) {
      _setStatus(BleConnectionStatus.idle, 'Scan stopped.');
    }
  }

  Future<void> connectToDevice(String deviceId) async {
    final device = _rawDevices[deviceId];
    if (device == null) {
      _setStatus(
        BleConnectionStatus.failed,
        'Selected device is no longer in scan cache. Scan again.',
      );
      return;
    }

    _userRequestedDisconnect = false;
    _reconnectTimer?.cancel();
    await stopScan();

    _connectedDevice = device;
    _connectedDeviceId = device.remoteId.str;
    _connectedDeviceName =
        device.platformName.isNotEmpty ? device.platformName : 'NAVICANE-Cane';
    _gattDiscoveryState = GattDiscoveryState.notStarted;
    _subscribedCharacteristics.clear();
    _negotiatedMtu = null;
    _sequenceTracker.reset();
    _sosDeduplicator.reset();

    _setStatus(
      BleConnectionStatus.connecting,
      'Connecting to $_connectedDeviceName...',
    );

    await _connSub?.cancel();
    _connSub = device.connectionState.listen((connState) {
      if (connState == BluetoothConnectionState.disconnected &&
          !_userRequestedDisconnect &&
          isConnected) {
        _handleUnexpectedDisconnect();
      }
    });

    try {
      await device.connect(timeout: const Duration(seconds: 15), autoConnect: false);
      try {
        _negotiatedMtu = await device.requestMtu(AppConfig.bleTargetMtu);
      } catch (_) {
        _negotiatedMtu = null;
      }

      _gattDiscoveryState = GattDiscoveryState.discovering;
      _setStatus(
        BleConnectionStatus.discoveringServices,
        'Discovering NAVICANE GATT services (FE60–FE65)...',
      );

      final services = await device.discoverServices();
      final navicaneService = services.cast<BluetoothService?>().firstWhere(
            (s) => s?.uuid.str.toLowerCase() == AppConfig.bleServiceUuid,
            orElse: () => null,
          );

      if (navicaneService == null) {
        _gattDiscoveryState = GattDiscoveryState.serviceMissing;
        await disconnect();
        _setStatus(
          BleConnectionStatus.failed,
          'Connected device does not expose NAVICANE service FE60.',
        );
        return;
      }

      _gattDiscoveryState = GattDiscoveryState.serviceFound;
      await _clearCharacteristicSubscriptions();

      bool subscribedTelemetry = false;
      bool subscribedSos = false;
      for (final char in navicaneService.characteristics) {
        final uuid = char.uuid.str.toLowerCase();
        if (uuid == AppConfig.charDeviceControlUuid) {
          _controlCharacteristic = char;
        } else if (uuid == AppConfig.charSensorTelemetryUuid ||
            uuid == AppConfig.charDeviceStatusUuid ||
            uuid == AppConfig.charSosEventUuid ||
            uuid == AppConfig.charButtonEventUuid) {
          if (char.properties.notify || char.properties.indicate) {
            await char.setNotifyValue(true);
            final sub = char.onValueReceived.listen(_handleCharacteristicBytes);
            _charSubs.add(sub);
            _subscribedCharacteristics.add(_labelForCharUuid(uuid));
            if (uuid == AppConfig.charSensorTelemetryUuid) {
              subscribedTelemetry = true;
            }
            if (uuid == AppConfig.charSosEventUuid) {
              subscribedSos = true;
            }
          }
        }
      }

      if (!subscribedTelemetry || !subscribedSos) {
        await disconnect();
        _setStatus(
          BleConnectionStatus.failed,
          'Required NAVICANE GATT characteristics (FE61 / FE64) missing.',
        );
        return;
      }

      _setStatus(
        BleConnectionStatus.notificationsSubscribed,
        'Notifications subscribed on $_connectedDeviceName. Waiting for live telemetry...',
      );
    } catch (e) {
      _gattDiscoveryState = GattDiscoveryState.failed;
      _setStatus(
        BleConnectionStatus.failed,
        'BLE connection error: $e',
      );
    }
  }

  String _labelForCharUuid(String uuid) {
    if (uuid == AppConfig.charSensorTelemetryUuid) return 'FE61 SENSOR_TELEMETRY';
    if (uuid == AppConfig.charDeviceStatusUuid) return 'FE63 DEVICE_STATUS';
    if (uuid == AppConfig.charSosEventUuid) return 'FE64 SOS_EVENT';
    if (uuid == AppConfig.charButtonEventUuid) return 'FE65 BUTTON_EVENT';
    return uuid;
  }

  void _handleCharacteristicBytes(List<int> bytes) {
    final parsed = BleTelemetryParser.parseBytes(bytes);
    if (!parsed.ok) {
      _lastProtocolError = parsed.errorCode;
      notifyListeners();
      return;
    }

    final seq = parsed.seq!;
    if (!_sequenceTracker.accept(seq)) {
      return;
    }

    _lastEventSummary = '${parsed.type} (seq $seq)';
    _lastTelemetryAtUtc = DateTime.now().toUtc();
    _recentEvents.insert(
      0,
      '${_lastTelemetryAtUtc!.toIso8601String()} · ${parsed.type} (seq $seq)',
    );
    if (_recentEvents.length > 30) {
      _recentEvents.removeLast();
    }

    switch (parsed.type) {
      case 'SENSOR_TELEMETRY':
        _latestTelemetry = parsed.telemetry;
        if (_status != BleConnectionStatus.liveTelemetry) {
          _status = BleConnectionStatus.liveTelemetry;
          _statusMessage = 'Live telemetry active from $_connectedDeviceName.';
        }
        onTelemetryForBackend?.call(parsed);
        break;
      case 'ENVIRONMENT_STATE':
        _latestEnvironment = parsed.environment;
        if (_status != BleConnectionStatus.liveTelemetry) {
          _status = BleConnectionStatus.liveTelemetry;
          _statusMessage = 'Live telemetry active from $_connectedDeviceName.';
        }
        onTelemetryForBackend?.call(parsed);
        break;
      case 'DEVICE_STATUS':
        _latestDeviceStatus = parsed.deviceStatus;
        if (_status != BleConnectionStatus.liveTelemetry) {
          _status = BleConnectionStatus.liveTelemetry;
          _statusMessage = 'Live telemetry active from $_connectedDeviceName.';
        }
        onTelemetryForBackend?.call(parsed);
        break;
      case 'BUTTON_EVENT':
        _latestButtonEvent = parsed.buttonEvent;
        final btn = parsed.buttonEvent;
        if (btn != null &&
            (btn.eventName.toUpperCase().contains('ASSISTANT') ||
                (btn.command ?? '').toUpperCase().contains('ASSISTANT'))) {
          final id = btn.eventId ?? 'btn-${btn.seq}';
          if (_seenAssistantIds.add(id)) {
            final evt = AssistantEventFrame(
              version: btn.version,
              seq: btn.seq,
              deviceTimestampMs: btn.deviceTimestampMs,
              eventId: id,
              action: btn.command ?? btn.eventName,
            );
            _latestAssistantEvent = evt;
            onAssistantEvent?.call(evt);
          }
        }
        onTelemetryForBackend?.call(parsed);
        break;
      case 'ALERT_EVENT':
        final alert = parsed.alertEvent;
        if (alert != null) {
          _latestAlertEvent = alert;
          onAlertEvent?.call(alert);
        }
        break;
      case 'ASSISTANT_EVENT':
        final assist = parsed.assistantEvent;
        if (assist != null && _seenAssistantIds.add(assist.eventId)) {
          _latestAssistantEvent = assist;
          onAssistantEvent?.call(assist);
        }
        break;
      case 'FALL_CONFIRMATION_REQUIRED':
        _pendingFallConfirmation = parsed.fallConfirmation;
        if (_pendingFallConfirmation != null) {
          onFallConfirmationRequired?.call(_pendingFallConfirmation!);
        }
        break;
      case 'SOS_EVENT':
        final sos = parsed.sosEvent;
        if (sos != null && _sosDeduplicator.shouldProcess(sos)) {
          _pendingFallConfirmation = null;
          onValidatedSosEvent?.call(sos);
        }
        break;
    }
    notifyListeners();
  }

  Future<bool> sendResetNormalCommand() async {
    final char = _controlCharacteristic;
    if (char == null || !isConnected) return false;
    final bytes = BleTelemetryParser.encodeDeviceControlCommand(
      command: 'RESET_NORMAL',
      seq: _outgoingCommandSeq++,
      tsMs: DateTime.now().millisecondsSinceEpoch,
    );
    try {
      await char.write(
        bytes,
        withoutResponse:
            !char.properties.write && char.properties.writeWithoutResponse,
      );
      return true;
    } catch (_) {
      return false;
    }
  }

  Future<bool> sendFallCommand(String command, {String? eventId}) async {
    final char = _controlCharacteristic;
    if (char == null || !isConnected) return false;
    if (command != 'FALL_OK' && command != 'FALL_SOS') return false;

    final bytes = BleTelemetryParser.encodeDeviceControlCommand(
      command: command,
      seq: _outgoingCommandSeq++,
      tsMs: DateTime.now().millisecondsSinceEpoch,
      eventId: eventId,
    );
    try {
      await char.write(
        bytes,
        withoutResponse: !char.properties.write && char.properties.writeWithoutResponse,
      );
      if (command == 'FALL_OK') {
        _pendingFallConfirmation = null;
        notifyListeners();
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  void _handleUnexpectedDisconnect() {
    _controlCharacteristic = null;
    _subscribedCharacteristics.clear();
    _setStatus(
      BleConnectionStatus.reconnecting,
      'ESP32 disconnected. Attempting foreground reconnect...',
    );

    if (!_isForegroundActive || _connectedDeviceId == null) return;
    _reconnectTimer?.cancel();
    _reconnectTimer = Timer(const Duration(seconds: 3), () {
      if (_isForegroundActive &&
          !_userRequestedDisconnect &&
          _connectedDeviceId != null) {
        connectToDevice(_connectedDeviceId!);
      }
    });
  }

  Future<void> disconnect() async {
    _userRequestedDisconnect = true;
    _reconnectTimer?.cancel();
    await _clearCharacteristicSubscriptions();
    _subscribedCharacteristics.clear();
    await _connSub?.cancel();
    _connSub = null;
    try {
      await _connectedDevice?.disconnect();
    } catch (_) {}
    _controlCharacteristic = null;
    _setStatus(BleConnectionStatus.disconnected, 'Disconnected from ESP32.');
  }

  Future<void> _clearCharacteristicSubscriptions() async {
    for (final sub in _charSubs) {
      await sub.cancel();
    }
    _charSubs.clear();
  }

  void _setStatus(BleConnectionStatus status, String message) {
    _status = status;
    _statusMessage = message;
    notifyListeners();
  }

  @override
  void dispose() {
    _reconnectTimer?.cancel();
    _adapterSub?.cancel();
    _scanSub?.cancel();
    _connSub?.cancel();
    for (final sub in _charSubs) {
      sub.cancel();
    }
    super.dispose();
  }
}
