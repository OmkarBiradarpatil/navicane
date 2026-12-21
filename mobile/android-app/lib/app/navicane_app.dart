import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/theme/navicane_theme.dart';
import '../features/assistant/assistant_sheet.dart';
import '../features/bluetooth/device_discovery_screen.dart';
import '../features/dashboard/home_dashboard_screen.dart';
import '../features/emergency/emergency_sos_screen.dart';
import '../features/history/history_screen.dart';
import '../features/onboarding/onboarding_screen.dart';
import '../features/onboarding/splash_screen.dart';
import '../features/permissions/permissions_screen.dart';
import '../features/settings/settings_screen.dart';
import '../features/setup/device_setup_screen.dart';
import '../models/api_models.dart';
import '../services/api_client.dart';
import '../services/ble_service.dart';
import '../services/location_service.dart';
import '../services/permission_service.dart';
import '../services/platform_service.dart';
import '../services/sos_coordinator.dart';
import '../services/voice_manager.dart';

class NavicaneApp extends StatelessWidget {
  const NavicaneApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MultiProvider(
      providers: [
        ChangeNotifierProvider(create: (_) => PermissionService()),
        ChangeNotifierProvider(create: (_) => LocationService()),
        ChangeNotifierProvider(create: (_) => NavicaneApiClient()),
        ChangeNotifierProvider(create: (_) => BleService()),
        ChangeNotifierProvider(create: (_) => VoiceManager()),
        ChangeNotifierProxyProvider2<NavicaneApiClient, LocationService,
            SosCoordinator>(
          create: (ctx) => SosCoordinator(
            gateway: ApiClientSosGateway(ctx.read<NavicaneApiClient>()),
            locationService: ctx.read<LocationService>(),
          ),
          update: (ctx, api, loc, existing) =>
              existing ??
              SosCoordinator(
                gateway: ApiClientSosGateway(api),
                locationService: loc,
              ),
        ),
      ],
      child: MaterialApp(
        title: 'NAVICANE',
        debugShowCheckedModeBanner: false,
        theme: NavicaneTheme.build(),
        home: const _AppBootstrapShell(),
      ),
    );
  }
}

class _AppBootstrapShell extends StatefulWidget {
  const _AppBootstrapShell();

  @override
  State<_AppBootstrapShell> createState() => _AppBootstrapShellState();
}

