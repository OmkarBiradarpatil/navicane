import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/api_models.dart';
import '../../services/api_client.dart';
import '../../shared/widgets/status_badge.dart';

enum TelegramPairingState {
  notConnected('Not connected', BadgeTone.neutral),
  pairingInitiated('Pairing initiated', BadgeTone.info),
  waitingForCaregiver('Waiting for caregiver', BadgeTone.warning),
  verifyingCaregiver('Verifying caregiver', BadgeTone.info),
  connectedVerified('Connected and verified', BadgeTone.success),
  testAlertSending('Test alert sending', BadgeTone.info),
  testAlertDelivered('Test alert delivered', BadgeTone.success),
  pairingExpired('Pairing expired', BadgeTone.warning),
  deliveryFailed('Delivery failed', BadgeTone.danger),
  disconnected('Disconnected', BadgeTone.neutral);

  const TelegramPairingState(this.label, this.tone);
  final String label;
  final BadgeTone tone;
}

class CaregiversScreen extends StatefulWidget {
  const CaregiversScreen({super.key});

  @override
  State<CaregiversScreen> createState() => _CaregiversScreenState();
}

class _CaregiversScreenState extends State<CaregiversScreen> {
  final _emailCtrl = TextEditingController();
  bool _loading = true;
  bool _busy = false;
  List<CaregiverSummary> _caregivers = const [];
  List<PendingInvitationItem> _sent = const [];
  List<PendingInvitationItem> _received = const [];
  TelegramLinkOut? _activePairing;
  TelegramPairingState _tgState = TelegramPairingState.notConnected;
  String? _message;
  bool _isError = false;

  @override
  void initState() {
    super.initState();
    _refresh();
  }

  @override
  void dispose() {
    _emailCtrl.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    final api = context.read<NavicaneApiClient>();
    if (!api.isAuthenticated) {
      setState(() => _loading = false);
      return;
    }
    setState(() {
      if (_tgState == TelegramPairingState.waitingForCaregiver) {
        _tgState = TelegramPairingState.verifyingCaregiver;
      }
    });
    try {
      final cgs = await api.listCaregivers();
      final pending = await api.listPendingInvitations();
      if (!mounted) return;
      final anyLinked = cgs.any((c) => c.telegramStatus == 'LINKED');
      final expired = _activePairing != null &&
          DateTime.now().toUtc().isAfter(_activePairing!.expiresAt.toUtc());
      setState(() {
        _caregivers = cgs;
        _sent = pending['sent'] ?? const [];
        _received = pending['received'] ?? const [];
        _loading = false;
        if (anyLinked) {
          if (_tgState != TelegramPairingState.testAlertDelivered &&
              _tgState != TelegramPairingState.deliveryFailed) {
            _tgState = TelegramPairingState.connectedVerified;
          }
        } else if (expired) {
          _tgState = TelegramPairingState.pairingExpired;
        } else if (_activePairing != null) {
          _tgState = TelegramPairingState.waitingForCaregiver;
        } else {
          _tgState = TelegramPairingState.notConnected;
        }
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _loading = false;
        _message = 'Failed to load caregivers: $e';
        _isError = true;
      });
    }
  }

  Future<void> _invite() async {
    final email = _emailCtrl.text.trim();
    if (email.isEmpty) return;
    setState(() {
      _busy = true;
      _message = null;
    });
    final api = context.read<NavicaneApiClient>();
    try {
      await api.inviteCaregiver(email);
      _emailCtrl.clear();
      await _refresh();
      if (!mounted) return;
      setState(() {
        _busy = false;
        _message = 'Caregiver invitation sent.';
        _isError = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _message = 'Invite failed: $e';
        _isError = true;
      });
    }
  }

  Future<void> _connectTelegram(String relationshipId) async {
    setState(() {
      _busy = true;
      _message = null;
      _tgState = TelegramPairingState.pairingInitiated;
    });
    final api = context.read<NavicaneApiClient>();
    try {
      final link = await api.createTelegramLink(relationshipId);
      if (!mounted) return;
      setState(() {
        _busy = false;
        _activePairing = link;
        _tgState = TelegramPairingState.waitingForCaregiver;
        _message =
            'Pairing code generated. Ask your caregiver to open @NavicaneCareBot and tap Start, then tap Verify Status.';
        _isError = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _tgState = TelegramPairingState.deliveryFailed;
        _message = 'Could not generate Telegram pairing code: $e';
        _isError = true;
      });
    }
  }

  Future<void> _openTelegramBot() async {
    final url = _activePairing?.deepLink ?? 'https://t.me/NavicaneCareBot';
    await launchUrl(
      Uri.parse(url),
      mode: LaunchMode.externalApplication,
    );
  }

