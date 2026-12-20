import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/api_models.dart';
import '../../services/api_client.dart';
import '../../services/ble_service.dart';
import '../../services/location_service.dart';
import '../../services/platform_service.dart';
import '../../services/sos_coordinator.dart';
import '../../services/voice_manager.dart';
import '../../shared/widgets/status_badge.dart';

class EmergencySosScreen extends StatefulWidget {
  const EmergencySosScreen({super.key, this.fullScreenEmergency = false});

  final bool fullScreenEmergency;

  @override
  State<EmergencySosScreen> createState() => _EmergencySosScreenState();
}

class _EmergencySosScreenState extends State<EmergencySosScreen> {
  EmergencyProfile? _profile;

  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  Future<void> _loadProfile() async {
    final api = context.read<NavicaneApiClient>();
    if (!api.isAuthenticated) return;
    try {
      final p = await api.getEmergencyProfile();
      if (mounted) setState(() => _profile = p);
    } catch (_) {}
  }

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

  String _honestTelegramSummary(SosCoordinator sos, SosSessionOut? active) {
    if (sos.phase == SosDeliveryPhase.acquiringGps) {
      return 'SOS triggered · Waiting for GPS location';
    }
    if (sos.phase == SosDeliveryPhase.submitting) {
      return 'Sending emergency alert to backend...';
    }
    if (sos.phase == SosDeliveryPhase.unconfirmedOfflineRetrying) {
      return 'Backend unreachable · Queued for retry';
    }
    if (active == null) return 'Idle';
    if (sos.deliveries.isEmpty) {
      return 'Backend accepted · No linked Telegram caregivers notified yet';
    }
    final sent = sos.deliveries.where((d) => d.status == 'SENT').length;
    final failed = sos.deliveries.where((d) => d.status == 'FAILED').length;
    if (sent > 0 && failed == 0) {
      return 'Telegram delivered ($sent caregiver${sent == 1 ? '' : 's'})';
    }
    if (sent > 0 && failed > 0) {
      return 'Telegram partial delivery ($sent sent, $failed failed)';
    }
    if (failed > 0) {
      return 'Telegram delivery failed ($failed failed)';
    }
    return 'Telegram dispatch pending';
  }

