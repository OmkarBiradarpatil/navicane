import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../services/ble_service.dart';
import '../../services/permission_service.dart';

class BleDiagnosticsScreen extends StatelessWidget {
  const BleDiagnosticsScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final ble = context.watch<BleService>();
    final perms = context.watch<PermissionService>().snapshot;
    final diag = ble.diagnostics;

    return Scaffold(
      appBar: AppBar(title: const Text('BLE Diagnostics (GATT v1)')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            _DiagRowCard(
              title: 'Adapter & Permissions',
              rows: [
                ('Bluetooth Adapter', diag.adapterStateLabel),
                (
                  'Permission State',
                  perms.isBluetoothReady ? 'GRANTED' : 'MISSING / DENIED',
                ),
                ('Android SDK Level', 'API ${perms.androidSdkInt}'),
              ],
            ),
            const SizedBox(height: 12),
            _DiagRowCard(
              title: 'Scan & Connection',
              rows: [
                ('Connection State', diag.connectionStatus.name.toUpperCase()),
                ('Discovered Devices', '${diag.discoveredCount}'),
                (
                  'Device Identity',
                  diag.connectedDeviceName != null
                      ? '${diag.connectedDeviceName} (${diag.connectedDeviceId})'
                      : 'None',
                ),
                (
                  'Negotiated MTU',
                  diag.negotiatedMtu != null ? '${diag.negotiatedMtu} bytes' : '—',
                ),
              ],
            ),
            const SizedBox(height: 12),
            _DiagRowCard(
              title: 'GATT Discovery & Subscriptions',
              rows: [
                ('GATT Discovery', diag.gattDiscoveryState.name.toUpperCase()),
                (
                  'Subscribed Chars',
                  diag.subscribedCharacteristics.isEmpty
                      ? 'None'
                      : diag.subscribedCharacteristics.join(', '),
                ),
              ],
            ),
            const SizedBox(height: 12),
            _DiagRowCard(
              title: 'Telemetry & Errors',
              rows: [
                ('Last Event', diag.lastEventSummary ?? 'None received'),
                (
                  'Last Telemetry Time',
                  diag.lastTelemetryAtUtc != null
                      ? DateFormat.Hms().format(diag.lastTelemetryAtUtc!.toLocal())
                      : '—',
                ),
                ('Status Message', diag.statusMessage ?? '—'),
                ('Last Protocol Error', diag.lastProtocolError ?? 'None'),
                (
                  'Fall Detection (IMU)',
                  ble.hasImuFallDetector
                      ? 'ACTIVE (MPU6050)'
                      : 'BLOCKED — No IMU detected on cane',
                ),
              ],
            ),
            if (ble.recentEvents.isNotEmpty) ...[
              const SizedBox(height: 12),
              _DiagRowCard(
                title: 'Recent BLE Events',
                rows: ble.recentEvents
                    .take(10)
                    .map((e) => ('Event', e))
                    .toList(),
              ),
            ],
          ],
        ),
      ),
    );
  }
}

class _DiagRowCard extends StatelessWidget {
  const _DiagRowCard({required this.title, required this.rows});

  final String title;
  final List<(String, String)> rows;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Text(
              title,
              style: const TextStyle(
                fontSize: 15,
                fontWeight: FontWeight.w700,
                color: NavicaneColors.inkPrimary,
              ),
            ),
            const SizedBox(height: 10),
            ...rows.map(
              (r) => Padding(
                padding: const EdgeInsets.only(bottom: 10),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      r.$1,
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: NavicaneColors.inkSecondary,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      r.$2,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w600,
                        color: NavicaneColors.inkPrimary,
                      ),
                    ),
                  ],
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
