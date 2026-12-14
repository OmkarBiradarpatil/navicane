import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';
import '../../core/theme/navicane_theme.dart';
import '../../services/api_client.dart';
import '../../services/sos_coordinator.dart';
import '../../shared/widgets/status_badge.dart';

class HistoryScreen extends StatefulWidget {
  const HistoryScreen({super.key});

  @override
  State<HistoryScreen> createState() => _HistoryScreenState();
}

class _HistoryScreenState extends State<HistoryScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (context.read<NavicaneApiClient>().isAuthenticated) {
        context.read<SosCoordinator>().refreshHistory();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final sos = context.watch<SosCoordinator>();
    final api = context.watch<NavicaneApiClient>();

    return Scaffold(
      appBar: AppBar(
        title: const Text('Emergency History'),
        actions: [
          if (api.isAuthenticated)
            IconButton(
              onPressed: sos.refreshHistory,
              icon: const Icon(Icons.refresh),
            ),
        ],
      ),
      body: !api.isAuthenticated
          ? const Center(
              child: Padding(
                padding: EdgeInsets.all(24),
                child: Text(
                  'Sign in under Settings to view persisted SOS history from the NAVICANE backend.',
                  textAlign: TextAlign.center,
                  style: TextStyle(color: NavicaneColors.inkSecondary),
                ),
              ),
            )
          : sos.history.isEmpty
              ? const Center(
                  child: Padding(
                    padding: EdgeInsets.all(24),
                    child: Text(
                      'No SOS sessions recorded for this account yet.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: NavicaneColors.inkSecondary),
                    ),
                  ),
                )
              : ListView.separated(
                  padding: const EdgeInsets.all(16),
                  itemCount: sos.history.length,
                  separatorBuilder: (_, __) => const SizedBox(height: 10),
                  itemBuilder: (context, index) {
                    final item = sos.history[index];
                    return Card(
                      child: ListTile(
                        contentPadding: const EdgeInsets.all(16),
                        title: Text(
                          '${item.triggerSource} • ${DateFormat.yMMMd().add_Hm().format(item.startedAt.toLocal())}',
                          style: const TextStyle(fontWeight: FontWeight.w700),
                        ),
                        subtitle: Padding(
                          padding: const EdgeInsets.only(top: 6),
                          child: Text(
                            'Session: ${item.id}\nLocation: ${item.locationAvailability} • Sharing: ${item.sharingStatus}',
                          ),
                        ),
                        trailing: StatusBadge(
                          label: item.emergencyStatus,
                          tone: item.isEmergencyActive
                              ? BadgeTone.danger
                              : BadgeTone.neutral,
                        ),
                      ),
                    );
                  },
                ),
    );
  }
}
