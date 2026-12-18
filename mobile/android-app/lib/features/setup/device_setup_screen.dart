import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../services/api_client.dart';
import '../../shared/widgets/status_badge.dart';

class DeviceSetupScreen extends StatefulWidget {
  const DeviceSetupScreen({
    super.key,
    required this.onSetupComplete,
  });

  final VoidCallback onSetupComplete;

  @override
  State<DeviceSetupScreen> createState() => _DeviceSetupScreenState();
}

class _DeviceSetupScreenState extends State<DeviceSetupScreen> {
  final _formKey = GlobalKey<FormState>();
  final _urlCtrl = TextEditingController();
  final _nameCtrl = TextEditingController(text: 'NAVICANE User');
  final _labelCtrl = TextEditingController(text: 'My NAVICANE');

  bool _allowHttpDev = false;
  bool _testingConnection = false;
  bool _provisioning = false;
  String? _statusMessage;
  bool _connectionOk = false;

  @override
  void initState() {
    super.initState();
    final api = context.read<NavicaneApiClient>();
    _urlCtrl.text = api.baseUrl;
    _allowHttpDev = api.allowHttpForLocalDev;
    _connectionOk = api.backendReachable;
  }

  @override
  void dispose() {
    _urlCtrl.dispose();
    _nameCtrl.dispose();
    _labelCtrl.dispose();
    super.dispose();
  }

  Future<void> _testConnection() async {
    setState(() {
      _testingConnection = true;
      _statusMessage = null;
    });
    final api = context.read<NavicaneApiClient>();
    final err = await api.configureBackendUrl(
      _urlCtrl.text,
      allowHttpForLocalDev: _allowHttpDev,
    );
    if (!mounted) return;
    setState(() {
      _testingConnection = false;
      if (err != null) {
        _connectionOk = false;
        _statusMessage = err;
      } else if (api.backendReachable) {
        _connectionOk = true;
        _statusMessage = 'Connected to NAVICANE backend.';
      } else {
        _connectionOk = false;
        _statusMessage = api.lastError ?? 'Backend unreachable.';
      }
    });
  }

  Future<void> _provision() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _provisioning = true;
      _statusMessage = null;
    });
    final api = context.read<NavicaneApiClient>();
    final urlErr = await api.configureBackendUrl(
      _urlCtrl.text,
      allowHttpForLocalDev: _allowHttpDev,
    );
    if (urlErr != null) {
      if (!mounted) return;
      setState(() {
        _provisioning = false;
        _statusMessage = urlErr;
      });
      return;
    }

    try {
      final existingIdent = api.pairedDeviceIdentifier;
      final ident = (existingIdent != null && existingIdent.isNotEmpty)
          ? existingIdent
          : 'android-${DateTime.now().millisecondsSinceEpoch}';
      await api.provisionDevice(
        deviceIdentifier: ident,
        label: _labelCtrl.text,
        fullName: _nameCtrl.text,
      );
      if (!mounted) return;
      widget.onSetupComplete();
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _provisioning = false;
        _statusMessage = 'Device setup failed: $e';
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('NAVICANE Device Setup')),
      body: SafeArea(
        child: SingleChildScrollView(
          padding: const EdgeInsets.all(20),
          child: Form(
            key: _formKey,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                const StatusBadge(
                  label: 'SECURE DEVICE PROVISIONING',
                  tone: BadgeTone.info,
                ),
                const SizedBox(height: 12),
                Text(
                  'Set up your NAVICANE Companion',
                  style: Theme.of(context).textTheme.headlineMedium,
                ),
                const SizedBox(height: 8),
                const Text(
                  'No account password is required. This phone receives a dedicated encrypted device identity stored in Android Keystore so your emergency sessions and caregivers stay authorized.',
                ),
                const SizedBox(height: 20),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          '1. Backend Server',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 8),
                        TextFormField(
                          controller: _urlCtrl,
                          keyboardType: TextInputType.url,
                          decoration: const InputDecoration(
                            labelText: 'Backend URL',
                            hintText:
                                'https://your-server.example or http://192.168.1.10:8000',
                            border: OutlineInputBorder(),
                          ),
                          validator: (v) {
                            if (v == null || v.trim().isEmpty) {
                              return 'Enter the NAVICANE backend URL.';
                            }
                            return null;
                          },
                        ),
                        const SizedBox(height: 8),
                        CheckboxListTile(
                          contentPadding: EdgeInsets.zero,
                          value: _allowHttpDev,
                          onChanged: (v) =>
                              setState(() => _allowHttpDev = v ?? false),
                          title: const Text(
                            'Allow HTTP for local Wi-Fi testing only',
                          ),
                          subtitle: const Text(
                            'Use your laptop Wi-Fi IPv4 (not localhost) when testing locally.',
                          ),
                        ),
                        OutlinedButton.icon(
                          onPressed:
                              _testingConnection ? null : _testConnection,
                          icon: _testingConnection
                              ? const SizedBox(
                                  width: 16,
                                  height: 16,
                                  child:
                                      CircularProgressIndicator(strokeWidth: 2),
                                )
                              : const Icon(Icons.wifi_find),
                          label: const Text('Test Backend Connection'),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 16),
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          '2. Device & Owner Identity',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _nameCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Your Name',
                            border: OutlineInputBorder(),
                          ),
                          validator: (v) => (v == null || v.trim().isEmpty)
                              ? 'Enter your name.'
                              : null,
                        ),
                        const SizedBox(height: 12),
                        TextFormField(
                          controller: _labelCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Device Label',
                            border: OutlineInputBorder(),
                          ),
                          validator: (v) => (v == null || v.trim().isEmpty)
                              ? 'Enter a device label.'
                              : null,
                        ),
                      ],
                    ),
                  ),
                ),
                if (_statusMessage != null) ...[
                  const SizedBox(height: 14),
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: _connectionOk
                          ? NavicaneColors.successSoft
                          : NavicaneColors.emergencySoft,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      _statusMessage!,
                      style: TextStyle(
                        color: _connectionOk
                            ? NavicaneColors.success
                            : NavicaneColors.emergency,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                ],
                const SizedBox(height: 20),
                ElevatedButton.icon(
                  onPressed: _provisioning ? null : _provision,
                  icon: _provisioning
                      ? const SizedBox(
                          width: 18,
                          height: 18,
                          child: CircularProgressIndicator(
                            strokeWidth: 2,
                            color: Colors.white,
                          ),
                        )
                      : const Icon(Icons.verified_user),
                  label: Text(
                    _provisioning
                        ? 'Provisioning Device...'
                        : 'Complete Device Setup',
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}
