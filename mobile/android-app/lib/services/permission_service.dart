import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:permission_handler/permission_handler.dart';

enum AppPermissionGrant {
  granted,
  denied,
  permanentlyDenied,
}

class PermissionSnapshot {
  const PermissionSnapshot({
    required this.androidSdkInt,
    required this.bluetoothScan,
    required this.bluetoothConnect,
    required this.legacyBluetooth,
    required this.locationForeground,
  });

  const PermissionSnapshot.initial({this.androidSdkInt = 31})
      : bluetoothScan = AppPermissionGrant.denied,
        bluetoothConnect = AppPermissionGrant.denied,
        legacyBluetooth = AppPermissionGrant.denied,
        locationForeground = AppPermissionGrant.denied;

  final int androidSdkInt;
  final AppPermissionGrant bluetoothScan;
  final AppPermissionGrant bluetoothConnect;
  final AppPermissionGrant legacyBluetooth;
  final AppPermissionGrant locationForeground;

  bool get isAndroid12OrHigher => androidSdkInt >= 31;

  bool get isBluetoothReady {
    if (isAndroid12OrHigher) {
      return bluetoothScan == AppPermissionGrant.granted &&
          bluetoothConnect == AppPermissionGrant.granted;
    }
    // Android 11 and earlier require location permission for BLE scanning.
    return legacyBluetooth == AppPermissionGrant.granted &&
        locationForeground == AppPermissionGrant.granted;
  }

  bool get isLocationReady =>
      locationForeground == AppPermissionGrant.granted;

  bool get isAllReady => isBluetoothReady && isLocationReady;

  bool get hasAnyPermanentDenial {
    if (isAndroid12OrHigher) {
      return bluetoothScan == AppPermissionGrant.permanentlyDenied ||
          bluetoothConnect == AppPermissionGrant.permanentlyDenied ||
          locationForeground == AppPermissionGrant.permanentlyDenied;
    }
    return legacyBluetooth == AppPermissionGrant.permanentlyDenied ||
        locationForeground == AppPermissionGrant.permanentlyDenied;
  }
}

abstract class PermissionPlatformAdapter {
  Future<int> getAndroidSdkInt();
  Future<PermissionStatus> status(Permission permission);
  Future<Map<Permission, PermissionStatus>> request(List<Permission> permissions);
  Future<bool> openSettings();
}

class DefaultPermissionPlatformAdapter implements PermissionPlatformAdapter {
  static const MethodChannel _channel = MethodChannel('com.navicane.app/platform');

  @override
  Future<int> getAndroidSdkInt() async {
    try {
      final sdk = await _channel.invokeMethod<int>('getSdkInt');
      return sdk ?? 31;
    } catch (_) {
      return 31;
    }
  }

  @override
  Future<PermissionStatus> status(Permission permission) => permission.status;

  @override
  Future<Map<Permission, PermissionStatus>> request(
    List<Permission> permissions,
  ) =>
      permissions.request();

  @override
  Future<bool> openSettings() => openAppSettings();
}

class PermissionService extends ChangeNotifier {
  PermissionService({PermissionPlatformAdapter? adapter})
      : _adapter = adapter ?? DefaultPermissionPlatformAdapter();

  final PermissionPlatformAdapter _adapter;
  PermissionSnapshot _snapshot = const PermissionSnapshot.initial();
  bool _isChecking = false;
  int? _cachedSdkInt;

  PermissionSnapshot get snapshot => _snapshot;
  bool get isChecking => _isChecking;

  static AppPermissionGrant mapStatus(PermissionStatus status) {
    if (status.isGranted || status.isLimited) {
      return AppPermissionGrant.granted;
    }
    if (status.isPermanentlyDenied || status.isRestricted) {
      return AppPermissionGrant.permanentlyDenied;
    }
    return AppPermissionGrant.denied;
  }

  Future<int> _getSdkInt() async {
    _cachedSdkInt ??= await _adapter.getAndroidSdkInt();
    return _cachedSdkInt!;
  }

  Future<PermissionSnapshot> refreshStatuses() async {
    _isChecking = true;
    notifyListeners();
    try {
      final sdkInt = await _getSdkInt();
      final location = await _adapter.status(Permission.locationWhenInUse);

      if (sdkInt >= 31) {
        final scan = await _adapter.status(Permission.bluetoothScan);
        final connect = await _adapter.status(Permission.bluetoothConnect);
        _snapshot = PermissionSnapshot(
          androidSdkInt: sdkInt,
          bluetoothScan: mapStatus(scan),
          bluetoothConnect: mapStatus(connect),
          legacyBluetooth: AppPermissionGrant.granted,
          locationForeground: mapStatus(location),
        );
      } else {
        final legacyBt = await _adapter.status(Permission.bluetooth);
        _snapshot = PermissionSnapshot(
          androidSdkInt: sdkInt,
          bluetoothScan: AppPermissionGrant.granted,
          bluetoothConnect: AppPermissionGrant.granted,
          legacyBluetooth: mapStatus(legacyBt),
          locationForeground: mapStatus(location),
        );
      }
      return _snapshot;
    } finally {
      _isChecking = false;
      notifyListeners();
    }
  }

  Future<PermissionSnapshot> requestBluetoothPermissions() async {
    final sdkInt = await _getSdkInt();
    if (sdkInt >= 31) {
      await _adapter.request([
        Permission.bluetoothScan,
        Permission.bluetoothConnect,
      ]);
    } else {
      await _adapter.request([
        Permission.bluetooth,
        Permission.locationWhenInUse,
      ]);
    }
    return refreshStatuses();
  }

  Future<PermissionSnapshot> requestLocationPermission() async {
    // Foreground-only: requests coarse + fine together without ACCESS_BACKGROUND_LOCATION.
    await _adapter.request([
      Permission.locationWhenInUse,
    ]);
    return refreshStatuses();
  }

  Future<bool> openAndroidSettings() => _adapter.openSettings();
}