  Future<void> _sendTestAlert({String? relationshipId}) async {
    setState(() {
      _busy = true;
      _message = null;
      _tgState = TelegramPairingState.testAlertSending;
    });
    final api = context.read<NavicaneApiClient>();
    try {
      final res = await api.sendTelegramTestAlert(
        relationshipId: relationshipId,
      );
      final ok = res['ok'] == true;
      final msg = (res['message'] as String?) ?? 'Test alert processed.';
      if (!mounted) return;
      setState(() {
        _busy = false;
        _tgState = ok
            ? TelegramPairingState.testAlertDelivered
            : TelegramPairingState.deliveryFailed;
        _message = msg;
        _isError = !ok;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _tgState = TelegramPairingState.deliveryFailed;
        _message = 'Test alert failed: $e';
        _isError = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final firstUnlinked = _caregivers
        .where((c) => c.telegramStatus != 'LINKED')
        .cast<CaregiverSummary?>()
        .firstWhere((_) => true, orElse: () => null);
    final hasLinked = _caregivers.any((c) => c.telegramStatus == 'LINKED');

    return Scaffold(
      appBar: AppBar(
        title: const Text('Emergency Contacts & Telegram'),
        actions: [
          IconButton(
            tooltip: 'Verify Status',
            onPressed: _loading ? null : _refresh,
            icon: const Icon(Icons.refresh),
          ),
        ],
      ),
      body: _loading
          ? const Center(child: CircularProgressIndicator())
          : ListView(
              padding: const EdgeInsets.all(16),
              children: [
                // Prominent Connect Telegram Card
                Card(
                  color: NavicaneColors.primarySoft,
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Row(
                          children: [
                            const Icon(
                              Icons.send,
                              color: NavicaneColors.primary,
                            ),
                            const SizedBox(width: 8),
                            const Expanded(
                              child: Text(
                                'Connect Telegram (@NavicaneCareBot)',
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w800,
                                ),
                              ),
                            ),
                            StatusBadge(
                              label: _tgState.label,
                              tone: _tgState.tone,
                            ),
                          ],
                        ),
                        const SizedBox(height: 8),
                        const Text(
                          '1. Invite a caregiver below and have them accept.\n'
                          '2. Tap Connect Telegram to create a single-use pairing code.\n'
                          '3. Caregiver opens @NavicaneCareBot and sends /start <code>.\n'
                          '4. Tap Verify Status, then Send Test Alert to confirm.',
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 8,
                          runSpacing: 8,
                          children: [
                            ElevatedButton.icon(
                              onPressed: (_busy || firstUnlinked == null)
                                  ? null
                                  : () => _connectTelegram(firstUnlinked.linkId),
                              icon: const Icon(Icons.link),
                              label: const Text('Connect Telegram'),
                            ),
                            OutlinedButton.icon(
                              onPressed: _openTelegramBot,
                              icon: const Icon(Icons.open_in_new),
                              label: const Text('Open Telegram'),
                            ),
                            OutlinedButton.icon(
                              onPressed: _busy ? null : _refresh,
                              icon: const Icon(Icons.verified_user_outlined),
                              label: const Text('Verify Status'),
                            ),
                            if (hasLinked)
                              ElevatedButton.icon(
                                onPressed: _busy ? null : () => _sendTestAlert(),
                                icon: const Icon(Icons.notifications_active),
                                label: const Text('Send Test Alert'),
                              ),
                          ],
                        ),
                        if (_activePairing != null) ...[
                          const SizedBox(height: 10),
                          Container(
                            padding: const EdgeInsets.all(10),
                            decoration: BoxDecoration(
                              color: Colors.white,
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: Row(
                              children: [
                                Expanded(
                                  child: Text(
                                    'Code: ${_activePairing!.linkingCode}',
                                    style: const TextStyle(
                                      fontWeight: FontWeight.w700,
                                    ),
                                  ),
                                ),
                                IconButton(
                                  tooltip: 'Copy pairing link',
                                  onPressed: () {
                                    Clipboard.setData(
                                      ClipboardData(
                                        text: _activePairing!.deepLink ??
                                            '/start ${_activePairing!.linkingCode}',
                                      ),
                                    );
                                    ScaffoldMessenger.of(context).showSnackBar(
                                      const SnackBar(
                                        content: Text('Pairing link copied.'),
                                      ),
                                    );
                                  },
                                  icon: const Icon(Icons.copy, size: 18),
                                ),
                              ],
                            ),
                          ),
                        ],
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),

                if (_message != null) ...[
                  Container(
                    padding: const EdgeInsets.all(12),
                    decoration: BoxDecoration(
                      color: _isError
                          ? NavicaneColors.emergencySoft
                          : NavicaneColors.successSoft,
                      borderRadius: BorderRadius.circular(12),
                    ),
                    child: Text(
                      _message!,
                      style: TextStyle(
                        color: _isError
                            ? NavicaneColors.emergency
                            : NavicaneColors.success,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 12),
                ],
                Card(
                  child: Padding(
                    padding: const EdgeInsets.all(16),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        Text(
                          'Invite Caregiver',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 8),
                        TextField(
                          controller: _emailCtrl,
                          keyboardType: TextInputType.emailAddress,
                          decoration: const InputDecoration(
                            labelText: 'Caregiver Email',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        ElevatedButton.icon(
                          onPressed: _busy ? null : _invite,
                          icon: const Icon(Icons.person_add),
                          label: const Text('Send Invitation'),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
                Text(
                  'Authorized Caregivers',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                if (_caregivers.isEmpty)
                  const Card(
                    child: Padding(
                      padding: EdgeInsets.all(16),
                      child: Text(
                        'No active caregivers linked yet. Invite a caregiver and connect @NavicaneCareBot.',
                      ),
                    ),
                  ),
                ..._caregivers.map(
                  (cg) => Card(
                    child: Padding(
                      padding: const EdgeInsets.all(16),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Row(
                            children: [
                              Expanded(
                                child: Text(
                                  cg.fullName.isNotEmpty
                                      ? cg.fullName
                                      : cg.email,
                                  style:
                                      Theme.of(context).textTheme.titleMedium,
                                ),
                              ),
                              StatusBadge(
                                label: cg.telegramStatus,
                                tone: cg.telegramStatus == 'LINKED'
                                    ? BadgeTone.success
                                    : BadgeTone.warning,
                              ),
                            ],
                          ),
                          const SizedBox(height: 4),
                          Text(cg.email),
                          if (cg.telegramUsername != null)
                            Text('Telegram: @${cg.telegramUsername}'),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              if (cg.telegramStatus != 'LINKED')
                                OutlinedButton.icon(
                                  onPressed: _busy
                                      ? null
                                      : () => _connectTelegram(cg.linkId),
                                  icon: const Icon(Icons.send),
                                  label: const Text('Connect Telegram'),
                                )
                              else ...[
                                OutlinedButton.icon(
                                  onPressed: _busy
                                      ? null
                                      : () => _sendTestAlert(
                                            relationshipId: cg.linkId,
                                          ),
                                  icon: const Icon(Icons.notifications_active),
                                  label: const Text('Test Alert'),
                                ),
                                OutlinedButton.icon(
                                  onPressed: _busy
                                      ? null
                                      : () async {
                                          await context
                                              .read<NavicaneApiClient>()
                                              .unlinkTelegram(cg.linkId);
                                          if (!mounted) return;
                                          setState(() {
                                            _tgState =
                                                TelegramPairingState.disconnected;
                                          });
                                          await _refresh();
                                        },
                                  icon: const Icon(Icons.link_off),
                                  label: const Text('Disconnect'),
                                ),
                              ],
                              TextButton.icon(
                                onPressed: _busy
                                    ? null
                                    : () async {
                                        await context
                                            .read<NavicaneApiClient>()
                                            .revokeCaregiver(cg.linkId);
                                        await _refresh();
                                      },
                                icon: const Icon(
                                  Icons.remove_circle_outline,
                                  color: NavicaneColors.emergency,
                                ),
                                label: const Text(
                                  'Revoke',
                                  style: TextStyle(
                                    color: NavicaneColors.emergency,
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
                if (_sent.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text(
                    'Pending Sent Invitations',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: 8),
                  ..._sent.map(
                    (inv) => Card(
                      child: ListTile(
                        title: Text(inv.caregiverEmail),
                        subtitle: Text('Code: ${inv.inviteCode} · ${inv.status}'),
                        trailing: TextButton(
                          onPressed: _busy
                              ? null
                              : () async {
                                  await context
                                      .read<NavicaneApiClient>()
                                      .revokeInvitation(inv.id);
                                  await _refresh();
                                },
                          child: const Text('Revoke'),
                        ),
                      ),
                    ),
                  ),
                ],
                if (_received.isNotEmpty) ...[
                  const SizedBox(height: 12),
                  Text(
                    'Received Invitations',
                    style: Theme.of(context).textTheme.titleMedium,
                  ),
                  const SizedBox(height: 8),
                  ..._received.map(
                    (inv) => Card(
                      child: ListTile(
                        title: Text(inv.caregiverEmail),
                        subtitle: Text('Status: ${inv.status}'),
                        trailing: ElevatedButton(
                          onPressed: _busy
                              ? null
                              : () async {
                                  await context
                                      .read<NavicaneApiClient>()
                                      .acceptInvitation(inv.id);
                                  await _refresh();
                                },
                          child: const Text('Accept'),
                        ),
                      ),
                    ),
                  ),
                ],
              ],
            ),
    );
  }
}
