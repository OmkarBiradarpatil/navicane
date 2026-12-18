import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/ble_models.dart';
import '../../services/ble_service.dart';
import '../../shared/widgets/status_badge.dart';
import '../bluetooth/ble_diagnostics_screen.dart';

class LiveDeviceStatusScreen extends StatelessWidget {
  const LiveDeviceStatusScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final ble = context.watch<BleService>();
    final telemetry = ble.latestTelemetry;
    final status = ble.latestDeviceStatus;
    final env = ble.latestEnvironment;
    final alert = ble.latestAlertEvent;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Live ESP32 Status'),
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
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        const Expanded(
                          child: Text(
                            'Device Health & Firmware',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        StatusBadge(
                          label: ble.isConnected ? 'BLE LIVE' : 'OFFLINE',
                          tone: ble.isConnected
                              ? BadgeTone.success
                              : BadgeTone.neutral,
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (status == null)
                      const Text(
                        'Waiting for DEVICE_STATUS (FE63) frame from ESP32...',
                        style: TextStyle(color: NavicaneColors.inkSecondary),
                      )
                    else ...[
                      Text('Firmware: ${status.firmwareVersion}'),
                      Text(
                        'Healthy channels: ${status.healthyCount} • Degraded: ${status.degradedCount}',
                      ),
                      if (status.mpuAvailable != null)
                        Text(
                          'IMU / Fall Sensor: ${status.mpuAvailable! ? "Active" : "BLOCKED (No IMU detected)"}'
                          '${status.tiltDegrees != null ? " • Tilt: ${status.tiltDegrees!.toStringAsFixed(1)}°" : ""}',
                        )
                      else
                        const Text(
                          'IMU / Fall Sensor: BLOCKED (No IMU status reported by cane)',
                        ),
                      Text('Sequence: #${status.seq}'),
                    ],
                  ],
                ),
              ),
            ),
            if (alert != null) ...[
              const SizedBox(height: 12),
              Card(
                color: alert.severity == 'CRITICAL'
                    ? NavicaneColors.emergencySoft
                    : NavicaneColors.warningSoft,
                child: ListTile(
                  leading: const Icon(Icons.sensors),
                  title: Text('${alert.event} (${alert.direction})'),
                  subtitle: Text(
                    'Severity: ${alert.severity} · seq #${alert.seq}',
                  ),
                ),
              ),
            ],
            const SizedBox(height: 14),
            if (env != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Environment Decision',
                          style: TextStyle(fontSize: 16, fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 8),
                        Text('State: ${env.state} (Quality ${env.qualityScore}%)'),
                        Text(
                          'Walls — Left: ${env.leftWallState} • Right: ${env.rightWallState}',
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            const Text(
              '4-Channel Ultrasonic Telemetry (FE61)',
              style: TextStyle(fontSize: 15, fontWeight: FontWeight.w700),
            ),
            const SizedBox(height: 8),
            if (telemetry == null)
              const Card(
                child: Padding(
                  padding: EdgeInsets.all(20),
                  child: Text(
                    'No ultrasonic telemetry received yet. Connect to your ESP32 cane to view live channel distances.',
                    style: TextStyle(color: NavicaneColors.inkSecondary),
                  ),
                ),
              )
            else
              Column(
                children: [
                  Row(
                    children: [
                      Expanded(
                        child: _SensorChannelCard(
                          channel: SensorChannel.front,
                          obs: telemetry.sensors[SensorChannel.front],
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _SensorChannelCard(
                          channel: SensorChannel.left,
                          obs: telemetry.sensors[SensorChannel.left],
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),
                  Row(
                    children: [
                      Expanded(
                        child: _SensorChannelCard(
                          channel: SensorChannel.right,
                          obs: telemetry.sensors[SensorChannel.right],
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: _SensorChannelCard(
                          channel: SensorChannel.downward,
                          obs: telemetry.sensors[SensorChannel.downward],
                        ),
                      ),
                    ],
                  ),
                ],
              ),
          ],
        ),
      ),
    );
  }
}

class _SensorChannelCard extends StatelessWidget {
  const _SensorChannelCard({required this.channel, this.obs});

  final SensorChannel channel;
  final SensorObservation? obs;

  @override
  Widget build(BuildContext context) {
    final dist = obs?.distanceCm != null
        ? '${obs!.distanceCm!.toStringAsFixed(0)} cm'
        : '—';
    final q = obs?.quality ?? 'UNINIT';
    final h = obs?.health ?? 'OK';

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(12),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Wrap(
              alignment: WrapAlignment.spaceBetween,
              crossAxisAlignment: WrapCrossAlignment.center,
              spacing: 6,
              runSpacing: 4,
              children: [
                Text(
                  channel.label,
                  style: const TextStyle(fontWeight: FontWeight.w700),
                ),
                StatusBadge(
                  label: q,
                  tone: q == 'OK' ? BadgeTone.success : BadgeTone.warning,
                ),
              ],
            ),
            const SizedBox(height: 10),
            Text(
              dist,
              style: const TextStyle(
                fontSize: 22,
                fontWeight: FontWeight.w800,
                color: NavicaneColors.inkPrimary,
              ),
            ),
            const SizedBox(height: 6),
            Text(
              'Health: $h',
              style: const TextStyle(
                fontSize: 12,
                color: NavicaneColors.inkSecondary,
              ),
            ),
          ],
        ),
      ),
    );
  }
}
