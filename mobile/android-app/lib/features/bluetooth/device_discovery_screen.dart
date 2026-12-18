import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/ble_models.dart';
import '../../services/api_client.dart';
import '../../services/ble_service.dart';
import '../../services/permission_service.dart';
import '../../shared/widgets/status_badge.dart';
import '../device/live_device_status_screen.dart';
import '../permissions/permissions_screen.dart';
import 'ble_diagnostics_screen.dart';

class DeviceDiscoveryScreen extends StatelessWidget {
  const DeviceDiscoveryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final ble = context.watch<BleService>();
    final perms = context.watch<PermissionService>().snapshot;
    final api = context.watch<NavicaneApiClient>();

    return Scaffold(
      appBar: AppBar(
        title: const Text('ESP32 Cane Bluetooth'),
        actions: [
          IconButton(
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute<void>(
                  builder: (_) => const BleDiagnosticsScreen(),
                ),
              );
            },
            icon: const Icon(Icons.troubleshoot_outlined),
            tooltip: 'BLE Diagnostics',
          ),
          if (ble.isConnected)
            TextButton.icon(
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const LiveDeviceStatusScreen(),
                  ),
                );
              },
              icon: const Icon(Icons.sensors),
              label: const Text('Sensors'),
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _ConnectionStatusCard(
              ble: ble,
              pairedDeviceId: api.pairedDeviceId,
              onPairToBackend: api.isAuthenticated && ble.connectedDeviceId != null
                  ? () async {
                      try {
                        final device = await api.pairDevice(
                          deviceIdentifier: ble.connectedDeviceId!,
                          label: ble.connectedDeviceName ?? 'NAVICANE-Cane',
                        );
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(
                              content: Text(
                                'Cane registered (${device.deviceIdentifier}).',
                              ),
                            ),
                          );
                        }
                      } catch (e) {
                        if (context.mounted) {
                          ScaffoldMessenger.of(context).showSnackBar(
                            SnackBar(content: Text('Device pairing error: $e')),
                          );
                        }
                      }
                    }
                  : null,
            ),
            const SizedBox(height: 16),
            if (!perms.isBluetoothReady)
              Card(
                color: NavicaneColors.warningSoft,
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Bluetooth Permissions Required',
                        style: TextStyle(fontWeight: FontWeight.w700),
                      ),
                      const SizedBox(height: 6),
                      const Text(
                        'Grant Bluetooth permissions before scanning for your ESP32 cane.',
                      ),
                      const SizedBox(height: 10),
                      ElevatedButton(
                        onPressed: () {
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => const PermissionsScreen(),
                            ),
                          );
                        },
                        child: const Text('Manage Permissions'),
                      ),
                    ],
                  ),
                ),
              )
            else ...[
              Row(
                children: [
                  Expanded(
                    child: ElevatedButton.icon(
                      onPressed: ble.status == BleConnectionStatus.scanning
                          ? ble.stopScan
                          : () => ble.startScan(),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: NavicaneColors.primary,
                        foregroundColor: Colors.white,
                      ),
                      icon: Icon(
                        ble.status == BleConnectionStatus.scanning
                            ? Icons.stop
                            : Icons.bluetooth_searching,
                      ),
                      label: Text(
                        ble.status == BleConnectionStatus.scanning
                            ? 'Stop Scanning'
                            : 'Scan for NAVICANE ESP32',
                      ),
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              const Text(
                'Discovered Devices',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: NavicaneColors.inkPrimary,
                ),
              ),
              const SizedBox(height: 8),
              if (ble.discoveredDevices.isEmpty)
                const Card(
                  child: Padding(
                    padding: EdgeInsets.all(20),
                    child: Text(
                      'No BLE devices discovered yet. Power on your NAVICANE ESP32 cane and tap Scan.',
                      style: TextStyle(color: NavicaneColors.inkSecondary),
                    ),
                  ),
                )
              else
                ...ble.discoveredDevices.map(
                  (device) => Padding(
                    padding: const EdgeInsets.only(bottom: 10),
                    child: Card(
                      child: ListTile(
                        contentPadding: const EdgeInsets.symmetric(
                          horizontal: 16,
                          vertical: 8,
                        ),
                        leading: Icon(
                          Icons.bluetooth,
                          color: device.advertisesNavicaneService
                              ? NavicaneColors.primary
                              : NavicaneColors.inkSecondary,
                        ),
                        title: Text(
                          device.name,
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        subtitle: Text(
                          'ID: ${device.id} • RSSI: ${device.rssi} dBm'
                          '${device.advertisesNavicaneService ? ' • NAVICANE GATT FE60' : ''}',
                        ),
                        trailing: ElevatedButton(
                          onPressed: ble.status == BleConnectionStatus.connecting
                              ? null
                              : () => ble.connectToDevice(device.id),
                          child: const Text('Connect'),
                        ),
                      ),
                    ),
                  ),
                ),
            ],
          ],
        ),
      ),
    );
  }
}

