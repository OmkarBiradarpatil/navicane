import 'package:flutter/material.dart';
import '../../core/theme/navicane_theme.dart';

class OnboardingScreen extends StatelessWidget {
  const OnboardingScreen({super.key, required this.onContinue});

  final VoidCallback onContinue;

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: SingleChildScrollView(
                padding: const EdgeInsets.fromLTRB(24, 20, 24, 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const Text(
                      'Welcome to NAVICANE',
                      style: TextStyle(
                        fontSize: 28,
                        fontWeight: FontWeight.w800,
                        color: NavicaneColors.inkPrimary,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Your foreground Android companion for the ESP32 smart cane, live GPS, and caregiver SOS alerts.',
                      style: TextStyle(
                        fontSize: 15,
                        color: NavicaneColors.inkSecondary,
                        height: 1.4,
                      ),
                    ),
                    const SizedBox(height: 24),
                    const _OnboardingTile(
                      icon: Icons.bluetooth_searching,
                      title: 'Real ESP32 BLE GATT v1',
                      body:
                          'Connects directly to your NAVICANE cane (FE60–FE65) to receive obstacle telemetry, device status, and physical SOS button events.',
                    ),
                    const SizedBox(height: 12),
                    const _OnboardingTile(
                      icon: Icons.my_location,
                      title: 'Fresh Foreground GPS & 10-Min Updates',
                      body:
                          'Acquires fresh coordinates when SOS is triggered and shares updates every 10 minutes while the app stays open and sharing is active.',
                    ),
                    const SizedBox(height: 12),
                    const _OnboardingTile(
                      icon: Icons.info_outline,
                      title: 'Foreground-Only Operating Mode',
                      body:
                          'Bluetooth and GPS operate only while NAVICANE is open on screen. Closing or terminating the app pauses monitoring.',
                    ),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 8, 24, 16),
              child: SizedBox(
                width: double.infinity,
                child: ElevatedButton(
                  onPressed: onContinue,
                  style: ElevatedButton.styleFrom(
                    minimumSize: const Size.fromHeight(52),
                    backgroundColor: NavicaneColors.primary,
                    foregroundColor: Colors.white,
                  ),
                  child: const Text('Continue to Permissions'),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _OnboardingTile extends StatelessWidget {
  const _OnboardingTile({
    required this.icon,
    required this.title,
    required this.body,
  });

  final IconData icon;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return Card(
      child: Padding(
        padding: const EdgeInsets.all(16),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Container(
              padding: const EdgeInsets.all(10),
              decoration: BoxDecoration(
                color: NavicaneColors.primarySoft,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Icon(icon, color: NavicaneColors.primary),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: NavicaneColors.inkPrimary,
                    ),
                  ),
                  const SizedBox(height: 4),
                  Text(
                    body,
                    style: const TextStyle(
                      fontSize: 13,
                      color: NavicaneColors.inkSecondary,
                      height: 1.35,
                    ),
                  ),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}
