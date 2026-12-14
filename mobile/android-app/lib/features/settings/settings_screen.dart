import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/api_models.dart';
import '../../services/api_client.dart';
import '../../services/sos_coordinator.dart';
import '../../shared/widgets/status_badge.dart';
import '../permissions/permissions_screen.dart';

class SettingsScreen extends StatefulWidget {
  const SettingsScreen({super.key});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _urlCtrl = TextEditingController();
  final _emailCtrl = TextEditingController();
  final _passwordCtrl = TextEditingController();
  final _nameCtrl = TextEditingController();
  final _inviteEmailCtrl = TextEditingController();

  bool _allowHttpDev = false;
  bool _isRegisterMode = false;
  bool _busy = false;
  String? _feedback;
  List<CaregiverSummary> _caregivers = [];

  @override
  void initState() {
    super.initState();
    final api = context.read<NavicaneApiClient>();
    _urlCtrl.text = api.baseUrl;
    _allowHttpDev = api.allowHttpForLocalDev;
    if (api.isAuthenticated) {
      _loadCaregivers();
    }
  }

  Future<void> _loadCaregivers() async {
    try {
      final list = await context.read<NavicaneApiClient>().listCaregivers();
      if (mounted) {
        setState(() => _caregivers = list);
      }
    } catch (_) {}
  }