  @override
  Widget build(BuildContext context) {
    final sos = context.watch<SosCoordinator>();
    final api = context.watch<NavicaneApiClient>();
    final ble = context.watch<BleService>();
    final loc = context.watch<LocationService>();
    final voice = context.watch<VoiceManager>();

    final active = sos.activeSession;
    final pendingFall = ble.pendingFallConfirmation;

    return Scaffold(
      appBar: AppBar(
        backgroundColor: widget.fullScreenEmergency
            ? NavicaneColors.emergency
            : null,
        foregroundColor: widget.fullScreenEmergency ? Colors.white : null,
        title: Text(
          widget.fullScreenEmergency
              ? 'EMERGENCY SOS ACTIVE'
              : 'Emergency SOS',
        ),
        actions: [
          if (widget.fullScreenEmergency ||
              active != null ||
              sos.phase != SosDeliveryPhase.idle)
            TextButton.icon(
              onPressed: voice.stopSpeaking,
              icon: Icon(
                Icons.volume_off,
                color: widget.fullScreenEmergency
                    ? Colors.white
                    : NavicaneColors.emergency,
              ),
              label: Text(
                'Stop Voice',
                style: TextStyle(
                  color: widget.fullScreenEmergency
                      ? Colors.white
                      : NavicaneColors.emergency,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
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
            // Prominent Emergency Information Card at the top during SOS
            if (active != null || sos.phase != SosDeliveryPhase.idle)
              Padding(
                padding: const EdgeInsets.only(bottom: 16),
                child: Card(
                  color: NavicaneColors.emergencySoft,
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        Row(
                          children: [
                            const Icon(
                              Icons.medical_information,
                              color: NavicaneColors.emergency,
                            ),
                            const SizedBox(width: 8),
                            const Expanded(
                              child: Text(
                                'Emergency Information',
                                style: TextStyle(
                                  fontSize: 17,
                                  fontWeight: FontWeight.w800,
                                  color: NavicaneColors.emergency,
                                ),
                              ),
                            ),
                            StatusBadge(
                              label: active?.emergencyStatus ??
                                  sos.phase.name.toUpperCase(),
                              tone: BadgeTone.danger,
                            ),
                          ],
                        ),
                          const SizedBox(height: 10),
                          SizedBox(
                            width: double.infinity,
                            child: FilledButton.icon(
                              onPressed: voice.stopSpeaking,
                              style: FilledButton.styleFrom(
                                backgroundColor: NavicaneColors.inkPrimary,
                                foregroundColor: Colors.white,
                              ),
                              icon: const Icon(Icons.volume_off),
                              label: const Text('Stop Voice Output'),
                            ),
                          ),
                          const SizedBox(height: 10),
                          Text(
                            'Telegram Status: ${_honestTelegramSummary(sos, active)}',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        const SizedBox(height: 6),
                        Text(
                          'Location: ${loc.latest.hasCoordinates ? "${loc.latest.latitude!.toStringAsFixed(5)}, ${loc.latest.longitude!.toStringAsFixed(5)} (${loc.latest.freshness.name.toUpperCase()})" : "Unavailable"}',
                        ),
                        const Divider(height: 20),
                        if (_profile == null)
                          const Text(
                            'No Emergency Profile saved yet. Configure your blood group and contacts in Settings > Emergency Profile.',
                            style: TextStyle(fontWeight: FontWeight.w600),
                          )
                        else ...[
                          Text(
                            'Name: ${_profile!.fullName}',
                            style: const TextStyle(fontWeight: FontWeight.w700),
                          ),
                          Text(
                            'Blood Group: ${_profile!.bloodGroup}',
                            style: const TextStyle(
                              fontWeight: FontWeight.w800,
                              color: NavicaneColors.emergency,
                            ),
                          ),
                          if (_profile!.medicalNotes != null &&
                              _profile!.medicalNotes!.isNotEmpty)
                            Padding(
                              padding: const EdgeInsets.only(top: 4),
                              child: Text(
                                'Medical Notes: ${_profile!.medicalNotes!}',
                              ),
                            ),
                          const SizedBox(height: 10),
                          OutlinedButton.icon(
                            onPressed: () => PlatformService.openDialer(
                              _profile!.primaryContactPhone,
                            ),
                            icon: const Icon(Icons.call),
                            label: Text(
                              'Call ${_profile!.primaryContactName}: ${_profile!.primaryContactPhone}',
                            ),
                          ),
                          if (_profile!.secondaryContactName != null &&
                              _profile!.secondaryContactPhone != null) ...[
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: () => PlatformService.openDialer(
                                _profile!.secondaryContactPhone!,
                              ),
                              icon: const Icon(Icons.call_outlined),
                              label: Text(
                                'Call ${_profile!.secondaryContactName!}: ${_profile!.secondaryContactPhone!}',
                              ),
                            ),
                          ],
                          if (widget.fullScreenEmergency) ...[
                            const SizedBox(height: 8),
                            OutlinedButton.icon(
                              onPressed: _openEmergencyDialer,
                              icon: const Icon(Icons.local_hospital_outlined),
                              label: const Text('Call Emergency Services (112)'),
                            ),
                          ],
                        ],
                      ],
                    ),
                  ),
                ),
              ),

            if (widget.fullScreenEmergency) ...[
              if (active != null && active.isSharingActive)
                FilledButton.icon(
                  onPressed: sos.stopSharing,
                  style: FilledButton.styleFrom(
                    backgroundColor: NavicaneColors.inkPrimary,
                    foregroundColor: Colors.white,
                    minimumSize: const Size.fromHeight(52),
                  ),
                  icon: const Icon(Icons.location_off),
                  label: const Text('Stop Location Sharing'),
                ),
              const SizedBox(height: 12),
            ] else ...[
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
                          : 'Device setup required in Settings before SOS alerts can be authenticated and dispatched to your linked caregivers.',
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
                          : () {
                              voice.announceSosActivated(
                                profile: _profile,
                                locationStatusText: loc.latest.hasCoordinates
                                    ? 'GPS coordinates acquired'
                                    : 'waiting for GPS location',
                              );
                              sos.triggerSos(
                                triggerSource: 'android_app',
                                deviceId: api.pairedDeviceId,
                              );
                            },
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
          ],
        ),
      ),
    );
  }
}
