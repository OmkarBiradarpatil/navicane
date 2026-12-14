import 'package:flutter/material.dart';
import '../../core/theme/navicane_theme.dart';

class SplashScreen extends StatelessWidget {
  const SplashScreen({super.key});

  @override
  Widget build(BuildContext context) {
    return Scaffold(
      backgroundColor: NavicaneColors.surface,
      body: Center(
        child: Padding(
          padding: const EdgeInsets.all(32),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 84,
                height: 84,
                decoration: BoxDecoration(
                  color: NavicaneColors.inkPrimary,
                  borderRadius: BorderRadius.circular(24),
                ),
                child: const Icon(
                  Icons.explore_outlined,
                  color: Color(0xFF38BDF8),
                  size: 44,
                ),
              ),
              const SizedBox(height: 20),
              const Text(
                'NAVICANE',
                style: TextStyle(
                  fontSize: 26,
                  fontWeight: FontWeight.w800,
                  letterSpacing: 1.5,
                  color: NavicaneColors.inkPrimary,
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'Assistive Smart Cane & Emergency Companion',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  color: NavicaneColors.inkSecondary,
                ),
              ),
              const SizedBox(height: 28),
              const SizedBox(
                width: 28,
                height: 28,
                child: CircularProgressIndicator(strokeWidth: 2.5),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
