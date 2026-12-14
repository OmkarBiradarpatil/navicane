import 'package:flutter/material.dart';
import '../../core/theme/navicane_theme.dart';

enum BadgeTone { neutral, info, success, warning, danger }

class StatusBadge extends StatelessWidget {
  const StatusBadge({
    super.key,
    required this.label,
    this.tone = BadgeTone.neutral,
    this.icon,
  });

  final String label;
  final BadgeTone tone;
  final IconData? icon;

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (tone) {
      BadgeTone.info => (NavicaneColors.primarySoft, NavicaneColors.primary),
      BadgeTone.success => (NavicaneColors.successSoft, NavicaneColors.success),
      BadgeTone.warning => (NavicaneColors.warningSoft, NavicaneColors.warning),
      BadgeTone.danger => (NavicaneColors.emergencySoft, NavicaneColors.emergency),
      BadgeTone.neutral => (NavicaneColors.surfaceMuted, NavicaneColors.inkSecondary),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 6),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(999),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (icon != null) ...[
            Icon(icon, size: 14, color: fg),
            const SizedBox(width: 5),
          ],
          Flexible(
            child: Text(
              label,
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: fg,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
