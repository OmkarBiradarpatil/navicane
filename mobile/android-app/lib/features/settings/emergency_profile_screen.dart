import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/api_models.dart';
import '../../services/api_client.dart';

class EmergencyProfileScreen extends StatefulWidget {
  const EmergencyProfileScreen({
    super.key,
    this.onProfileSaved,
  });

  final ValueChanged<EmergencyProfile>? onProfileSaved;

  @override
  State<EmergencyProfileScreen> createState() => _EmergencyProfileScreenState();
}

class _EmergencyProfileScreenState extends State<EmergencyProfileScreen> {
  static const List<String> _bloodGroups = [
    'O+',
    'O-',
    'A+',
    'A-',
    'B+',
    'B-',
    'AB+',
    'AB-',
    'Unknown',
  ];

  final _formKey = GlobalKey<FormState>();
  final _fullNameCtrl = TextEditingController();
  final _primaryNameCtrl = TextEditingController();
  final _primaryPhoneCtrl = TextEditingController();
  final _secondaryNameCtrl = TextEditingController();
  final _secondaryPhoneCtrl = TextEditingController();
  final _medicalNotesCtrl = TextEditingController();
  final _caregiverNotesCtrl = TextEditingController();

  String _bloodGroup = 'O+';
  bool _loading = true;
  bool _saving = false;
  String? _statusMessage;
  bool _statusIsError = false;

  @override
  void initState() {
    super.initState();
    _loadProfile();
  }

  @override
  void dispose() {
    _fullNameCtrl.dispose();
    _primaryNameCtrl.dispose();
    _primaryPhoneCtrl.dispose();
    _secondaryNameCtrl.dispose();
    _secondaryPhoneCtrl.dispose();
    _medicalNotesCtrl.dispose();
    _caregiverNotesCtrl.dispose();
    super.dispose();
  }

  Future<void> _loadProfile() async {
    final api = context.read<NavicaneApiClient>();
    try {
      final profile = await api.getEmergencyProfile();
      if (!mounted) return;
      if (profile != null) {
        _fullNameCtrl.text = profile.fullName;
        _bloodGroup = _bloodGroups.contains(profile.bloodGroup)
            ? profile.bloodGroup
            : 'Unknown';
        _primaryNameCtrl.text = profile.primaryContactName;
        _primaryPhoneCtrl.text = profile.primaryContactPhone;
        _secondaryNameCtrl.text = profile.secondaryContactName ?? '';
        _secondaryPhoneCtrl.text = profile.secondaryContactPhone ?? '';
        _medicalNotesCtrl.text = profile.medicalNotes ?? '';
        _caregiverNotesCtrl.text = profile.caregiverNotes ?? '';
      } else if (api.currentUser != null) {
        _fullNameCtrl.text = api.currentUser!.fullName;
      }
    } catch (e) {
      if (mounted) {
        _statusMessage = 'Could not load emergency profile: $e';
        _statusIsError = true;
      }
    } finally {
      if (mounted) setState(() => _loading = false);
    }
  }

  String? _validatePhone(String? value, {required bool required}) {
    final v = (value ?? '').trim();
    if (v.isEmpty) {
      return required ? 'Mobile number is required.' : null;
    }
    final digits = v.replaceAll(RegExp(r'[^0-9]'), '');
    if (digits.length < 7 || digits.length > 15) {
      return 'Enter a valid mobile number (7-15 digits).';
    }
    if (!RegExp(r'^[0-9+\-() ]+$').hasMatch(v)) {
      return 'Contains invalid characters.';
    }
    return null;
  }

