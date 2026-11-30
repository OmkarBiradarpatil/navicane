#if canImport(SwiftUI)
import SwiftUI
import NavicaneCore

@available(iOS 16.0, *)
public struct NavicaneRootView: View {
    @StateObject private var ble = NavicaneCoreBluetoothManager()
    @StateObject private var location = NavicaneLocationManager()

    public init() {}

    public var body: some View {
        TabView {
            HomeView(ble: ble, location: location)
                .tabItem { Label("Home", systemImage: "shield.fill") }
            DeviceView(ble: ble)
                .tabItem { Label("Device", systemImage: "antenna.radiowaves.left.and.right") }
            EnvironmentView(ble: ble)
                .tabItem { Label("Environment", systemImage: "safari") }
            AlertsView(ble: ble)
                .tabItem { Label("Alerts", systemImage: "bell.fill") }
            SettingsView(location: location)
                .tabItem { Label("Settings", systemImage: "gearshape.fill") }
        }
        .preferredColorScheme(.dark)
    }
}

@available(iOS 16.0, *)
struct HomeView: View {
    @ObservedObject var ble: NavicaneCoreBluetoothManager
    @ObservedObject var location: NavicaneLocationManager

    var body: some View {
        NavigationStack {
            List {
                Section("Device Status") {
                    Text("BLE: \(ble.connectionState.rawValue)")
                    if let sos = ble.latestSosEvent {
                        Text("SOS ACTIVE: \(sos.eventId ?? "sos-\(sos.seq)")")
                            .foregroundColor(.red)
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

    var body: some View {
        NavigationStack {
            List {
                Text(ble.latestSosEvent != nil ? "EMERGENCY SOS RECEIVED" : "NO ACTIVE ALERT")
            }
            .navigationTitle("Alert Center")
        }
    }
}

@available(iOS 16.0, *)
struct SettingsView: View {
    @ObservedObject var location: NavicaneLocationManager

    var body: some View {
        NavigationStack {
            List {
                Button("Request Location Permission") {
                    location.requestPermission()
                }
                Text("CoreBluetooth background scanning is limited by iOS.")
                    .font(.caption)
                    .foregroundColor(.secondary)

                Section("Cloud & Backend Sync (Phase 9)") {
                    Text("Backend: http://localhost:8000")
                        .font(.footnote)
                    Text("API Surface: /api/v1/* (FastAPI / PostgreSQL)")
                        .font(.footnote)
                        .foregroundColor(.secondary)
                }
            }
            .navigationTitle("Settings")
        }
    }
}
#endif
