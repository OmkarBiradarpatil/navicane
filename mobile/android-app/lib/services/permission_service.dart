import 'package:flutter/foundation.dart';
import 'package:permission_handler/permission_handler.dart';

enum AppPermissionGrant {
  granted,
  denied,
  permanentlyDenied,
}

class PermissionSnapshot {
  const PermissionSnapshot({
    required this.bluetoothScan,
    required this.bluetoothConnect,
    required this.locationForeground,
  });

  const PermissionSnapshot.initial()
      : bluetoothScan = AppPermissionGrant.denied,
        bluetoothConnect = AppPermissionGrant.denied,
        locationForeground = AppPermissionGrant.denied;

  final AppPermissionGrant bluetoothScan;
  final AppPermissionGrant bluetoothConnect;
  final AppPermissionGrant locationForeground;

  bool get isBluetoothReady =>
      bluetoothScan == AppPermissionGrant.granted &&
      bluetoothConnect == AppPermissionGrant.granted;

  bool get isLocationReady =>
      locationForeground == AppPermissionGrant.granted;

  bool get isAllReady => isBluetoothReady && isLocationReady;

  bool get hasAnyPermanentDenial =>
      bluetoothScan == AppPermissionGrant.permanentlyDenied ||
      bluetoothConnect == AppPermissionGrant.permanentlyDenied ||
      locationForeground == AppPermissionGrant.permanentlyDenied;
}

abstract class PermissionPlatformAdapter {
  Future<PermissionStatus> status(Permission permission);
  Future<Map<Permission, PermissionStatus>> request(List<Permission> permissions);
  Future<bool> openSettings();
}

class DefaultPermissionPlatformAdapter implements PermissionPlatformAdapter {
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

  Future<PermissionSnapshot> refreshStatuses() async {
    _isChecking = true;
    notifyListeners();
    try {
      final scan = await _adapter.status(Permission.bluetoothScan);
      final connect = await _adapter.status(Permission.bluetoothConnect);
      final location = await _adapter.status(Permission.locationWhenInUse);

      _snapshot = PermissionSnapshot(
        bluetoothScan: mapStatus(scan),
        bluetoothConnect: mapStatus(connect),
        locationForeground: mapStatus(location),
      );
      return _snapshot;
    } finally {
      _isChecking = false;
      notifyListeners();
    }
  }

  Future<PermissionSnapshot> requestBluetoothPermissions() async {
    await _adapter.request([
      Permission.bluetoothScan,
      Permission.bluetoothConnect,
    ]);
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
