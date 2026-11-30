import Foundation
import CoreBluetooth

/**
 * Authoritative iOS CoreBluetooth Central Manager for NAVICANE.
 * Background Limitation: iOS CoreBluetooth supports `bluetooth-central` state
 * restoration and background notifications for subscribed characteristics while
 * suspended, but Apple restricts unrestricted background scanning and timers.
 */
public final class NavicaneCoreBluetoothManager: NSObject, CBCentralManagerDelegate, CBPeripheralDelegate, ObservableObject {
    @Published public private(set) var connectionState: BleConnectionState = .disconnected
    @Published public private(set) var discoveredPeripherals: [(id: UUID, name: String, rssi: Int)] = []
    @Published public private(set) var latestTelemetry: SensorTelemetryPayload?
    @Published public private(set) var latestSosEvent: SosEventPayload?
    @Published public private(set) var lastError: String?
    public var onSosEvent: ((SosEventPayload) -> Void)?

    private var centralManager: CBCentralManager!
    private var peripheralsById: [UUID: CBPeripheral] = [:]
    private var activePeripheral: CBPeripheral?
    private let telemetrySeq = SequenceTracker()
    private let sosSeq = SequenceTracker()
    private var userDisconnected = false

    public override init() {
        super.init()
        centralManager = CBCentralManager(delegate: self, queue: .main)
    }

    public func startScan() {
        guard centralManager.state == .poweredOn else {
            connectionState = centralManager.state == .unauthorized ? .permissionRequired : .bluetoothUnavailable
            return
        }
        discoveredPeripherals.removeAll()
        connectionState = .scanning
        centralManager.scanForPeripherals(withServices: [NavicaneBleUuids.service], options: nil)
    }

    public func stopScan() {
        centralManager.stopScan()
        if connectionState == .scanning {
            connectionState = .disconnected
        }
    }

    public func connect(peripheralId: UUID) {
        guard let peripheral = peripheralsById[peripheralId] else { return }
        stopScan()
        userDisconnected = false
        activePeripheral = peripheral
        peripheral.delegate = self
        connectionState = .connecting
        centralManager.connect(peripheral, options: nil)
    }

    public func disconnect() {
        userDisconnected = true
        if let p = activePeripheral {
            centralManager.cancelPeripheralConnection(p)
        }
        activePeripheral = nil
        connectionState = .disconnected
    }

    // MARK: - CBCentralManagerDelegate
    public func centralManagerDidUpdateState(_ central: CBCentralManager) {
        switch central.state {
        case .poweredOn:
            if connectionState == .bluetoothUnavailable || connectionState == .permissionRequired {
                connectionState = .disconnected
            }
        case .unauthorized:
            connectionState = .permissionRequired
        default:
            connectionState = .bluetoothUnavailable
        }
    }

    public func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral, advertisementData: [String: Any], rssi RSSI: NSNumber) {
        peripheralsById[peripheral.identifier] = peripheral
        let name = peripheral.name ?? (advertisementData[CBAdvertisementDataLocalNameKey] as? String) ?? "Navicane"
        if !discoveredPeripherals.contains(where: { $0.id == peripheral.identifier }) {
            discoveredPeripherals.append((id: peripheral.identifier, name: name, rssi: RSSI.intValue))
        }
        if connectionState == .scanning {
            connectionState = .deviceFound
        }
    }

    public func centralManager(_ central: CBCentralManager, didConnect peripheral: CBPeripheral) {
        connectionState = .discoveringServices
        telemetrySeq.reset()
        sosSeq.reset()
        peripheral.discoverServices([NavicaneBleUuids.service])
    }

    public func centralManager(_ central: CBCentralManager, didFailToConnect peripheral: CBPeripheral, error: Error?) {
        connectionState = .connectionFailed
        lastError = error?.localizedDescription ?? "Failed to connect to peripheral"
    }

    public func centralManager(_ central: CBCentralManager, didDisconnectPeripheral peripheral: CBPeripheral, error: Error?) {
        if !userDisconnected {
            connectionState = .reconnecting
            central.connect(peripheral, options: nil)
        } else {
            connectionState = .disconnected
        }
    }

    // MARK: - CBPeripheralDelegate
    public func peripheral(_ peripheral: CBPeripheral, didDiscoverServices error: Error?) {
        guard error == nil, let service = peripheral.services?.first(where: { $0.uuid == NavicaneBleUuids.service }) else {
            connectionState = .connectionFailed
            lastError = "NAVICANE service FE60 not found"
            return
        }
        peripheral.discoverCharacteristics([
            NavicaneBleUuids.telemetryChar,
            NavicaneBleUuids.statusChar,
            NavicaneBleUuids.sosEventChar,
            NavicaneBleUuids.buttonChar
        ], for: service)
    }

    public func peripheral(_ peripheral: CBPeripheral, didDiscoverCharacteristicsFor service: CBService, error: Error?) {
        guard error == nil, let chars = service.characteristics else {
            connectionState = .connectionFailed
            return
        }
        for c in chars where c.properties.contains(.notify) {
            peripheral.setNotifyValue(true, for: c)
        }
        connectionState = .connected
    }

    public func peripheral(_ peripheral: CBPeripheral, didUpdateValueFor characteristic: CBCharacteristic, error: Error?) {
        guard error == nil, let data = characteristic.value else { return }
        switch TelemetryParser.parse(data: data) {
        case .telemetry(let frame):
            if characteristic.uuid == NavicaneBleUuids.telemetryChar && telemetrySeq.accept(frame.seq) {
                latestTelemetry = frame
            }
        case .sos(let sos):
            // Strictly only valid SOS_EVENT on FE64 triggers SOS
            if characteristic.uuid == NavicaneBleUuids.sosEventChar && sosSeq.accept(sos.seq) {
                latestSosEvent = sos
                onSosEvent?(sos)
            }
        case .invalid(let reason):
            lastError = "Rejected payload: \(reason)"
        }
    }
}
