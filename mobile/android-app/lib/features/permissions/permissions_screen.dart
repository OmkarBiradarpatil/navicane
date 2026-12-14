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

    return Scaffold(
      appBar: AppBar(title: const Text('Permissions')),
      body: ListView(
        padding: const EdgeInsets.all(16),
        children: [
          const Text(
            'NAVICANE only requests foreground permissions required for active Bluetooth cane communication and emergency GPS.',
            style: TextStyle(fontSize: 14, color: NavicaneColors.inkSecondary),
          ),
          const SizedBox(height: 16),
          _PermissionCard(
            title: 'Bluetooth Scan & Connect',
            explanation:
                'Required on Android 12+ to discover your ESP32 NAVICANE cane and subscribe to SOS and sensor notifications while the app is open.',
            grant: snap.bluetoothScan == AppPermissionGrant.granted &&
                    snap.bluetoothConnect == AppPermissionGrant.granted
                ? AppPermissionGrant.granted
                : (snap.bluetoothScan == AppPermissionGrant.permanentlyDenied ||
                        snap.bluetoothConnect ==
                            AppPermissionGrant.permanentlyDenied
                    ? AppPermissionGrant.permanentlyDenied
                    : AppPermissionGrant.denied),
            onRequest: permService.requestBluetoothPermissions,
            onOpenSettings: permService.openAndroidSettings,
          ),
          const SizedBox(height: 12),
          _PermissionCard(
            title: 'Foreground Location (Coarse & Precise GPS)',
            explanation:
                'Used only while NAVICANE is open to attach fresh coordinates to SOS alerts and 10-minute sharing updates. Background location is never requested.',
            grant: snap.locationForeground,
            onRequest: permService.requestLocationPermission,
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
