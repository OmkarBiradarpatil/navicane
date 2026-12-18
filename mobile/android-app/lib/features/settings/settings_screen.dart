import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../services/api_client.dart';
import '../../services/sos_coordinator.dart';
import '../../services/voice_manager.dart';
import '../../shared/widgets/status_badge.dart';
import '../caregivers/caregivers_screen.dart';
import '../permissions/permissions_screen.dart';
import 'emergency_profile_screen.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key, this.onDeviceRevoked});

  final VoidCallback? onDeviceRevoked;

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _urlCtrl = TextEditingController();
  final _secondaryUrlCtrl = TextEditingController();

  bool _allowHttpDev = false;
  bool _allowSecondaryHttp = true;
  bool _busy = false;
  String? _feedback;

  @override
  void initState() {
    super.initState();
    final api = context.read<NavicaneApiClient>();
    _urlCtrl.text = api.baseUrl;
    _allowHttpDev = api.allowHttpForLocalDev;
    _secondaryUrlCtrl.text = api.secondaryBaseUrl;
    _allowSecondaryHttp = api.secondaryAllowHttp;
  }

  Future<void> _saveBackendUrl() async {
    setState(() {
      _busy = true;
      _feedback = null;
    });
    final api = context.read<NavicaneApiClient>();
    final err = await api.configureBackendUrl(
      _urlCtrl.text,
      allowHttpForLocalDev: _allowHttpDev,
    );
    String? secErr;
    if (err == null) {
      secErr = await api.configureSecondaryBackendUrl(
        _secondaryUrlCtrl.text,
        allowHttpForLocalDev: _allowSecondaryHttp,
      );
    }
    if (mounted) {
      setState(() {
        _busy = false;
        _feedback = err ??
            secErr ??
            (api.backendReachable
                ? 'Backend saved and reachable (${api.usingSecondary ? "Secondary/Local" : "Primary"}). '
                : 'Backend saved, but currently unreachable.');
      });
    }
  }

  Future<void> _revokeDevice() async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Revoke & Reset Device?'),
        content: const Text(
          'This revokes the current device token on the backend and clears local credentials so you can provision a new device.',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          ElevatedButton(
            style: ElevatedButton.styleFrom(
              backgroundColor: NavicaneColors.emergency,
              foregroundColor: Colors.white,
            ),
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text('Revoke Device'),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    setState(() => _busy = true);
    await context.read<NavicaneApiClient>().revokeCurrentDevice();
    if (!mounted) return;
    setState(() => _busy = false);
    widget.onDeviceRevoked?.call();
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _secondaryUrlCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final api = context.watch<NavicaneApiClient>();
    final sos = context.watch<SosCoordinator>();
    final voice = context.watch<VoiceManager>();

    return Scaffold(
      appBar: AppBar(title: const Text('Settings')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            if (_feedback != null)
              Padding(
                padding: const EdgeInsets.only(bottom: 12),
                child: Card(
                  color: NavicaneColors.primarySoft,
                  child: Padding(
                    padding: const EdgeInsets.all(12),
                    child: Text(
                      _feedback!,
                      style: const TextStyle(fontWeight: FontWeight.w600),
                    ),
                  ),
                ),
              ),

            // Voice Guidance Language (English, Hindi, Kannada)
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
                            'Voice Output Language',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        StatusBadge(
                          label: voice.language.displayName.toUpperCase(),
                          tone: BadgeTone.info,
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    const Text(
                      'Controls spoken voice announcements only. App text stays in English.',
                      style: TextStyle(
                        fontSize: 13,
                        color: NavicaneColors.inkSecondary,
                      ),
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<VoiceLanguage>(
                      value: voice.language,
                      decoration: const InputDecoration(
                        labelText: 'Spoken Voice Language',
                        border: OutlineInputBorder(),
                      ),
                      items: VoiceLanguage.values
                          .map(
                            (lang) => DropdownMenuItem(
                              value: lang,
                              child: Text(lang.displayName),
                            ),
                          )
                          .toList(),
                      onChanged: (lang) {
                        if (lang != null) {
                          voice.setLanguage(lang);
                        }
                      },
                    ),
                    if (voice.missingPackWarning != null) ...[
                      const SizedBox(height: 10),
                      Container(
                        padding: const EdgeInsets.all(10),
                        decoration: BoxDecoration(
                          color: NavicaneColors.warningSoft,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Text(
                          voice.missingPackWarning!,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: voice.announceSample,
                      icon: const Icon(Icons.volume_up),
                      label: Text('Test ${voice.language.displayName} Voice'),
                    ),
                    const Divider(height: 24),
                    SwitchListTile(
                      contentPadding: EdgeInsets.zero,
                      title: const Text('Speak Emergency Details During SOS'),
                      subtitle: const Text(
                        'Reads blood group, primary/secondary contacts, and location status aloud when SOS activates.',
                      ),
                      value: voice.speakEmergencyDetails,
                      onChanged: voice.setSpeakEmergencyDetails,
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Emergency Profile
            Card(
              child: ListTile(
                leading: const Icon(Icons.medical_information),
                title: const Text('Emergency Profile'),
                subtitle: const Text(
                  'Full name, blood group, primary & secondary contacts, medical notes',
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const EmergencyProfileScreen(),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 12),

            // Caregivers & Telegram
            Card(
              child: ListTile(
                leading: const Icon(Icons.group),
                title: const Text('Emergency Contacts & Telegram'),
                subtitle: const Text(
                  'Connect @NavicaneCareBot, invite caregivers, and send test alerts',
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const CaregiversScreen(),
                    ),
                  );
                },
              ),
            ),
            const SizedBox(height: 12),

            // Location sharing consent
            Card(
              child: SwitchListTile(
                title: const Text('Emergency Location Sharing Consent'),
                subtitle: const Text(
                  'Allow fresh foreground GPS attachment and 10-minute updates during active SOS.',
                ),
                value: sos.sharingConsentGranted,
                onChanged: sos.setSharingConsent,
              ),
            ),
            const SizedBox(height: 12),

            // Backend URL configuration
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
                            'Backend Server',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        StatusBadge(
                          label: api.backendReachable
                              ? 'CONNECTED'
                              : 'UNREACHABLE',
                          tone: api.backendReachable
                              ? BadgeTone.success
                              : BadgeTone.warning,
                        ),
                      ],
                    ),
                    const SizedBox(height: 10),
                    TextField(
                      controller: _urlCtrl,
                      keyboardType: TextInputType.url,
                      decoration: const InputDecoration(
                        labelText: 'Primary Backend URL (Production HTTPS)',
                        hintText: 'https://navicane.example.com',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 8),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _allowHttpDev,
                      onChanged: (v) =>
                          setState(() => _allowHttpDev = v ?? false),
                      title: const Text(
                        'Allow HTTP on Primary for local Wi-Fi testing',
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      controller: _secondaryUrlCtrl,
                      keyboardType: TextInputType.url,
                      decoration: const InputDecoration(
                        labelText: 'Secondary / Local Wi-Fi Backend (Optional)',
                        hintText: 'http://192.168.1.10:8000',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _allowSecondaryHttp,
                      onChanged: (v) =>
                          setState(() => _allowSecondaryHttp = v ?? true),
                      title: const Text(
                        'Allow HTTP on Secondary (local Wi-Fi laptop)',
                      ),
                      subtitle: const Text(
                        'Used automatically if primary is unreachable.',
                      ),
                    ),
                    ElevatedButton.icon(
                      onPressed: _busy ? null : _saveBackendUrl,
                      icon: const Icon(Icons.cloud_done),
                      label: const Text('Save & Test Backends'),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Provisioned Device Identity & Revoke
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
                            'Device Identity',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w800,
                            ),
                          ),
                        ),
                        StatusBadge(
                          label: api.isAuthenticated
                              ? 'PROVISIONED'
                              : 'NOT SETUP',
                          tone: api.isAuthenticated
                              ? BadgeTone.success
                              : BadgeTone.warning,
                        ),
                      ],
                    ),
                    const SizedBox(height: 6),
                    Text(
                      'Device ID: ${api.pairedDeviceIdentifier ?? 'Not provisioned'}',
                    ),
                    if (api.currentUser != null)
                      Text('Owner: ${api.currentUser!.fullName}'),
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: _busy ? null : _revokeDevice,
                      icon: const Icon(
                        Icons.phonelink_erase,
                        color: NavicaneColors.emergency,
                      ),
                      label: const Text(
                        'Revoke & Reset Device',
                        style: TextStyle(color: NavicaneColors.emergency),
                      ),
                    ),
                  ],
                ),
              ),
            ),
            const SizedBox(height: 12),

            // Permissions shortcut
            Card(
              child: ListTile(
                leading: const Icon(Icons.security),
                title: const Text('Bluetooth & Location Permissions'),
                subtitle: const Text(
                  'Review runtime BLE, foreground GPS, and notification permissions',
                ),
                trailing: const Icon(Icons.chevron_right),
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const PermissionsScreen(),
                    ),
                  );
                },
              ),
            ),
          ],
        ),
      ),
    );
  }
}
