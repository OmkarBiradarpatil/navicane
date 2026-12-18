import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import '../../models/api_models.dart';
import '../../services/ble_service.dart';
import '../../services/location_service.dart';
import '../../services/platform_service.dart';
import '../../services/voice_manager.dart';

class AssistantCommandSheet extends StatefulWidget {
  const AssistantCommandSheet({
    super.key,
    required this.emergencyProfile,
    required this.onTriggerSos,
  });

  final EmergencyProfile? emergencyProfile;
  final VoidCallback onTriggerSos;

  @override
  State<AssistantCommandSheet> createState() => _AssistantCommandSheetState();
}

class _AssistantCommandSheetState extends State<AssistantCommandSheet> {
  final _destCtrl = TextEditingController();
  String? _feedback;

  @override
  void dispose() {
    _destCtrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final voice = context.read<VoiceManager>();
    final ble = context.read<BleService>();
    final loc = context.read<LocationService>();

    return Padding(
      padding: EdgeInsets.only(
        left: 20,
        right: 20,
        top: 20,
        bottom: MediaQuery.of(context).viewInsets.bottom + 24,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            'NAVICANE Voice Assistant',
            style: Theme.of(context).textTheme.titleLarge,
          ),
          const SizedBox(height: 6),
          const Text(
            'Launch device voice assistant or use quick accessible actions below.',
          ),
          const SizedBox(height: 14),
          ElevatedButton.icon(
            onPressed: () async {
              final opened = await PlatformService.launchVoiceAssistant();
              if (!mounted) return;
              if (!opened) {
                setState(() {
                  _feedback =
                      'System voice assistant is unavailable on this device. Use the actions below.';
                });
              }
            },
            icon: const Icon(Icons.mic),
            label: const Text('Open Android Voice Assistant'),
          ),
          const SizedBox(height: 12),
          OutlinedButton.icon(
            onPressed: () async {
              final caneText = ble.isConnected
                  ? 'Smart cane connected.'
                  : 'Smart cane disconnected.';
              final gpsText = loc.latestSnapshot?.hasCoordinates == true
                  ? 'GPS coordinates available.'
                  : 'GPS coordinates unavailable.';
              await voice.speakText('$caneText $gpsText', bypassDedup: true);
              if (mounted) {
                setState(() => _feedback = '$caneText $gpsText');
              }
            },
            icon: const Icon(Icons.volume_up),
            label: const Text('Speak Cane & GPS Status'),
          ),
          if (widget.emergencyProfile != null) ...[
            const SizedBox(height: 8),
            OutlinedButton.icon(
              onPressed: () => PlatformService.openDialer(
                widget.emergencyProfile!.primaryContactPhone,
              ),
              icon: const Icon(Icons.call),
              label: Text(
                'Call ${widget.emergencyProfile!.primaryContactName}',
              ),
            ),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _destCtrl,
                  decoration: const InputDecoration(
                    labelText: 'Walking Navigation Destination',
                    border: OutlineInputBorder(),
                    isDense: true,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              ElevatedButton(
                onPressed: () async {
                  final ok = await PlatformService.openWalkingNavigation(
                    _destCtrl.text,
                  );
                  if (!ok && mounted) {
                    setState(() => _feedback = 'Enter a valid destination.');
                  }
                },
                child: const Text('Walk'),
              ),
            ],
          ),
          const SizedBox(height: 12),
          TextButton.icon(
            onPressed: () {
              Navigator.of(context).pop();
              widget.onTriggerSos();
            },
            icon: const Icon(Icons.emergency, color: Colors.red),
            label: const Text(
              'Open Emergency SOS',
              style: TextStyle(color: Colors.red),
            ),
          ),
          if (_feedback != null) ...[
            const SizedBox(height: 8),
            Text(
              _feedback!,
              style: const TextStyle(fontWeight: FontWeight.w600),
            ),
          ],
        ],
      ),
    );
  }
}