  Future<void> _save() async {
    if (!_formKey.currentState!.validate()) return;
    setState(() {
      _saving = true;
      _statusMessage = null;
    });
    final api = context.read<NavicaneApiClient>();
    try {
      final saved = await api.saveEmergencyProfile(
        EmergencyProfile(
          fullName: _fullNameCtrl.text.trim(),
          bloodGroup: _bloodGroup,
          primaryContactName: _primaryNameCtrl.text.trim(),
          primaryContactPhone: _primaryPhoneCtrl.text.trim(),
          secondaryContactName: _secondaryNameCtrl.text.trim().isEmpty
              ? null
              : _secondaryNameCtrl.text.trim(),
          secondaryContactPhone: _secondaryPhoneCtrl.text.trim().isEmpty
              ? null
              : _secondaryPhoneCtrl.text.trim(),
          medicalNotes: _medicalNotesCtrl.text.trim().isEmpty
              ? null
              : _medicalNotesCtrl.text.trim(),
          caregiverNotes: _caregiverNotesCtrl.text.trim().isEmpty
              ? null
              : _caregiverNotesCtrl.text.trim(),
        ),
      );
      widget.onProfileSaved?.call(saved);
      if (!mounted) return;
      setState(() {
        _saving = false;
        _statusMessage = 'Emergency profile saved securely.';
        _statusIsError = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _saving = false;
        _statusMessage = 'Failed to save: $e';
        _statusIsError = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(title: const Text('Emergency Profile')),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : SingleChildScrollView(
              padding: const EdgeInsets.all(16),
              child: Form(
                key: _formKey,
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    const Text(
                      'Displayed on screen during an active SOS so nearby people and authorized caregivers can assist you. Never shared publicly.',
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _fullNameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Full Name *',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) => (v == null || v.trim().isEmpty)
                          ? 'Full name is required.'
                          : null,
                    ),
                    const SizedBox(height: 12),
                    DropdownButtonFormField<String>(
                      value: _bloodGroup,
                      decoration: const InputDecoration(
                        labelText: 'Blood Group *',
                        border: OutlineInputBorder(),
                      ),
                      items: _bloodGroups
                          .map((bg) => DropdownMenuItem(
                                value: bg,
                                child: Text(bg),
                              ))
                          .toList(),
                      onChanged: (v) {
                        if (v != null) setState(() => _bloodGroup = v);
                      },
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _primaryNameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Primary Emergency Contact Name *',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) => (v == null || v.trim().isEmpty)
                          ? 'Primary contact name is required.'
                          : null,
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _primaryPhoneCtrl,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'Primary Emergency Mobile Number *',
                        hintText: '+91 98765 43210',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) => _validatePhone(v, required: true),
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _secondaryNameCtrl,
                      decoration: const InputDecoration(
                        labelText: 'Secondary Emergency Contact Name (Optional)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _secondaryPhoneCtrl,
                      keyboardType: TextInputType.phone,
                      decoration: const InputDecoration(
                        labelText: 'Secondary Emergency Mobile Number (Optional)',
                        border: OutlineInputBorder(),
                      ),
                      validator: (v) => _validatePhone(v, required: false),
                    ),
                    const SizedBox(height: 16),
                    TextFormField(
                      controller: _medicalNotesCtrl,
                      maxLines: 3,
                      decoration: const InputDecoration(
                        labelText: 'Medical Notes / Allergies (Optional)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    const SizedBox(height: 12),
                    TextFormField(
                      controller: _caregiverNotesCtrl,
                      maxLines: 2,
                      decoration: const InputDecoration(
                        labelText: 'Caregiver Notes (Optional)',
                        border: OutlineInputBorder(),
                      ),
                    ),
                    if (_statusMessage != null) ...[
                      const SizedBox(height: 14),
                      Container(
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: _statusIsError
                              ? NavicaneColors.emergencySoft
                              : NavicaneColors.successSoft,
                          borderRadius: BorderRadius.circular(12),
                        ),
                        child: Text(
                          _statusMessage!,
                          style: TextStyle(
                            color: _statusIsError
                                ? NavicaneColors.emergency
                                : NavicaneColors.success,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 20),
                    ElevatedButton.icon(
                      onPressed: _saving ? null : _save,
                      icon: _saving
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Icon(Icons.save),
                      label: Text(_saving ? 'Saving...' : 'Save Emergency Profile'),
                    ),
                    const SizedBox(height: 10),
                    OutlinedButton.icon(
                      onPressed: _saving
                          ? null
                          : () async {
                              setState(() => _saving = true);
                              try {
                                await context
                                    .read<NavicaneApiClient>()
                                    .deleteEmergencyProfile();
                                if (!mounted) return;
                                _fullNameCtrl.clear();
                                _primaryNameCtrl.clear();
                                _primaryPhoneCtrl.clear();
                                _secondaryNameCtrl.clear();
                                _secondaryPhoneCtrl.clear();
                                _medicalNotesCtrl.clear();
                                _caregiverNotesCtrl.clear();
                                setState(() {
                                  _saving = false;
                                  _statusMessage = 'Emergency profile deleted.';
                                  _statusIsError = false;
                                });
                              } catch (e) {
                                if (!mounted) return;
                                setState(() {
                                  _saving = false;
                                  _statusMessage = 'Delete failed: $e';
                                  _statusIsError = true;
                                });
                              }
                            },
                      icon: const Icon(
                        Icons.delete_outline,
                        color: NavicaneColors.emergency,
                      ),
                      label: const Text(
                        'Delete Emergency Profile',
                        style: TextStyle(color: NavicaneColors.emergency),
                      ),
                    ),
                  ],
                ),
              ),
            ),
    );
  }
}
