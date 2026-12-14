import 'package:flutter/material.dart';
import 'package:provider/provider.dart';
import 'package:shared_preferences/shared_preferences.dart';
import '../core/theme/navicane_theme.dart';
import '../features/bluetooth/device_discovery_screen.dart';
import '../features/dashboard/home_dashboard_screen.dart';
import '../features/emergency/emergency_sos_screen.dart';
import '../features/history/history_screen.dart';
import '../features/onboarding/onboarding_screen.dart';
import '../features/onboarding/splash_screen.dart';
import '../features/permissions/permissions_screen.dart';
import '../features/settings/settings_screen.dart';
import '../services/api_client.dart';
import '../services/ble_service.dart';
import '../services/location_service.dart';
import '../services/permission_service.dart';
import '../services/sos_coordinator.dart';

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
  int _tabIndex = 0;
  DateTime _lastTelemetryForwardUtc = DateTime.fromMillisecondsSinceEpoch(0);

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
    final api = context.read<NavicaneApiClient>();
    final ble = context.read<BleService>();
    final sos = context.read<SosCoordinator>();

    await Future.wait([
      perm.refreshStatuses(),
      api.initialize(),
      ble.initializeAdapterListener(),
    ]);
    await sos.initialize(isAuthenticated: api.isAuthenticated);

    ble.onValidatedSosEvent = (event) {
      sos.triggerSosFromBle(
        event,
        pairedBackendDeviceId: api.pairedDeviceId,
      );
      if (mounted) {
        setState(() => _tabIndex = 2);
      }
    };

    ble.onFallConfirmationRequired = (_) {
      if (mounted) {
        setState(() => _tabIndex = 2);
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
    }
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

    final tabs = [
      HomeDashboardScreen(onOpenSosTab: () => setState(() => _tabIndex = 2)),
      const DeviceDiscoveryScreen(),
      const EmergencySosScreen(),
      const HistoryScreen(),
      const SettingsScreen(),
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