class _AppBootstrapShellState extends State<_AppBootstrapShell>
    with WidgetsBindingObserver {
  static const _keyOnboardingDone = 'navicane_onboarding_done';

  bool _initializing = true;
  bool _onboardingDone = false;
  bool _permissionsStepDone = false;
  bool _keepScreenOn = false;
  int _tabIndex = 0;
  DateTime _lastTelemetryForwardUtc = DateTime.fromMillisecondsSinceEpoch(0);
  EmergencyProfile? _cachedProfile;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _bootstrap();
  }

  Future<void> _bootstrap() async {
    final prefs = await SharedPreferences.getInstance();
    final onboardingDone = prefs.getBool(_keyOnboardingDone) ?? false;

    if (!mounted) return;
    final perm = context.read<PermissionService>();
    final locationService = context.read<LocationService>();
    final api = context.read<NavicaneApiClient>();
    final ble = context.read<BleService>();
    final sos = context.read<SosCoordinator>();
    final voice = context.read<VoiceManager>();

    await Future.wait([
      perm.refreshStatuses(),
      api.initialize(),
      ble.initializeAdapterListener(),
      voice.initialize(),
    ]);
    await sos.initialize(isAuthenticated: api.isAuthenticated);
    if (api.isAuthenticated) {
      try {
        _cachedProfile = await api.getEmergencyProfile();
      } catch (_) {}
    }

    var wasBleConnected = ble.isConnected;
    ble.addListener(() {
      final nowConnected = ble.isConnected;
      if (nowConnected && !wasBleConnected) {
        PlatformService.bringToFront();
      }
      wasBleConnected = nowConnected;
    });

    ble.onValidatedSosEvent = (event) async {
      final loc = locationService.latest;
      await PlatformService.stopFallVoiceListening();
      PlatformService.setFallVoiceResultHandler(null);
      await PlatformService.bringToFront();
      await PlatformService.startForegroundService(
        title: 'NAVICANE SOS Active',
        body: 'Emergency session active and sharing location',
      );
      await voice.announceSosActivated(
        profile: _cachedProfile,
        locationStatusText: loc.hasCoordinates
            ? 'GPS coordinates acquired'
            : 'waiting for GPS location',
      );
      sos.triggerSosFromBle(
        event,
        pairedBackendDeviceId: api.pairedDeviceId,
      );
      if (mounted) {
        setState(() => _tabIndex = 2);
      }
    };

    ble.onFallConfirmationRequired = (event) async {
      await PlatformService.bringToFront();
      if (mounted) {
        setState(() => _tabIndex = 2);
      }
      await voice.announceFallConfirmationPrompt();
      final micGranted = await PlatformService.requestMicPermission();
      if (!micGranted) return;
      var handled = false;
      PlatformService.setFallVoiceResultHandler((text, isFinal) async {
        if (handled) return;
        final lower = text.toLowerCase().trim();
        final wantsSos = lower.contains('send sos') ||
            lower.contains('help me') ||
            lower.contains('need help') ||
            lower.contains('emergency') ||
            lower.contains('call for help') ||
            RegExp(r'\bsos\b').hasMatch(lower) ||
            (isFinal && RegExp(r'^no$').hasMatch(lower));
        final isOkay = !wantsSos &&
            (lower.contains("i'm okay") ||
                lower.contains('i am okay') ||
                lower.contains("i'm fine") ||
                lower.contains("i'm safe") ||
                lower.contains('no emergency') ||
                RegExp(r'\b(okay|ok|fine|safe|yes)\b').hasMatch(lower));
        if (wantsSos) {
          handled = true;
          await PlatformService.stopFallVoiceListening();
          PlatformService.setFallVoiceResultHandler(null);
          await ble.sendFallCommand('FALL_SOS', eventId: event.eventId);
        } else if (isOkay) {
          handled = true;
          await PlatformService.stopFallVoiceListening();
          PlatformService.setFallVoiceResultHandler(null);
          await ble.sendFallCommand('FALL_OK', eventId: event.eventId);
        }
      });
      await PlatformService.startFallVoiceListening();
    };

    ble.onAlertEvent = (alert) {
      voice.handleBleAlertEvent(alert);
    };

    ble.onAssistantEvent = (_) async {
      await voice.announceAssistantActivated();
      final launched = await PlatformService.launchVoiceAssistant();
      if (!launched && mounted) {
        _openAssistantSheet();
      }
    };

    ble.onTelemetryForBackend = (result) {
      final devId = api.pairedDeviceId;
      if (!api.isAuthenticated || devId == null || result.rawPayload == null) {
        return;
      }
      if (result.type == 'SOS_EVENT') return;
      final now = DateTime.now().toUtc();
      if (result.type == 'SENSOR_TELEMETRY' &&
          now.difference(_lastTelemetryForwardUtc) < const Duration(seconds: 5)) {
        return;
      }
      _lastTelemetryForwardUtc = now;
      api.ingestDeviceEvent(devId, result.rawPayload!).then(
        (_) {},
        onError: (_) {},
      );
    };

    if (mounted) {
      setState(() {
        _onboardingDone = onboardingDone;
        _permissionsStepDone = onboardingDone;
        _initializing = false;
      });
      if (api.isAuthenticated) {
        voice.announceAppReady();
      }
    }
  }

  void _openAssistantSheet() {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => AssistantCommandSheet(
        emergencyProfile: _cachedProfile,
        onTriggerSos: () => setState(() => _tabIndex = 2),
      ),
    );
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final isForeground = state == AppLifecycleState.resumed;
    context.read<BleService>().setForegroundActive(isForeground);
    context.read<SosCoordinator>().setForegroundActive(isForeground);
    if (isForeground) {
      context.read<PermissionService>().refreshStatuses();
    }
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    if (_initializing) {
      return const SplashScreen();
    }

    if (!_onboardingDone) {
      return OnboardingScreen(
        onContinue: () async {
          final prefs = await SharedPreferences.getInstance();
          await prefs.setBool(_keyOnboardingDone, true);
          if (mounted) {
            setState(() => _onboardingDone = true);
          }
        },
      );
    }

    if (!_permissionsStepDone) {
      return PermissionsScreen(
        onCompleted: () => setState(() => _permissionsStepDone = true),
      );
    }

    final api = context.watch<NavicaneApiClient>();
    final sos = context.watch<SosCoordinator>();
    if (!api.isAuthenticated) {
      return DeviceSetupScreen(
        onSetupComplete: () async {
          final sos = context.read<SosCoordinator>();
          final voice = context.read<VoiceManager>();
          await sos.initialize(isAuthenticated: true);
          try {
            _cachedProfile = await api.getEmergencyProfile();
          } catch (_) {}
          await voice.announceAppReady();
          if (mounted) setState(() {});
        },
      );
    }

    final isFullScreenSos = sos.phase == SosDeliveryPhase.acquiringGps ||
        sos.phase == SosDeliveryPhase.submitting ||
        sos.phase == SosDeliveryPhase.unconfirmedOfflineRetrying ||
        (sos.activeSession != null &&
            sos.activeSession!.isEmergencyActive &&
            sos.activeSession!.isSharingActive);
    if (isFullScreenSos != _keepScreenOn) {
      _keepScreenOn = isFullScreenSos;
      PlatformService.setKeepScreenOn(isFullScreenSos);
    }
    if (isFullScreenSos) {
      return const EmergencySosScreen(fullScreenEmergency: true);
    }

    final tabs = [
      HomeDashboardScreen(
        onOpenSosTab: () => setState(() => _tabIndex = 2),
        onOpenAssistant: _openAssistantSheet,
      ),
      const DeviceDiscoveryScreen(),
      const EmergencySosScreen(),
      const HistoryScreen(),
      SettingsScreen(onDeviceRevoked: () => setState(() => _tabIndex = 0)),
    ];

    return Scaffold(
      body: IndexedStack(
        index: _tabIndex,
        children: tabs,
      ),
      bottomNavigationBar: NavigationBar(
        selectedIndex: _tabIndex,
        onDestinationSelected: (idx) => setState(() => _tabIndex = idx),
        destinations: const [
          NavigationDestination(
            icon: Icon(Icons.dashboard_outlined),
            selectedIcon: Icon(Icons.dashboard),
            label: 'Home',
          ),
          NavigationDestination(
            icon: Icon(Icons.bluetooth_outlined),
            selectedIcon: Icon(Icons.bluetooth),
            label: 'Cane',
          ),
          NavigationDestination(
            icon: Icon(Icons.sos_outlined),
            selectedIcon: Icon(Icons.sos),
            label: 'SOS',
          ),
          NavigationDestination(
            icon: Icon(Icons.history),
            label: 'History',
          ),
          NavigationDestination(
            icon: Icon(Icons.settings_outlined),
            selectedIcon: Icon(Icons.settings),
            label: 'Settings',
          ),
        ],
      ),
    );
  }
}
