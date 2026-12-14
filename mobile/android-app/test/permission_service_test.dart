import 'package:flutter_test/flutter_test.dart';
import 'package:navicane_android/services/permission_service.dart';
import 'package:permission_handler/permission_handler.dart';

class _FakePermAdapter implements PermissionPlatformAdapter {
  final Map<Permission, PermissionStatus> statuses = {
    Permission.bluetoothScan: PermissionStatus.denied,
    Permission.bluetoothConnect: PermissionStatus.denied,
    Permission.locationWhenInUse: PermissionStatus.denied,
  };
  bool settingsOpened = false;

  @override
  Future<PermissionStatus> status(Permission permission) async =>
      statuses[permission] ?? PermissionStatus.denied;

  @override
  Future<Map<Permission, PermissionStatus>> request(
      List<Permission> permissions) async {
    return {for (final p in permissions) p: statuses[p] ?? PermissionStatus.denied};
  }

  @override
  Future<bool> openSettings() async {
    settingsOpened = true;
    return true;
  }
}

void main() {
  test('PermissionService tracks granted, denied, and permanentlyDenied accurately', () async {
    final adapter = _FakePermAdapter();
    final service = PermissionService(adapter: adapter);

    var snap = await service.refreshStatuses();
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
}
