import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/location_models.dart';
import '../../services/api_client.dart';
import '../../services/ble_service.dart';
import '../../services/location_service.dart';
import '../../services/permission_service.dart';
import '../../services/sos_coordinator.dart';
import '../../shared/widgets/status_badge.dart';
import '../bluetooth/device_discovery_screen.dart';
import '../device/live_device_status_screen.dart';
import '../location/gps_status_screen.dart';
import '../permissions/permissions_screen.dart';

class HomeDashboardScreen extends StatelessWidget {
  const HomeDashboardScreen({
    super.key,
    required this.onOpenSosTab,
    this.onOpenAssistant,
  });

  final VoidCallback onOpenSosTab;
  final VoidCallback? onOpenAssistant;

  @override
  Widget build(BuildContext context) {
    final ble = context.watch<BleService>();
    final loc = context.watch<LocationService>();
    final api = context.watch<NavicaneApiClient>();
    final perms = context.watch<PermissionService>().snapshot;
    final sos = context.watch<SosCoordinator>();

    final gps = loc.latest;
    final fwVersion = ble.latestDeviceStatus?.firmwareVersion;
    final activeSos = sos.activeSession;

    return Scaffold(
      appBar: AppBar(
        title: const Text(
          'NAVICANE',
          style: TextStyle(fontWeight: FontWeight.w800, letterSpacing: 0.8),
        ),
        actions: const [
          Padding(
            padding: EdgeInsets.only(right: 12),
            child: StatusBadge(
              label: 'FOREGROUND',
              tone: BadgeTone.info,
              icon: Icons.visibility_outlined,
            ),
          ),
        ],
      ),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          // Emergency banner if active or unconfirmed
          if (activeSos != null || sos.pendingOfflineSos != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 14),
              child: Card(
                color: NavicaneColors.emergencySoft,
                child: ListTile(
                  leading: const Icon(Icons.warning_amber_rounded,
                      color: NavicaneColors.emergency),
                  title: Text(
                    activeSos != null
                        ? 'SOS ${activeSos.emergencyStatus} • Sharing: ${activeSos.sharingStatus}'
                        : 'SOS Pending Confirmation (Offline Retry)',
                    style: const TextStyle(
                      fontWeight: FontWeight.w800,
                      color: NavicaneColors.emergency,
                    ),
                  ),
                  subtitle: const Text('Tap to open Emergency SOS Console'),
                  onTap: onOpenSosTab,
                ),
              ),
            ),

          // ESP32 Cane Card
          Card(
            child: ListTile(
              contentPadding: const EdgeInsets.all(16),
              leading: CircleAvatar(
                backgroundColor: ble.isConnected
                    ? NavicaneColors.successSoft
                    : NavicaneColors.surfaceMuted,
                child: Icon(
                  Icons.bluetooth,
                  color: ble.isConnected
                      ? NavicaneColors.success
                      : NavicaneColors.inkSecondary,
                ),
              ),
              title: Text(
                ble.connectedDeviceName ?? 'ESP32 Cane Not Connected',
                style: const TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text(
                ble.isConnected
                    ? 'ID: ${ble.connectedDeviceId}'
                        '${fwVersion != null ? ' • FW $fwVersion' : ''}'
                    : (ble.statusMessage ?? 'Tap to scan for NAVICANE cane'),
              ),
              trailing: StatusBadge(
                label: ble.isConnected ? 'CONNECTED' : ble.status.name.toUpperCase(),
                tone: ble.isConnected ? BadgeTone.success : BadgeTone.neutral,
              ),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => ble.isConnected
                        ? const LiveDeviceStatusScreen()
                        : const DeviceDiscoveryScreen(),
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 12),

          // GPS Readiness Card
          Card(
            child: ListTile(
              contentPadding: const EdgeInsets.all(16),
              leading: CircleAvatar(
                backgroundColor: gps.isFresh
                    ? NavicaneColors.successSoft
                    : NavicaneColors.warningSoft,
                child: Icon(
                  Icons.my_location,
                  color: gps.isFresh
                      ? NavicaneColors.success
                      : NavicaneColors.warning,
                ),
              ),
              title: const Text(
                'GPS Location Readiness',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text(
                gps.hasCoordinates
                    ? 'Accuracy: ±${gps.accuracyMeters?.toStringAsFixed(0) ?? "?"} m (${gps.accuracyTier.name.toUpperCase()})'
                    : 'No fresh GPS fix captured yet',
              ),
              trailing: StatusBadge(
                label: switch (gps.freshness) {
                  LocationFreshness.fresh => 'FRESH',
                  LocationFreshness.stale => 'STALE',
                  LocationFreshness.unavailable => 'UNAVAILABLE',
                },
                tone: switch (gps.freshness) {
                  LocationFreshness.fresh => BadgeTone.success,
                  LocationFreshness.stale => BadgeTone.warning,
                  LocationFreshness.unavailable => BadgeTone.neutral,
                },
              ),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const GpsStatusScreen(),
                  ),
                );
              },
            ),
          ),
          const SizedBox(height: 12),

          // Backend & Sync Card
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
                          'Backend & Sync Status',
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      StatusBadge(
                        label: api.backendReachable
                            ? 'CONNECTED'
                            : (api.isConfigured ? 'OFFLINE' : 'NOT CONFIGURED'),
                        tone: api.backendReachable
                            ? BadgeTone.success
                            : BadgeTone.warning,
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  Text(
                    api.isAuthenticated
                        ? 'Signed in as ${api.currentUser!.email}'
                        : 'Not signed in — open Settings to connect your account.',
                    style: const TextStyle(color: NavicaneColors.inkSecondary),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    api.lastSyncUtc != null
                        ? 'Last sync: ${DateFormat.yMd().add_Hms().format(api.lastSyncUtc!.toLocal())}'
                        : 'Last sync: Never',
                    style: const TextStyle(
                      fontSize: 12,
                      color: NavicaneColors.inkSecondary,
                    ),
                  ),
                ],
              ),
            ),
          ),
          const SizedBox(height: 12),

          // Permissions Card
          Card(
            child: ListTile(
              contentPadding: const EdgeInsets.all(16),
              leading: Icon(
                perms.isAllReady ? Icons.verified_user : Icons.gpp_maybe,
                color: perms.isAllReady
                    ? NavicaneColors.success
                    : NavicaneColors.warning,
              ),
              title: const Text(
                'Permissions Readiness',
                style: TextStyle(fontWeight: FontWeight.w700),
              ),
              subtitle: Text(
                perms.isAllReady
                    ? 'Bluetooth & Foreground Location granted'
                    : 'Action needed: grant Bluetooth or Location permission',
              ),
              trailing: StatusBadge(
                label: perms.isAllReady ? 'READY' : 'ACTION NEEDED',
                tone: perms.isAllReady ? BadgeTone.success : BadgeTone.warning,
              ),
              onTap: () {
                Navigator.of(context).push(
                  MaterialPageRoute<void>(
                    builder: (_) => const PermissionsScreen(),
                  ),
                );
              },
            ),
          ),

          const SizedBox(height: 12),
          if (onOpenAssistant != null)
            Padding(
              padding: const EdgeInsets.only(bottom: 12),
              child: OutlinedButton.icon(
                onPressed: onOpenAssistant,
                style: OutlinedButton.styleFrom(
                  minimumSize: const Size.fromHeight(50),
                ),
                icon: const Icon(Icons.mic),
                label: const Text('Voice Assistant & Quick Actions'),
              ),
            ),
          const SizedBox(height: 8),
          ElevatedButton.icon(
            onPressed: onOpenSosTab,
            style: ElevatedButton.styleFrom(
              backgroundColor: NavicaneColors.emergency,
              foregroundColor: Colors.white,
              minimumSize: const Size.fromHeight(54),
            ),
            icon: const Icon(Icons.sos),
            label: const Text('Open Emergency SOS Console'),
          ),
        ],
      ),
    );
  }
}
