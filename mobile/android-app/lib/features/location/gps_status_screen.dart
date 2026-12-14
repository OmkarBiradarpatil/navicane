import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/location_models.dart';
import '../../services/location_service.dart';
import '../../services/permission_service.dart';
import '../../shared/widgets/status_badge.dart';
import '../permissions/permissions_screen.dart';

class GpsStatusScreen extends StatelessWidget {
  const GpsStatusScreen({super.key});

  Future<void> _openInMaps(double lat, double lon) async {
    final uri = Uri.parse(
      'https://www.openstreetmap.org/?mlat=$lat&mlon=$lon#map=17/$lat/$lon',
    );
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final loc = context.watch<LocationService>();
    final perms = context.watch<PermissionService>().snapshot;
    final snap = loc.latest;

    final (freshLabel, freshTone) = switch (snap.freshness) {
      LocationFreshness.fresh => ('FRESH', BadgeTone.success),
      LocationFreshness.stale => ('STALE', BadgeTone.warning),
      LocationFreshness.unavailable => ('UNAVAILABLE', BadgeTone.danger),
    };

    return Scaffold(
      appBar: AppBar(title: const Text('GPS & Location Readiness')),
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
                            'Foreground GPS Fix',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        StatusBadge(label: freshLabel, tone: freshTone),
                      ],
                    ),
                    const SizedBox(height: 10),
                    if (snap.hasCoordinates) ...[
                      Text(
                        'Latitude: ${snap.latitude!.toStringAsFixed(6)}',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      Text(
                        'Longitude: ${snap.longitude!.toStringAsFixed(6)}',
                        style: const TextStyle(fontWeight: FontWeight.w600),
                      ),
                      const SizedBox(height: 6),
                      Text(
                        'Accuracy: ±${snap.accuracyMeters?.toStringAsFixed(1) ?? "?"} m (${snap.accuracyTier.name.toUpperCase()})',
                      ),
                      Text(
                        'Captured: ${DateFormat.yMd().add_Hms().format(snap.capturedAtUtc!.toLocal())}',
                      ),
                      Text('Source: ${snap.source}'),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: () =>
                            _openInMaps(snap.latitude!, snap.longitude!),
                        icon: const Icon(Icons.map_outlined),
                        label: const Text('Open in Maps'),
                      ),
                    ] else
                      Text(
                        loc.statusMessage ??
                            'No fresh GPS coordinates acquired yet.',
                        style: const TextStyle(color: NavicaneColors.inkSecondary),
                      ),
                    if (snap.isApproximateOnly) ...[
                      const SizedBox(height: 10),
                      const StatusBadge(
                        label: 'APPROXIMATE LOCATION ONLY — ENABLE PRECISE GPS',
                        tone: BadgeTone.warning,
                      ),
                    ],
                    const SizedBox(height: 14),
                    if (!perms.isLocationReady)
                      ElevatedButton(
                        onPressed: () {
                          Navigator.of(context).push(
                            MaterialPageRoute<void>(
                              builder: (_) => const PermissionsScreen(),
                            ),
                          );
                        },
                        child: const Text('Grant Location Permission'),
                      )
                    else
                      ElevatedButton.icon(
                        onPressed: loc.isAcquiring
                            ? null
                            : () => loc.acquireFreshLocation(),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: NavicaneColors.primary,
                          foregroundColor: Colors.white,
                        ),
                        icon: loc.isAcquiring
                            ? const SizedBox(
                                width: 16,
                                height: 16,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2,
                                  color: Colors.white,
                                ),
                              )
                            : const Icon(Icons.my_location),
                        label: Text(
                          loc.isAcquiring
                              ? 'Acquiring GPS...'
                              : 'Acquire Fresh GPS',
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
