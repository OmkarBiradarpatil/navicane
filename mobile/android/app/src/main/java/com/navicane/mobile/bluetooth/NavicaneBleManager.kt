package com.navicane.mobile.bluetooth

import android.Manifest
import android.annotation.SuppressLint
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothGatt
import android.bluetooth.BluetoothGattCallback
import android.bluetooth.BluetoothGattCharacteristic
import android.bluetooth.BluetoothGattDescriptor
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothProfile
import android.bluetooth.le.ScanCallback
import android.bluetooth.le.ScanFilter
import android.bluetooth.le.ScanResult
import android.bluetooth.le.ScanSettings
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.ParcelUuid
import androidx.core.content.ContextCompat
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import java.util.ArrayDeque

/**
 * Authoritative Android BLE Central Manager for NAVICANE.
 * Enforces runtime permissions, service-filtered scanning, GATT service discovery,
 * sequential CCCD subscription, sequence deduplication, and bounded reconnection.
 */
class NavicaneBleManager(
    private val context: Context,
    private val onTelemetry: (SensorTelemetryFrame) -> Unit = {},
    private val onEnvironment: (EnvironmentStateFrame) -> Unit = {},
    private val onAlert: (AlertStateFrame) -> Unit = {},
    private val onSos: (SosEventFrame) -> Unit = {},
    private val onError: (String) -> Unit = {}
) {
    private val bluetoothManager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
    private val adapter: BluetoothAdapter? = bluetoothManager?.adapter
    private val mainHandler = Handler(Looper.getMainLooper())

    private val _connectionState = MutableStateFlow(BleConnectionState.DISCONNECTED)
    val connectionState: StateFlow<BleConnectionState> = _connectionState.asStateFlow()

    private val _discoveredDevices = MutableStateFlow<List<DiscoveredDevice>>(emptyList())
    val discoveredDevices: StateFlow<List<DiscoveredDevice>> = _discoveredDevices.asStateFlow()

    private val telemetrySeq = SequenceTracker()
    private val sosSeq = SequenceTracker()
    private val subscribeQueue = ArrayDeque<BluetoothGattCharacteristic>()

    private var gatt: BluetoothGatt? = null
    private var lastDeviceAddress: String? = null
    private var userInitiatedDisconnect = false
    private var reconnectAttempt = 0
    private val maxReconnectAttempts = 3

    private val scanTimeoutRunnable = Runnable { stopScan() }

    private val scanCallback = object : ScanCallback() {
        @SuppressLint("MissingPermission")
        override fun onScanResult(callbackType: Int, result: ScanResult) {
            val device = result.device ?: return
            val name = device.name ?: "Navicane"
            val entry = DiscoveredDevice(name = name, address = device.address, rssi = result.rssi)
            val current = _discoveredDevices.value.toMutableList()
            val idx = current.indexOfFirst { it.address == entry.address }
            if (idx >= 0) current[idx] = entry else current.add(entry)
            _discoveredDevices.value = current
            if (_connectionState.value == BleConnectionState.SCANNING) {
                _connectionState.value = BleConnectionState.DEVICE_FOUND
            }
        }

        override fun onScanFailed(errorCode: Int) {
            _connectionState.value = BleConnectionState.CONNECTION_FAILED
            onError("BLE scan failed (code=$errorCode)")
        }
    }

    private val gattCallback = object : BluetoothGattCallback() {
        @SuppressLint("MissingPermission")
        override fun onConnectionStateChange(gatt: BluetoothGatt, status: Int, newState: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS && newState != BluetoothProfile.STATE_CONNECTED) {
                cleanupGatt()
                if (!userInitiatedDisconnect && lastDeviceAddress != null && reconnectAttempt < maxReconnectAttempts) {
                    scheduleReconnect()
                } else {
                    _connectionState.value = BleConnectionState.CONNECTION_FAILED
                    onError("GATT connection error (status=$status)")
                }
                return
            }

            if (newState == BluetoothProfile.STATE_CONNECTED) {
                reconnectAttempt = 0
                _connectionState.value = BleConnectionState.DISCOVERING_SERVICES
                gatt.requestMtu(247)
                gatt.discoverServices()
            } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                cleanupGatt()
                if (!userInitiatedDisconnect && lastDeviceAddress != null && reconnectAttempt < maxReconnectAttempts) {
                    scheduleReconnect()
                } else {
                    _connectionState.value = BleConnectionState.DISCONNECTED
                }
            }
        }

        @SuppressLint("MissingPermission")
        override fun onServicesDiscovered(gatt: BluetoothGatt, status: Int) {
            if (status != BluetoothGatt.GATT_SUCCESS) {
                _connectionState.value = BleConnectionState.CONNECTION_FAILED
                onError("Service discovery failed (status=$status)")
                return
            }
            val service = gatt.getService(BleUuids.SERVICE_NAVICANE)
            if (service == null) {
                _connectionState.value = BleConnectionState.CONNECTION_FAILED
                onError("NAVICANE GATT service FE60 not found on peripheral")
                disconnect()
                return
            }

            subscribeQueue.clear()
            listOf(
                BleUuids.CHAR_SENSOR_TELEMETRY,
                BleUuids.CHAR_DEVICE_STATUS,
                BleUuids.CHAR_SOS_EVENT,
                BleUuids.CHAR_BUTTON_EVENT
            ).forEach { uuid ->
                service.getCharacteristic(uuid)?.let { subscribeQueue.add(it) }
            }

            telemetrySeq.reset()
            sosSeq.reset()
            _connectionState.value = BleConnectionState.CONNECTED
            subscribeNextCharacteristic(gatt)
        }

        @SuppressLint("MissingPermission")
        override fun onDescriptorWrite(gatt: BluetoothGatt, descriptor: BluetoothGattDescriptor, status: Int) {
            subscribeNextCharacteristic(gatt)
        }

        override fun onCharacteristicChanged(
            gatt: BluetoothGatt,
            characteristic: BluetoothGattCharacteristic,
            value: ByteArray
        ) {
            handleCharacteristicPayload(characteristic.uuid, value)
        }

        @Deprecated("Deprecated in API 33")
        override fun onCharacteristicChanged(gatt: BluetoothGatt, characteristic: BluetoothGattCharacteristic) {
            val bytes = characteristic.value ?: return
            handleCharacteristicPayload(characteristic.uuid, bytes)
        }
    }

    fun hasRequiredPermissions(): Boolean {
        val required = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            listOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        return required.all {
            ContextCompat.checkSelfPermission(context, it) == PackageManager.PERMISSION_GRANTED
        }
    }

    @SuppressLint("MissingPermission")
    fun startScan() {
        val bt = adapter
        if (bt == null || !bt.isEnabled) {
            _connectionState.value = BleConnectionState.BLUETOOTH_UNAVAILABLE
            return
        }
        if (!hasRequiredPermissions()) {
            _connectionState.value = BleConnectionState.PERMISSION_REQUIRED
            return
        }
        _discoveredDevices.value = emptyList()
        _connectionState.value = BleConnectionState.SCANNING

        val filter = ScanFilter.Builder()
            .setServiceUuid(ParcelUuid(BleUuids.SERVICE_NAVICANE))
            .build()
        val settings = ScanSettings.Builder()
            .setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY)
            .build()

        bt.bluetoothLeScanner?.startScan(listOf(filter), settings, scanCallback)
        mainHandler.removeCallbacks(scanTimeoutRunnable)
        mainHandler.postDelayed(scanTimeoutRunnable, 10_000L)
    }

    @SuppressLint("MissingPermission")
    fun stopScan() {
        mainHandler.removeCallbacks(scanTimeoutRunnable)
        if (hasRequiredPermissions()) {
            adapter?.bluetoothLeScanner?.stopScan(scanCallback)
        }
        if (_connectionState.value == BleConnectionState.SCANNING) {
            _connectionState.value = BleConnectionState.DISCONNECTED
        }
    }

    @SuppressLint("MissingPermission")
    fun connect(address: String) {
        val bt = adapter
        if (bt == null || !bt.isEnabled) {
            _connectionState.value = BleConnectionState.BLUETOOTH_UNAVAILABLE
            return
        }
        if (!hasRequiredPermissions()) {
            _connectionState.value = BleConnectionState.PERMISSION_REQUIRED
            return
        }
        stopScan()
        userInitiatedDisconnect = false
        lastDeviceAddress = address
        _connectionState.value = BleConnectionState.CONNECTING

        val device: BluetoothDevice = bt.getRemoteDevice(address)
        gatt = device.connectGatt(context, false, gattCallback, BluetoothDevice.TRANSPORT_LE)
    }

    @SuppressLint("MissingPermission")
    fun disconnect() {
        userInitiatedDisconnect = true
        mainHandler.removeCallbacksAndMessages(null)
        cleanupGatt()
        _connectionState.value = BleConnectionState.DISCONNECTED
    }

    @SuppressLint("MissingPermission")
    private fun cleanupGatt() {
        gatt?.let {
            try { it.disconnect() } catch (_: Exception) {}
            try { it.close() } catch (_: Exception) {}
        }
        gatt = null
    }

    private fun scheduleReconnect() {
        reconnectAttempt += 1
        _connectionState.value = BleConnectionState.RECONNECTING
        val delayMs = 1000L * reconnectAttempt
        mainHandler.postDelayed({
            lastDeviceAddress?.let { connect(it) }
        }, delayMs)
    }

    @SuppressLint("MissingPermission")
    private fun subscribeNextCharacteristic(gatt: BluetoothGatt) {
        val next = subscribeQueue.poll() ?: return
        gatt.setCharacteristicNotification(next, true)
        val cccd = next.getDescriptor(BleUuids.CCCD_DESCRIPTOR) ?: run {
            subscribeNextCharacteristic(gatt)
            return
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            gatt.writeDescriptor(cccd, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE)
        } else {
            @Suppress("DEPRECATION")
            cccd.value = BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE
            @Suppress("DEPRECATION")
            gatt.writeDescriptor(cccd)
        }
    }

    private fun handleCharacteristicPayload(uuid: java.util.UUID, bytes: ByteArray) {
        val parsed = TelemetryParser.parse(bytes)
        when (parsed) {
            is ParseResult.Telemetry -> {
                if (uuid == BleUuids.CHAR_SENSOR_TELEMETRY && telemetrySeq.accept(parsed.frame.seq)) {
                    onTelemetry(parsed.frame)
                }
            }
            is ParseResult.Environment -> {
                if (telemetrySeq.accept(parsed.frame.seq)) {
                    onEnvironment(parsed.frame)
                }
            }
            is ParseResult.Alert -> {
                onAlert(parsed.frame)
            }
            is ParseResult.Sos -> {
                // Strictly only valid SOS_EVENT on SOS characteristic triggers emergency
                if (uuid == BleUuids.CHAR_SOS_EVENT && sosSeq.accept(parsed.frame.seq)) {
                    onSos(parsed.frame)
                }
            }
            is ParseResult.Invalid -> {
                onError("Rejected BLE payload: ${parsed.reason}")
            }
        }
    }
}