class _ConnectionStatusCard extends StatelessWidget {
  const _ConnectionStatusCard({
    required this.ble,
    this.pairedDeviceId,
    this.onPairToBackend,
  });

  final BleService ble;
  final String? pairedDeviceId;
  final VoidCallback? onPairToBackend;

  @override
  Widget build(BuildContext context) {
    final (label, tone) = switch (ble.status) {
      BleConnectionStatus.liveTelemetry => ble.isTelemetryFresh
          ? ('LIVE TELEMETRY', BadgeTone.success)
          : ('TELEMETRY STALE', BadgeTone.warning),
      BleConnectionStatus.connected => ('GATT CONNECTED', BadgeTone.info),
      BleConnectionStatus.notificationsSubscribed =>
        ('NOTIFICATIONS SUBSCRIBED', BadgeTone.info),
      BleConnectionStatus.discovered => ('DEVICE DISCOVERED', BadgeTone.info),
      BleConnectionStatus.scanning ||
      BleConnectionStatus.connecting ||
      BleConnectionStatus.discoveringServices ||
      BleConnectionStatus.reconnecting =>
        (ble.status.name.toUpperCase(), BadgeTone.info),
      BleConnectionStatus.bluetoothDisabled ||
      BleConnectionStatus.bluetoothUnavailable ||
      BleConnectionStatus.permissionRequired ||
      BleConnectionStatus.failed =>
        (ble.status.name.toUpperCase(), BadgeTone.danger),
      BleConnectionStatus.idle ||
      BleConnectionStatus.disconnected =>
        (ble.status.name.toUpperCase(), BadgeTone.neutral),
    };

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                const Expanded(
                  child: Text(
                    'BLE Connection State',
                    style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                  ),
                ),
                StatusBadge(label: label, tone: tone),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              ble.statusMessage ?? 'Ready to scan for NAVICANE ESP32.',
              style: const TextStyle(color: NavicaneColors.inkSecondary),
            ),
            if (ble.connectedDeviceName != null) ...[
              const SizedBox(height: 8),
              Text(
                'Device: ${ble.connectedDeviceName} (${ble.connectedDeviceId})',
                style: const TextStyle(fontSize: 13, fontWeight: FontWeight.w600),
              ),
            ],
            if (pairedDeviceId != null) ...[
              const SizedBox(height: 4),
              Text(
                'Backend Device ID: $pairedDeviceId',
                style: const TextStyle(fontSize: 12, color: NavicaneColors.success),
              ),
            ],
            if (ble.isConnected) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 8,
                runSpacing: 8,
                children: [
                  OutlinedButton.icon(
                    onPressed: ble.disconnect,
                    icon: const Icon(Icons.bluetooth_disabled),
                    label: const Text('Disconnect'),
                  ),
                  if (onPairToBackend != null)
                    ElevatedButton.icon(
                      onPressed: onPairToBackend,
                      icon: const Icon(Icons.cloud_done_outlined),
                      label: const Text('Register Device'),
                    ),
                ],
              ),
            ],
          ],
        ),
      ),
    );
  }
}
