import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../services/permission_service.dart';
import '../../shared/widgets/status_badge.dart';

class PermissionsScreen extends StatefulWidget {
  const PermissionsScreen({super.key, this.onCompleted});

  final VoidCallback? onCompleted;

  @override
  State<PermissionsScreen> createState() => _PermissionsScreenState();
}

class _PermissionsScreenState extends State<PermissionsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      context.read<PermissionService>().refreshStatuses();
    });
  }

  @override
  Widget build(BuildContext context) {
    final permService = context.watch<PermissionService>();
    final snap = permService.snapshot;

    final btGrant = snap.isBluetoothReady
        ? AppPermissionGrant.granted
        : ((snap.isAndroid12OrHigher &&
                    (snap.bluetoothScan ==
                            AppPermissionGrant.permanentlyDenied ||
                        snap.bluetoothConnect ==
                            AppPermissionGrant.permanentlyDenied)) ||
                (!snap.isAndroid12OrHigher &&
                    snap.legacyBluetooth ==
                        AppPermissionGrant.permanentlyDenied)
            ? AppPermissionGrant.permanentlyDenied
            : AppPermissionGrant.denied);

    return Scaffold(
      appBar: AppBar(title: const Text('Permissions')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            const Text(
              'NAVICANE requests Bluetooth, Always-On GPS, and Appear-on-Top permissions for continuous smart cane monitoring and tamper-checked emergency SOS.',
              style: TextStyle(fontSize: 14, color: NavicaneColors.inkSecondary),
            ),
            const SizedBox(height: 16),
            _PermissionCard(
              title: snap.isAndroid12OrHigher
                  ? 'Bluetooth Scan & Connect'
                  : 'Bluetooth (Android 11 & Earlier)',
              explanation: snap.isAndroid12OrHigher
                  ? 'Required on Android 12+ to discover your ESP32 NAVICANE cane and subscribe to SOS and sensor notifications while the app is open.'
                  : 'Required on Android 11 and earlier (along with Location) to discover your ESP32 NAVICANE cane while the app is open.',
              grant: btGrant,
              onRequest: permService.requestBluetoothPermissions,
              onOpenSettings: permService.openAndroidSettings,
            ),
            const SizedBox(height: 12),
            _PermissionCard(
              title: 'Always-On Location (Allow All the Time)',
              explanation:
                  'Required as "Allow all the time" so NAVICANE can acquire verified, non-mocked GPS coordinates for SOS alerts and live sharing even when minimized or locked.',
              grant: snap.isLocationReady ? snap.locationAlways : snap.locationForeground,
              onRequest: snap.isLocationReady
                  ? permService.requestAlwaysLocationPermission
                  : permService.requestLocationPermission,
              onOpenSettings: permService.openAndroidSettings,
            ),
            const SizedBox(height: 12),
            _PermissionCard(
              title: 'Appear on Top (Display Over Other Apps)',
              explanation:
                  'Allows NAVICANE to surface automatically on top of other apps when connected to your smart cane or during fall confirmation and SOS alerts.',
              grant: snap.appearOnTop,
              onRequest: permService.requestAppearOnTopPermission,
              onOpenSettings: permService.openAndroidSettings,
            ),
            const SizedBox(height: 20),
            if (snap.hasAnyPermanentDenial)
              Card(
                color: NavicaneColors.warningSoft,
                child: Padding(
                  padding: const EdgeInsets.all(14),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      const Text(
                        'Permission Permanently Denied',
                        style: TextStyle(
                          fontWeight: FontWeight.w700,
                          color: NavicaneColors.inkPrimary,
                        ),
                      ),
                      const SizedBox(height: 4),
                      const Text(
                        'Android requires enabling denied permissions manually from App Settings.',
                        style: TextStyle(fontSize: 13),
                      ),
                      const SizedBox(height: 10),
                      OutlinedButton.icon(
                        onPressed: permService.openAndroidSettings,
                        icon: const Icon(Icons.settings_outlined),
                        label: const Text('Open Android Settings'),
                      ),
                    ],
                  ),
                ),
              ),
            if (widget.onCompleted != null) ...[
              const SizedBox(height: 16),
              SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: widget.onCompleted,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: snap.isAllReady
                        ? NavicaneColors.primary
                        : NavicaneColors.inkPrimary,
                    foregroundColor: Colors.white,
                  ),
                  child: Text(
                    snap.isAllReady
                        ? 'Continue to Dashboard'
                        : 'Continue (Configure Later)',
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

class _PermissionCard extends StatelessWidget {
  const _PermissionCard({
    required this.title,
    required this.explanation,
    required this.grant,
    required this.onRequest,
    required this.onOpenSettings,
  });

  final String title;
  final String explanation;
  final AppPermissionGrant grant;
  final Future<PermissionSnapshot> Function() onRequest;
  final Future<bool> Function() onOpenSettings;

  @override
  Widget build(BuildContext context) {
    final (label, tone) = switch (grant) {
      AppPermissionGrant.granted => ('GRANTED', BadgeTone.success),
      AppPermissionGrant.permanentlyDenied => (
          'PERMANENTLY DENIED',
          BadgeTone.danger,
        ),
      AppPermissionGrant.denied => ('NOT GRANTED', BadgeTone.warning),
    };

    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    title,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: NavicaneColors.inkPrimary,
                    ),
                  ),
                ),
                const SizedBox(width: 8),
                StatusBadge(label: label, tone: tone),
              ],
            ),
            const SizedBox(height: 8),
            Text(
              explanation,
              style: const TextStyle(
                fontSize: 13,
                color: NavicaneColors.inkSecondary,
                height: 1.35,
              ),
            ),
            const SizedBox(height: 12),
            if (grant == AppPermissionGrant.denied)
              ElevatedButton(
                onPressed: onRequest,
                child: const Text('Grant Permission'),
              )
            else if (grant == AppPermissionGrant.permanentlyDenied)
              OutlinedButton(
                onPressed: onOpenSettings,
                child: const Text('Open Android Settings'),
              ),
          ],
        ),
      ),
    );
  }
}
