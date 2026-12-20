import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/services/permission_service.dart';
import 'package:permission_handler/permission_handler.dart';

class _FakePermAdapter implements PermissionPlatformAdapter {
  int sdkInt = 34;
  final Map<Permission, PermissionStatus> statuses = {
    Permission.bluetoothScan: PermissionStatus.denied,
    Permission.bluetoothConnect: PermissionStatus.denied,
    Permission.bluetooth: PermissionStatus.denied,
    Permission.locationWhenInUse: PermissionStatus.denied,
    Permission.locationAlways: PermissionStatus.denied,
    Permission.systemAlertWindow: PermissionStatus.denied,
  };
  bool settingsOpened = false;

  @override
  Future<int> getAndroidSdkInt() async => sdkInt;

  @override
  Future<PermissionStatus> status(Permission permission) async =>
      statuses[permission] ?? PermissionStatus.denied;

  @override
  Future<Map<Permission, PermissionStatus>> request(
      List<Permission> permissions) async {
    return {
      for (final p in permissions) p: statuses[p] ?? PermissionStatus.denied
    };
  }

  @override
  Future<bool> openSettings() async {
    settingsOpened = true;
    return true;
  }
}

void main() {
  test('PermissionService tracks Android 12+ granted, denied, and permanentlyDenied', () async {
    final adapter = _FakePermAdapter()..sdkInt = 34;
    final service = PermissionService(adapter: adapter);

    var snap = await service.refreshStatuses();
    expect(snap.isAndroid12OrHigher, isTrue);
    expect(snap.isAllReady, isFalse);

    adapter.statuses[Permission.bluetoothScan] = PermissionStatus.granted;
    adapter.statuses[Permission.bluetoothConnect] = PermissionStatus.granted;
    adapter.statuses[Permission.locationWhenInUse] =
        PermissionStatus.permanentlyDenied;

    snap = await service.refreshStatuses();
    expect(snap.isBluetoothReady, isTrue);
    expect(snap.isLocationReady, isFalse);
    expect(snap.hasAnyPermanentDenial, isTrue);
    expect(snap.isAllReady, isFalse);

    await service.openAndroidSettings();
    expect(adapter.settingsOpened, isTrue);
  });

  test('PermissionService requires location for BLE on Android 11 and earlier', () async {
    final adapter = _FakePermAdapter()..sdkInt = 30;
    adapter.statuses[Permission.bluetooth] = PermissionStatus.granted;
    adapter.statuses[Permission.locationWhenInUse] = PermissionStatus.denied;
    final service = PermissionService(adapter: adapter);

    var snap = await service.refreshStatuses();
    expect(snap.isAndroid12OrHigher, isFalse);
    expect(snap.isBluetoothReady, isFalse);

    adapter.statuses[Permission.locationWhenInUse] = PermissionStatus.granted;
    adapter.statuses[Permission.locationAlways] = PermissionStatus.granted;
    snap = await service.refreshStatuses();
    expect(snap.isBluetoothReady, isTrue);
    expect(snap.isLocationAlwaysReady, isTrue);
    expect(snap.isAllReady, isTrue);
  });
}