  Future<void> _inviteCaregiver() async {
    final email = _inviteEmailCtrl.text.trim();
    if (email.isEmpty) {
      setState(() => _feedback = 'Enter a caregiver email to invite.');
      return;
    }
    setState(() {
      _busy = true;
      _feedback = null;
    });
    try {
      await context.read<NavicaneApiClient>().inviteCaregiver(email);
      _inviteEmailCtrl.clear();
      await _loadCaregivers();
      if (mounted) {
        setState(() => _feedback = 'Caregiver invitation sent.');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _feedback = 'Caregiver invite failed: $e');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  Future<void> _saveBackendUrl() async {
    setState(() {
      _busy = true;
      _feedback = null;
    });
    final err = await context.read<NavicaneApiClient>().configureBackendUrl(
          _urlCtrl.text,
          allowHttpForLocalDev: _allowHttpDev,
        );
    if (mounted) {
      setState(() {
        _busy = false;
        _feedback = err ?? 'Backend URL saved and checked.';
      });
    }
  }

  Future<void> _submitAuth() async {
    setState(() {
      _busy = true;
      _feedback = null;
    });
    final api = context.read<NavicaneApiClient>();
    final sos = context.read<SosCoordinator>();
    try {
      if (_isRegisterMode) {
        await api.register(
          email: _emailCtrl.text,
          password: _passwordCtrl.text,
          fullName: _nameCtrl.text,
        );
      } else {
        await api.login(
          email: _emailCtrl.text,
          password: _passwordCtrl.text,
        );
      }
      _passwordCtrl.clear();
      await _loadCaregivers();
      await sos.initialize(isAuthenticated: true);
      if (mounted) {
        setState(() => _feedback = 'Signed in successfully.');
      }
    } catch (e) {
      if (mounted) {
        setState(() => _feedback = 'Authentication failed: $e');
      }
    } finally {
      if (mounted) setState(() => _busy = false);
    }
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _emailCtrl.dispose();
    _passwordCtrl.dispose();
    _nameCtrl.dispose();
    _inviteEmailCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final api = context.watch<NavicaneApiClient>();
    final sos = context.watch<SosCoordinator>();

    return Scaffold(
      appBar: AppBar(title: const Text('Settings & Backend')),
      body: SafeArea(
        child: ListView(
          padding: const EdgeInsets.all(16),
          children: [
            // Backend configuration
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
                            'NAVICANE Backend Server',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                        ),
                        const SizedBox(width: 8),
                        StatusBadge(
                          label: api.backendReachable ? 'ONLINE' : 'UNREACHABLE',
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
                        labelText: 'Backend HTTPS Base URL',
                        hintText: 'https://api.your-navicane-host.com',
                      ),
                    ),
                    CheckboxListTile(
                      contentPadding: EdgeInsets.zero,
                      value: _allowHttpDev,
                      onChanged: (v) => setState(() => _allowHttpDev = v ?? false),
                      title: const Text(
                        'Allow HTTP for local development testing only',
                        style: TextStyle(fontSize: 13),
                      ),
                    ),
                    ElevatedButton(
                      onPressed: _busy ? null : _saveBackendUrl,
                      child: const Text('Save & Test Connection'),
                    ),
                  ],
                ),
              ),
            ),

            const SizedBox(height: 14),

            // Authentication
            Card(
              child: Padding(
                padding: const EdgeInsets.all(16),
                child: api.isAuthenticated
                    ? Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'Signed-In Account',
                            style: TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 6),
                          Text('Email: ${api.currentUser!.email}'),
                          Text('Role: ${api.currentUser!.role}'),
                          const SizedBox(height: 12),
                          OutlinedButton.icon(
                            onPressed: api.logout,
                            icon: const Icon(Icons.logout),
                            label: const Text('Sign Out'),
                          ),
                        ],
                      )
                    : Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            _isRegisterMode ? 'Create Account' : 'Sign In',
                            style: const TextStyle(
                              fontSize: 16,
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          const SizedBox(height: 10),
                          if (_isRegisterMode) ...[
                            TextField(
                              controller: _nameCtrl,
                              decoration:
                                  const InputDecoration(labelText: 'Full Name'),
                            ),
                            const SizedBox(height: 10),
                          ],
                          TextField(
                            controller: _emailCtrl,
                            keyboardType: TextInputType.emailAddress,
                            decoration: const InputDecoration(labelText: 'Email'),
                          ),
                          const SizedBox(height: 10),
                          TextField(
                            controller: _passwordCtrl,
                            obscureText: true,
                            decoration:
                                const InputDecoration(labelText: 'Password'),
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton(
                            onPressed:
                                _busy || !api.isConfigured ? null : _submitAuth,
                            child: Text(_isRegisterMode ? 'Register' : 'Sign In'),
                          ),
                          TextButton(
                            onPressed: () => setState(
                                () => _isRegisterMode = !_isRegisterMode),
                            child: Text(
                              _isRegisterMode
                                  ? 'Already have an account? Sign In'
                                  : 'Need an account? Register',
                            ),
                          ),
                        ],
                      ),
              ),
            ),

            if (_feedback != null) ...[
              const SizedBox(height: 10),
              Text(
                _feedback!,
                style: const TextStyle(
                  fontWeight: FontWeight.w600,
                  color: NavicaneColors.primary,
                ),
              ),
            ],

            const SizedBox(height: 14),

            // Caregivers & Telegram status
            if (api.isAuthenticated)
              Card(
                child: Padding(
                  padding: const EdgeInsets.all(16),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          const Expanded(
                            child: Text(
                              'Caregivers & Telegram',
                              style: TextStyle(
                                fontSize: 16,
                                fontWeight: FontWeight.w700,
                              ),
                            ),
                          ),
                          IconButton(
                            onPressed: _loadCaregivers,
                            icon: const Icon(Icons.refresh),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      TextField(
                        controller: _inviteEmailCtrl,
                        keyboardType: TextInputType.emailAddress,
                        decoration: const InputDecoration(
                          labelText: 'Caregiver Email',
                          hintText: 'caregiver@example.com',
                        ),
                      ),
                      const SizedBox(height: 8),
                      OutlinedButton.icon(
                        onPressed: _busy ? null : _inviteCaregiver,
                        icon: const Icon(Icons.person_add_alt_1_outlined),
                        label: const Text('Invite Caregiver'),
                      ),
                      const Divider(height: 24),
                      if (_caregivers.isEmpty)
                        const Text(
                          'No active caregivers linked yet.',
                          style: TextStyle(color: NavicaneColors.inkSecondary),
                        )
                      else
                        ..._caregivers.map(
                          (cg) => ListTile(
                            contentPadding: EdgeInsets.zero,
                            title: Text(
                                cg.fullName.isNotEmpty ? cg.fullName : cg.email),
                            subtitle: Text('Telegram: ${cg.telegramStatus}'),
                            trailing: cg.telegramStatus != 'LINKED'
                                ? TextButton(
                                    onPressed: () async {
                                      final link = await api
                                          .createTelegramLink(cg.linkId);
                                      if (link.deepLink != null) {
                                        await launchUrl(
                                          Uri.parse(link.deepLink!),
                                          mode: LaunchMode.externalApplication,
                                        );
                                      }
                                    },
                                    child: const Text('Link Bot'),
                                  )
                                : const StatusBadge(
                                    label: 'LINKED',
                                    tone: BadgeTone.success,
                                  ),
                          ),
                        ),
                    ],
                  ),
                ),
              ),

            const SizedBox(height: 14),

            // Location sharing consent & permissions
            Card(
              child: Column(
                children: [
                  SwitchListTile(
                    value: sos.sharingConsentGranted,
                    onChanged: sos.setSharingConsent,
                    title: const Text('Emergency Location Sharing Consent'),
                    subtitle: const Text(
                      'Allows 10-minute foreground GPS updates during active SOS.',
                    ),
                  ),
                  ListTile(
                    leading: const Icon(Icons.security),
                    title: const Text('Android Permissions'),
                    subtitle: const Text('Bluetooth & Foreground Location'),
                    trailing: const Icon(Icons.chevron_right),
                    onTap: () {
                      Navigator.of(context).push(
                        MaterialPageRoute<void>(
                          builder: (_) => const PermissionsScreen(),
                        ),
                      );
                    },
                  ),
                ],
              ),
            ),

            const SizedBox(height: 14),
            const Card(
              child: Padding(
                padding: EdgeInsets.all(14),
                child: Text(
                  'Operating Mode Notice: NAVICANE runs in foreground-only mode. Bluetooth cane monitoring and 10-minute GPS sharing pause if the app is closed or terminated.',
                  style: TextStyle(
                    fontSize: 12,
                    color: NavicaneColors.inkSecondary,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}
