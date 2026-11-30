#if canImport(SwiftUI)
import SwiftUI
import NavicaneCore

@available(iOS 16.0, *)
public struct NavicaneRootView: View {
    @StateObject private var ble = NavicaneCoreBluetoothManager()
    @StateObject private var location = NavicaneLocationManager()
    @StateObject private var apiClient = NavicaneApiClient()
    @StateObject private var queueManager = SosOfflineQueueManager()

    public init() {}

    public var body: some View {
        TabView {
            HomeView(ble: ble, location: location, apiClient: apiClient, queueManager: queueManager)
                .tabItem { Label("Home", systemImage: "shield.fill") }
            DeviceView(ble: ble)
                .tabItem { Label("Device", systemImage: "antenna.radiowaves.left.and.right") }
            EnvironmentView(ble: ble)
                .tabItem { Label("Environment", systemImage: "safari") }
            AlertsView(ble: ble, queueManager: queueManager)
                .tabItem { Label("Alerts", systemImage: "bell.fill") }
            SettingsView(location: location, apiClient: apiClient, queueManager: queueManager)
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
        }
        .preferredColorScheme(.dark)
        .onAppear {
            ble.onSosEvent = { sos in
                let evtId = sos.eventId ?? "sos-\(sos.seq)"
                let lat = location.lastLocation?.coordinate.latitude
                let lng = location.lastLocation?.coordinate.longitude
                _ = queueManager.enqueue(
                    eventId: evtId,
                    seq: sos.seq,
                    timestampMs: sos.ts,
                    latitude: lat,
                    longitude: lng
                )
                Task {
                    await queueManager.dispatchPending(apiClient: apiClient)
                }
            }
        }
    }
}

@available(iOS 16.0, *)
struct HomeView: View {
    @ObservedObject var ble: NavicaneCoreBluetoothManager
    @ObservedObject var location: NavicaneLocationManager
    @ObservedObject var apiClient: NavicaneApiClient
    @ObservedObject var queueManager: SosOfflineQueueManager

    var body: some View {
        NavigationStack {
            List {
                Section("Device Status") {
                    Text("BLE: \(ble.connectionState.rawValue)")
                    if let active = queueManager.activeSos {
                        VStack(alignment: .leading, spacing: 4) {
                            Text("EMERGENCY SOS ACTIVE: \(active.eventId)")
                                .foregroundColor(.red)
                                .fontWeight(.bold)
                            Text("Delivery State: \(deliveryLabel(active.deliveryState))")
                                .font(.subheadline)
                                .foregroundColor(.secondary)
                            if let sId = active.sessionId {
                                Text("Backend Session: \(sId)")
                                    .font(.caption)
                                    .foregroundColor(.green)
                            }
                        }
                    }
                }
                Section("Sensors") {
                    if let t = ble.latestTelemetry {
                        ForEach(t.s, id: \.id) { item in
                            HStack {
                                Text(item.id)
                                Spacer()
                                Text(item.cm != nil ? "\(Int(item.cm!)) cm" : "--")
                                Text(item.q).foregroundColor(.secondary)
                            }
                        }
                    } else {
                        Text("No telemetry received")
                    }
                }
            }
            .navigationTitle("NAVICANE")
        }
    }

    private func deliveryLabel(_ state: IosSosDeliveryState) -> String {
        switch state {
        case .queuedOffline:
            return "Queued Offline (Pending Delivery)"
        case .deliveryPending:
            return "Transmitting to Backend..."
        case .deliveredToBackend:
            return "Delivered to Backend"
        case .deliveryFailed:
            return "Delivery Failed (Retrying in background)"
        case .sharingStopped:
            return "Sharing Stopped"
        }
    }
}

@available(iOS 16.0, *)
struct DeviceView: View {
    @ObservedObject var ble: NavicaneCoreBluetoothManager

    var body: some View {
        NavigationStack {
            List {
                Button("Scan for Navicane") { ble.startScan() }
                Button("Disconnect") { ble.disconnect() }
                ForEach(ble.discoveredPeripherals, id: \.id) { item in
                    Button("\(item.name) (\(item.rssi) dBm)") {
                        ble.connect(peripheralId: item.id)
                    }
                }
            }
            .navigationTitle("Device Connection")
        }
    }
}

@available(iOS 16.0, *)
struct EnvironmentView: View {
    @ObservedObject var ble: NavicaneCoreBluetoothManager

    var body: some View {
        NavigationStack {
            List {
                Text("CoreBluetooth Telemetry Sequence: \(ble.latestTelemetry?.seq ?? 0)")
                Text("Unknown regions are never treated as clear paths.")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }
            .navigationTitle("Environment")
        }
    }
}

@available(iOS 16.0, *)
struct AlertsView: View {
    @ObservedObject var ble: NavicaneCoreBluetoothManager
    @ObservedObject var queueManager: SosOfflineQueueManager

    var body: some View {
        NavigationStack {
            List {
                if let active = queueManager.activeSos {
                    Section("Active Emergency") {
                        Text("SOS EVENT: \(active.eventId)")
                            .foregroundColor(.red)
                        Text("Status: \(active.deliveryState.rawValue)")
                            .font(.caption)
                    }
                } else {
                    Text("NO ACTIVE ALERT")
                }
            }
            .navigationTitle("Alert Center")
        }
    }
}

@available(iOS 16.0, *)
struct SettingsView: View {
    @ObservedObject var location: NavicaneLocationManager
    @ObservedObject var apiClient: NavicaneApiClient
    @ObservedObject var queueManager: SosOfflineQueueManager

    var body: some View {
        NavigationStack {
            List {
                Button("Request Location Permission") {
                    location.requestPermission()
                }
                Text("CoreBluetooth background scanning is limited by iOS.")
                    .font(.caption)
                    .foregroundColor(.secondary)

                Section("Cloud & Backend Sync (Phase 9 & 10)") {
                    Text("Backend: \(apiClient.baseUrl)")
                        .font(.footnote)
                    Text("Auth State: \(apiClient.currentSession != nil ? "Authenticated (\(apiClient.currentSession!.email))" : "Unauthenticated (Offline Queue Active)")")
                        .font(.footnote)
                        .foregroundColor(apiClient.currentSession != nil ? .green : .orange)
                    Text("Offline Storage: \(queueManager.queue.count) events in durable sandbox queue")
                        .font(.caption)
                        .foregroundColor(.secondary)
                }
            }
            .navigationTitle("Settings")
        }
    }
}
#endif
