import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/ble_models.dart';
import '../../services/ble_service.dart';
import '../../shared/widgets/status_badge.dart';

class LiveDeviceStatusScreen extends StatelessWidget {
  const LiveDeviceStatusScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final ble = context.watch<BleService>();
    final telemetry = ble.latestTelemetry;
    final status = ble.latestDeviceStatus;
    final env = ble.latestEnvironment;

    return Scaffold(
      appBar: AppBar(title: const Text('Live ESP32 Status')),
      body: ListView(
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
                        'IMU / Fall Sensor: ${status.mpuAvailable! ? "Active" : "Unavailable"}'
                        '${status.tiltDegrees != null ? " • Tilt: ${status.tiltDegrees!.toStringAsFixed(1)}°" : ""}',
                      ),
                    Text('Sequence: #${status.seq}'),
                  ],
                ],
              ),
            ),
          ),
          const SizedBox(height: 14),
          if (env != null)
            Card(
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
          const SizedBox(height: 14),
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
            GridView.count(
              crossAxisCount: 2,
              shrinkWrap: true,
              physics: const NeverScrollableScrollPhysics(),
              crossAxisSpacing: 10,
              mainAxisSpacing: 10,
              childAspectRatio: 1.45,
              children: SensorChannel.values.map((ch) {
                final obs = telemetry.sensors[ch];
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
                      mainAxisAlignment: MainAxisAlignment.spaceBetween,
                      children: [
                        Row(
                          mainAxisAlignment: MainAxisAlignment.spaceBetween,
                          children: [
                            Text(
                              ch.label,
                              style: const TextStyle(fontWeight: FontWeight.w700),
                            ),
                            StatusBadge(
                              label: q,
                              tone: q == 'OK'
                                  ? BadgeTone.success
                                  : BadgeTone.warning,
                            ),
                          ],
                        ),
                        Text(
                          dist,
                          style: const TextStyle(
                            fontSize: 22,
                            fontWeight: FontWeight.w800,
                            color: NavicaneColors.inkPrimary,
                          ),
                        ),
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
              }).toList(),
            ),
        ],
      ),
    );
  }
}
