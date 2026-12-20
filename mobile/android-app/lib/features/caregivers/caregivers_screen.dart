import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:provider/provider.dart';
import 'package:url_launcher/url_launcher.dart';
import '../../core/theme/navicane_theme.dart';
import '../../models/api_models.dart';
import '../../services/api_client.dart';
import '../../shared/widgets/status_badge.dart';

class CaregiversScreen extends StatefulWidget {
  const CaregiversScreen({super.key});

  @override
  State<CaregiversScreen> createState() => _CaregiversScreenState();
}

class _CaregiversScreenState extends State<CaregiversScreen> {
  final _emailCtrl = TextEditingController();
  final _tgNameCtrl = TextEditingController();
  bool _loading = true;
  bool _busy = false;
  List<CaregiverSummary> _caregivers = const [];
  List<PendingInvitationItem> _sent = const [];
  List<PendingInvitationItem> _received = const [];
  TelegramLinkOut? _generatedLink;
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
    _tgNameCtrl.dispose();
    super.dispose();
  }

  Future<void> _refresh() async {
    final api = context.read<NavicaneApiClient>();
    if (!api.isAuthenticated) {
      setState(() => _loading = false);
      return;
    }
    try {
      final cgs = await api.listCaregivers();
      final pending = await api.listPendingInvitations();
      if (!mounted) return;
      setState(() {
        _caregivers = cgs;
        _sent = pending['sent'] ?? const [];
        _received = pending['received'] ?? const [];
        _loading = false;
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

  Future<void> _directLinkTelegram() async {
    setState(() {
      _busy = true;
      _message = null;
    });
    final api = context.read<NavicaneApiClient>();
    final label = _tgNameCtrl.text.trim().isEmpty
        ? 'Telegram Caregiver'
        : _tgNameCtrl.text.trim();
    try {
      final link = await api.createDirectTelegramLink(caregiverName: label);
      _tgNameCtrl.clear();
      await _refresh();
      if (!mounted) return;
      setState(() {
        _generatedLink = link;
        _busy = false;
        _message =
            'Direct @NavicaneCareBot link ready! Paste or open it in the caregiver\'s Telegram app (single device, one-time use).';
        _isError = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _message = 'Direct Telegram link failed: $e';
        _isError = true;
      });
    }
  }

  Future<void> _linkTelegram(String relationshipId) async {
    setState(() {
      _busy = true;
      _message = null;
    });
    final api = context.read<NavicaneApiClient>();
    try {
      final link = await api.createTelegramLink(relationshipId);
      if (!mounted) return;
      setState(() {
        _generatedLink = link;
        _busy = false;
        _message =
            'Telegram link generated (${link.linkingCode}). Share or open the link below in @NavicaneCareBot, then refresh.';
        _isError = false;
      });
    } catch (e) {
      if (!mounted) return;
      setState(() {
        _busy = false;
        _message = 'Telegram link failed: $e';
        _isError = true;
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      appBar: AppBar(
        title: const Text('Caregivers & Telegram'),
        actions: [
          IconButton(
            tooltip: 'Refresh',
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
                if (_generatedLink != null) ...[
                  Card(
                    child: Padding(
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          const Text(
                            'One-Time Telegram Linking Code',
                            style: TextStyle(
                              fontWeight: FontWeight.w800,
                              fontSize: 15,
                            ),
                          ),
                          const SizedBox(height: 4),
                          Text(
                            'Expires: ${_generatedLink!.expiresAt.toLocal()}',
                            style: const TextStyle(
                              color: NavicaneColors.inkSecondary,
                              fontSize: 12,
                            ),
                          ),
                          const SizedBox(height: 8),
                          SelectableText(
                            '/start ${_generatedLink!.linkingCode}',
                            style: const TextStyle(
                              fontFamily: 'monospace',
                              fontWeight: FontWeight.w700,
                            ),
                          ),
                          if (_generatedLink!.deepLink != null) ...[
                            const SizedBox(height: 6),
                            SelectableText(
                              _generatedLink!.deepLink!,
                              style: const TextStyle(
                                fontSize: 12,
                                color: NavicaneColors.primary,
                              ),
                            ),
                          ],
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              if (_generatedLink!.deepLink != null)
                                FilledButton.icon(
                                  onPressed: () => launchUrl(
                                    Uri.parse(_generatedLink!.deepLink!),
                                    mode: LaunchMode.externalApplication,
                                  ),
                                  icon: const Icon(Icons.open_in_new, size: 16),
                                  label: const Text('Open Telegram Bot'),
                                ),
                              if (_generatedLink!.deepLink != null)
                                OutlinedButton.icon(
                                  onPressed: () async {
                                    await Clipboard.setData(
                                      ClipboardData(
                                          text: _generatedLink!.deepLink!),
                                    );
                                    if (!mounted) return;
                                    setState(() {
                                      _message = 'Telegram link copied.';
                                      _isError = false;
                                    });
                                  },
                                  icon: const Icon(Icons.copy, size: 16),
                                  label: const Text('Copy Link'),
                                ),
                              OutlinedButton.icon(
                                onPressed: () async {
                                  await Clipboard.setData(
                                    ClipboardData(
                                      text:
                                          '/start ${_generatedLink!.linkingCode}',
                                    ),
                                  );
                                  if (!mounted) return;
                                  setState(() {
                                    _message = '/start command copied.';
                                    _isError = false;
                                  });
                                },
                                icon: const Icon(Icons.code, size: 16),
                                label: const Text('Copy /start Code'),
                              ),
                            ],
                          ),
                        ],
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
                          'Connect via Telegram Bot (No Email)',
                          style: Theme.of(context).textTheme.titleMedium,
                        ),
                        const SizedBox(height: 6),
                        const Text(
                          'Generate a direct @NavicaneCareBot link to paste in your caregiver\'s Telegram app. Connects one device once.',
                          style: TextStyle(
                            fontSize: 12,
                            color: NavicaneColors.inkSecondary,
                          ),
                        ),
                        const SizedBox(height: 10),
                        TextField(
                          controller: _tgNameCtrl,
                          decoration: const InputDecoration(
                            labelText: 'Caregiver Name (optional)',
                            border: OutlineInputBorder(),
                          ),
                        ),
                        const SizedBox(height: 10),
                        FilledButton.icon(
                          onPressed: _busy ? null : _directLinkTelegram,
                          icon: const Icon(Icons.link),
                          label: const Text('Generate NavicaneCareBot Link'),
                        ),
                      ],
                    ),
                  ),
                ),
                const SizedBox(height: 12),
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
                  'Active Caregivers',
                  style: Theme.of(context).textTheme.titleMedium,
                ),
                const SizedBox(height: 8),
                if (_caregivers.isEmpty)
                  const Card(
                    child: Padding(
                      padding: EdgeInsets.all(16),
                      child: Text(
                        'No active caregivers linked yet. Invite a caregiver and link @NavicaneCareBot.',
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
                          if (!cg.email.endsWith('@telegram.navicane.local'))
                            Text(cg.email),
                          if (cg.telegramUsername != null)
                            Text(
                              'Linked Person: ${cg.telegramUsername!.contains(' ') ? cg.telegramUsername! : '@${cg.telegramUsername!}'}',
                              style: const TextStyle(fontWeight: FontWeight.w600),
                            ),
                          if (cg.telegramStatus == 'LINKED')
                            const SelectableText(
                              'Linked Bot: https://t.me/NavicaneCareBot',
                              style: TextStyle(
                                fontSize: 12,
                                color: NavicaneColors.primary,
                              ),
                            ),
                          const SizedBox(height: 10),
                          Wrap(
                            spacing: 8,
                            runSpacing: 8,
                            children: [
                              if (cg.telegramStatus != 'LINKED')
                                OutlinedButton.icon(
                                  onPressed: _busy
                                      ? null
                                      : () => _linkTelegram(cg.linkId),
                                  icon: const Icon(Icons.send),
                                  label: const Text('Link @NavicaneCareBot'),
                                )
                              else
                                OutlinedButton.icon(
                                  onPressed: _busy
                                      ? null
                                      : () async {
                                          await context
                                              .read<NavicaneApiClient>()
                                              .unlinkTelegram(cg.linkId);
                                          await _refresh();
                                        },
                                  icon: const Icon(Icons.link_off),
                                  label: const Text('Unlink Telegram'),
                                ),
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
                                  style:
                                      TextStyle(color: NavicaneColors.emergency),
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
