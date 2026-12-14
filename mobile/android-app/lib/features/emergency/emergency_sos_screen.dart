import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/navicane_theme.dart';
import '../../services/api_client.dart';
import '../../services/ble_service.dart';
import '../../services/location_service.dart';
import '../../services/sos_coordinator.dart';
import '../../shared/widgets/status_badge.dart';

class EmergencySosScreen extends StatelessWidget {
  const EmergencySosScreen({super.key});

  Future<void> _openEmergencyDialer() async {
    final uri = Uri(scheme: 'tel', path: '112');
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  Future<void> _openMaps(double lat, double lon) async {
    final uri = Uri.parse(
      'https://www.openstreetmap.org/?mlat=$lat&mlon=$lon#map=17/$lat/$lon',
    );
    await launchUrl(uri, mode: LaunchMode.externalApplication);
  }

  @override
  Widget build(BuildContext context) {
    final sos = context.watch<SosCoordinator>();
    final api = context.watch<NavicaneApiClient>();
    final ble = context.watch<BleService>();
    final loc = context.watch<LocationService>();

    final active = sos.activeSession;
    final pendingFall = ble.pendingFallConfirmation;

    return Scaffold(
      appBar: AppBar(
        title: const Text('Emergency SOS'),
        actions: [
          if (active != null)
            IconButton(
              onPressed: sos.syncActiveSession,
              icon: const Icon(Icons.refresh),
              tooltip: 'Sync backend session',
            ),
        ],
      ),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (pendingFall != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 14),
                child: Card(
                  color: NavicaneColors.emergencySoft,
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const Text(
                          'Fall Detected — Confirm Status',
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w800,
                            color: NavicaneColors.emergency,
                          ),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'ESP32 reported a possible fall (timeout ${pendingFall.timeoutSeconds}s). Confirm you are OK or send SOS immediately.',
                        ),
                        const SizedBox(height: 12),
                        Row(
                          children: [
                            Expanded(
                              child: OutlinedButton(
                                onPressed: () => ble.sendFallCommand(
                                  'FALL_OK',
                                  eventId: pendingFall.eventId,
                                ),
                                child: const Text("I'm OK"),
                              ),
                            ),
                            const SizedBox(width: 10),
                            Expanded(
                              child: ElevatedButton(
                                onPressed: () => ble.sendFallCommand(
                                  'FALL_SOS',
                                  eventId: pendingFall.eventId,
                                ),
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: NavicaneColors.emergency,
                                  foregroundColor: Colors.white,
                                ),
                                child: const Text('Send SOS Now'),
                              ),
                            ),
                          ],
                        ),
                      ],
                    ),
                  ),
                ),
              ),

            if (!api.isConfigured || !api.isAuthenticated)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Card(
                  color: NavicaneColors.warningSoft,
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Text(
                      !api.isConfigured
                          ? 'Backend URL is not configured in Settings. SOS cannot reach caregivers until an HTTPS NAVICANE backend is configured.'
                          : 'Sign in under Settings so SOS alerts can be authenticated and dispatched to your linked caregivers.',
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
                ),
              ),

            // Manual SOS trigger card
            Card(
              child: Padding(
                padding: const EdgeInsets.all(20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'SOS Emergency Control',
                      style: TextStyle(fontSize: 17, fontWeight: FontWeight.w800),
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Physical cane SOS (1.5s long-press) triggers automatically when connected. You can also trigger SOS from this screen.',
                      style: TextStyle(
                        fontSize: 13,
                        color: NavicaneColors.inkSecondary,
                      ),
                    ),
                    const SizedBox(height: 16),
                    ElevatedButton.icon(
                      onPressed: (sos.phase == SosDeliveryPhase.submitting ||
                              sos.phase == SosDeliveryPhase.acquiringGps)
                          ? null
                          : () => sos.triggerSos(
                                triggerSource: 'android_app',
                                deviceId: api.pairedDeviceId,
                              ),
                      style: ElevatedButton.styleFrom(
                        backgroundColor: NavicaneColors.emergency,
                        foregroundColor: Colors.white,
                        minimumSize: const Size.fromHeight(56),
                      ),
                      icon: const Icon(Icons.sos, size: 28),
                      label: Text(
                        sos.phase == SosDeliveryPhase.acquiringGps
                            ? 'Acquiring Fresh GPS...'
                            : sos.phase == SosDeliveryPhase.submitting
                                ? 'Submitting SOS...'
                                : 'TRIGGER EMERGENCY SOS',
                      ),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: _openEmergencyDialer,
                      icon: const Icon(Icons.call_outlined),
                      label: const Text('Call Emergency Services (112)'),
                    ),
                    if (sos.statusMessage != null) ...[
                      const SizedBox(height: 12),
                      Text(
                        sos.statusMessage!,
                        style: TextStyle(
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                          color: sos.phase ==
                                  SosDeliveryPhase.unconfirmedOfflineRetrying
                              ? NavicaneColors.warning
                              : NavicaneColors.inkPrimary,
                        ),
                      ),
                    ],
                    if (sos.pendingOfflineSos != null) ...[
                      const SizedBox(height: 10),
                      OutlinedButton.icon(
                        onPressed: sos.retryPendingSos,
                        icon: const Icon(Icons.sync),
                        label: Text(
                          'Retry Unconfirmed SOS (Attempt #${sos.pendingOfflineSos!.attemptCount})',
                        ),
                      ),
                    ],
                  ],
                ),
              ),
            ),

            const SizedBox(height: 16),

            // Active Emergency & Location-Sharing Status
            if (active != null)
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
                              'Active SOS Session',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w800,
                              ),
                            ),
                          ),
                          StatusBadge(
                            label: active.emergencyStatus,
                            tone: active.isEmergencyActive
                                ? BadgeTone.danger
                                : BadgeTone.neutral,
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      Text('Session ID: ${active.id}'),
                      Text('Trigger Source: ${active.triggerSource}'),
                      Text('Location Availability: ${active.locationAvailability}'),
                      const SizedBox(height: 8),
                      Wrap(
                        crossAxisAlignment: WrapCrossAlignment.center,
                        spacing: 6,
                        children: [
                          const Text(
                            '10-Min Location Sharing:',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          ),
                          StatusBadge(
                            label: active.sharingStatus,
                            tone: active.isSharingActive
                                ? BadgeTone.success
                                : BadgeTone.neutral,
                          ),
                        ],
                      ),
                      if (loc.latest.hasCoordinates) ...[
                        const SizedBox(height: 6),
                        Text(
                          'Latest Fix: ±${loc.latest.accuracyMeters?.toStringAsFixed(0) ?? "?"} m (${loc.latest.freshness.name.toUpperCase()})',
                        ),
                        TextButton.icon(
                          onPressed: () => _openMaps(
                            loc.latest.latitude!,
                            loc.latest.longitude!,
                          ),
                          icon: const Icon(Icons.map_outlined),
                          label: const Text('Open Current Fix in Maps'),
                        ),
                      ],
                      if (sos.lastLocationUpdateUtc != null)
                        Text(
                          'Last Shared: ${DateFormat.Hms().format(sos.lastLocationUpdateUtc!.toLocal())}',
                        ),
                      const SizedBox(height: 12),
                      if (active.isSharingActive)
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          children: [
                            OutlinedButton.icon(
                              onPressed: sos.sendForegroundLocationUpdate,
                              icon: const Icon(Icons.my_location),
                              label: const Text('Send Location Update Now'),
                            ),
                            ElevatedButton.icon(
                              onPressed: sos.stopSharing,
                              style: ElevatedButton.styleFrom(
                                backgroundColor: NavicaneColors.inkPrimary,
                                foregroundColor: Colors.white,
                              ),
                              icon: const Icon(Icons.stop_circle_outlined),
                              label: const Text('Stop Location Sharing'),
                            ),
                          ],
                        )
                      else
                        const Text(
                          'Location sharing is stopped. Future updates will not be sent.',
                          style: TextStyle(color: NavicaneColors.inkSecondary),
                        ),
                      if (sos.deliveries.isNotEmpty) ...[
                        const Divider(height: 24),
                        const Text(
                          'Caregiver Notification Deliveries',
                          style: TextStyle(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 6),
                        ...sos.deliveries.map(
                          (d) => Padding(
                            padding: const EdgeInsets.only(bottom: 6),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Expanded(
                                  child: Text('${d.channel} (${d.messageType})'),
                                ),
                                StatusBadge(
                                  label: d.status,
                                  tone: d.status == 'SENT'
                                      ? BadgeTone.success
                                      : BadgeTone.warning,
                                ),
                              ],
                            ),
                          ),
                        ),
                      ],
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
