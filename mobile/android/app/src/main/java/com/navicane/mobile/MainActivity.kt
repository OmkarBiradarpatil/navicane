package com.navicane.mobile

import android.Manifest
import android.os.Build
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.navicane.mobile.bluetooth.*
import com.navicane.mobile.emergency.*
import com.navicane.mobile.network.*

private val BgDark = Color(0xFF0A0D12)
private val SurfaceDark = Color(0xFF131822)
private val BorderDark = Color(0xFF232B3A)
private val LimeAccent = Color(0xFFC6FF00)
private val RedEmergency = Color(0xFFEF4444)
private val AmberWarn = Color(0xFFFBBF24)
private val MutedText = Color(0xFF94A3B8)

enum class MobileTab { HOME, DEVICE, ENVIRONMENT, ALERTS, SETTINGS }

class MainActivity : ComponentActivity() {
    private lateinit var bleManager: NavicaneBleManager
    private lateinit var locationService: PhoneLocationService
    private val sosHandler = SosEventHandler()

    private val permissionLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { /* Permissions state checked dynamically on scan/location actions */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        locationService = PhoneLocationService(this)
        sosHandler.loadFromStorage(filesDir)

        setContent {
            val apiClient = remember { NavicaneApiClient() }
            var activeTab by remember { mutableStateOf(MobileTab.HOME) }
            var simMode by remember { mutableStateOf(false) }
            var latestTelemetry by remember { mutableStateOf<SensorTelemetryFrame?>(null) }
            var latestEnv by remember { mutableStateOf<EnvironmentStateFrame?>(null) }
            var latestAlert by remember { mutableStateOf<AlertStateFrame?>(null) }
            var activeSos by remember { mutableStateOf<ActiveSosRecord?>(sosHandler.activeSos) }
            var lastError by remember { mutableStateOf<String?>(null) }

            bleManager = remember {
                NavicaneBleManager(
                    context = applicationContext,
                    onTelemetry = { latestTelemetry = it },
                    onEnvironment = { latestEnv = it },
                    onAlert = { latestAlert = it },
                    onSos = { frame ->
                        val loc = locationService.getBestAvailableLocation()
                        val rec = sosHandler.handleSosEvent(frame, loc, online = false)
                        if (rec != null) {
                            activeSos = rec
                            sosHandler.saveToStorage(filesDir)
                            Thread {
                                val res = apiClient.createSos(rec)
                                runOnUiThread {
                                    if (res.isSuccess && res.getOrNull()?.sessionId != null) {
                                        activeSos = sosHandler.markBackendConfirmed(rec.eventId, res.getOrNull()!!.sessionId!!)
                                        sosHandler.saveToStorage(filesDir)
                                    } else {
                                        activeSos = sosHandler.markDeliveryFailed(rec.eventId)
                                        sosHandler.saveToStorage(filesDir)
                                    }
                                }
                            }.start()
                        }
                    },
                    onError = { lastError = it }
                )
            }

            val connState by bleManager.connectionState.collectAsState()
            val devices by bleManager.discoveredDevices.collectAsState()

            Scaffold(
                containerColor = BgDark,
                bottomBar = {
                    NavigationBar(containerColor = SurfaceDark) {
                        MobileTab.entries.forEach { tab ->
                            NavigationBarItem(
                                selected = activeTab == tab,
                                onClick = { activeTab = tab },
                                icon = {},
                                label = {
                                    Text(
                                        tab.name.lowercase().replaceFirstChar { it.uppercase() },
                                        fontSize = 11.sp,
                                        color = if (activeTab == tab) LimeAccent else MutedText
                                    )
                                }
                            )
                        }
                    }
                }
            ) { padding ->
                Column(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(padding)
                        .padding(16.dp)
                        .verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(12.dp)
                ) {
                    Text("NAVICANE Companion", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.Bold)

                    if (simMode) {
                        DarkCard(border = LimeAccent) {
                            Text("SIMULATED MODE — Mock data only, not physical ESP32.", color = LimeAccent, fontSize = 12.sp, fontWeight = FontWeight.Bold)
                        }
                    }

                    activeSos?.let { sos ->
                        DarkCard(border = RedEmergency) {
                            Text("EMERGENCY SOS ACTIVE", color = RedEmergency, fontWeight = FontWeight.Bold, fontSize = 15.sp)
                            Text("Event: ${sos.eventId} • Loc: ${sos.locationStatus}", color = Color.White, fontSize = 12.sp)
                            Text("Delivery: ${sos.deliveryState} (Queued offline: ${sosHandler.pendingQueueSize()})", color = MutedText, fontSize = 11.sp)
                            Spacer(Modifier.height(6.dp))
                            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                Button(onClick = { PlatformHandoffs.openDialer(this@MainActivity, "112") }) { Text("Dial Emergency") }
                                OutlinedButton(onClick = { sosHandler.clearActiveEmergency(); activeSos = null }) { Text("Clear Local", color = Color.White) }
                            }
                        }
                    }

                    when (activeTab) {
                        MobileTab.HOME -> {
                            DarkCard {
                                Text("Device Status", color = Color.White, fontWeight = FontWeight.Bold)
                                Text("BLE: $connState", color = if (connState == BleConnectionState.CONNECTED) LimeAccent else MutedText, fontSize = 13.sp)
                                Text("GPS Permission: ${if (locationService.hasLocationPermission()) "GRANTED" else "DENIED"}", color = MutedText, fontSize = 12.sp)
                            }
                            DarkCard {
                                Text("Environmental Awareness", color = Color.White, fontWeight = FontWeight.Bold)
                                Text("State: ${latestEnv?.state ?: "ENVIRONMENT_UNKNOWN"}", color = LimeAccent, fontSize = 13.sp)
                                Text("Walls: L=${latestEnv?.leftWallState ?: "UNKNOWN"} / R=${latestEnv?.rightWallState ?: "UNKNOWN"}", color = MutedText, fontSize = 12.sp)
                            }
                            DarkCard {
                                Text("Active Alerts", color = Color.White, fontWeight = FontWeight.Bold)
                                Text(if (latestAlert != null) "Category=${latestAlert!!.categoryCode} P${latestAlert!!.priority}" else "NO ACTIVE ALERT", color = MutedText, fontSize = 12.sp)
                            }
                        }

                        MobileTab.DEVICE -> {
                            DarkCard {
                                Text("ESP32 BLE Connection ($connState)", color = Color.White, fontWeight = FontWeight.Bold)
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = {
                                        requestBlePermissions()
                                        bleManager.startScan()
                                    }) { Text("Scan") }
                                    OutlinedButton(onClick = { bleManager.disconnect() }) { Text("Disconnect", color = Color.White) }
                                }
                                lastError?.let { Text("Error: $it", color = RedEmergency, fontSize = 12.sp) }
                            }
                            devices.forEach { dev ->
                                DarkCard {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween, verticalAlignment = Alignment.CenterVertically) {
                                        Column {
                                            Text(dev.name, color = Color.White, fontWeight = FontWeight.Bold)
                                            Text("${dev.address} • ${dev.rssi} dBm", color = MutedText, fontSize = 12.sp)
                                        }
                                        Button(onClick = { bleManager.connect(dev.address) }) { Text("Connect") }
                                    }
                                }
                            }
                            SensorGrid(latestTelemetry)
                        }

                        MobileTab.ENVIRONMENT -> {
                            DarkCard {
                                Text("Environment Decision Engine", color = Color.White, fontWeight = FontWeight.Bold)
                                Text("State: ${latestEnv?.state ?: "ENVIRONMENT_UNKNOWN"}", color = LimeAccent, fontSize = 14.sp)
                                Text("Quality: ${latestEnv?.qualityScore?.let { "$it%" } ?: "--"}", color = MutedText, fontSize = 12.sp)
                            }
                            SensorGrid(latestTelemetry)
                        }

                        MobileTab.ALERTS -> {
                            DarkCard {
                                Text("Alert Center", color = Color.White, fontWeight = FontWeight.Bold)
                                Text(if (latestAlert != null) "Active P${latestAlert!!.priority} (Cat ${latestAlert!!.categoryCode})" else "IDLE — No active alerts", color = AmberWarn, fontSize = 13.sp)
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = {
                                        simMode = true
                                        latestTelemetry = SensorTelemetryFrame(
                                            1, 99L, System.currentTimeMillis(),
                                            mapOf(
                                                SensorChannel.FRONT to SensorObservation(SensorChannel.FRONT, 48.0, "OK", "OK", System.currentTimeMillis()),
                                                SensorChannel.LEFT to SensorObservation(SensorChannel.LEFT, 85.0, "OK", "OK", System.currentTimeMillis()),
                                                SensorChannel.RIGHT to SensorObservation(SensorChannel.RIGHT, null, "TO", "OK", System.currentTimeMillis()),
                                                SensorChannel.DOWNWARD to SensorObservation(SensorChannel.DOWNWARD, 95.0, "OK", "OK", System.currentTimeMillis())
                                            ),
                                            source = "SIMULATED"
                                        )
                                        latestEnv = EnvironmentStateFrame(1, 99L, System.currentTimeMillis(), "OBSTACLE_PRESENT", 90, "TRACKING", "UNKNOWN", source = "SIMULATED")
                                    }) { Text("Simulate") }
                                    OutlinedButton(onClick = {
                                        val sos = SosEventFrame(1, 100L, System.currentTimeMillis(), "sim-sos-${System.currentTimeMillis()}")
                                        val loc = locationService.getBestAvailableLocation()
                                        val rec = sosHandler.handleSosEvent(sos, loc, online = false)
                                        if (rec != null) {
                                            activeSos = rec
                                            sosHandler.saveToStorage(filesDir)
                                            Thread {
                                                val res = apiClient.createSos(rec)
                                                runOnUiThread {
                                                    if (res.isSuccess && res.getOrNull()?.sessionId != null) {
                                                        activeSos = sosHandler.markBackendConfirmed(rec.eventId, res.getOrNull()!!.sessionId!!)
                                                        sosHandler.saveToStorage(filesDir)
                                                    } else {
                                                        activeSos = sosHandler.markDeliveryFailed(rec.eventId)
                                                        sosHandler.saveToStorage(filesDir)
                                                    }
                                                }
                                            }.start()
                                        }
                                    }) { Text("Sim SOS", color = RedEmergency) }
                                }
                            }
                        }

                        MobileTab.SETTINGS -> {
                            DarkCard {
                                Text("Permissions & Handoffs", color = Color.White, fontWeight = FontWeight.Bold)
                                Spacer(Modifier.height(6.dp))
                                Text("Location Permission: ${if (locationService.hasLocationPermission()) "Granted" else "Not Granted"}", color = MutedText, fontSize = 12.sp)
                                Spacer(Modifier.height(8.dp))
                                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Button(onClick = { requestAllPermissions() }) { Text("Grant Permissions") }
                                    OutlinedButton(onClick = { PlatformHandoffs.openSystemVoiceAssistant(this@MainActivity) }) { Text("Voice Handoff", color = Color.White) }
                                }
                            }

                            DarkCard {
                                Text("Cloud & Backend Sync (Phase 9)", color = Color.White, fontWeight = FontWeight.Bold)
                                Spacer(Modifier.height(6.dp))
                                Text("Backend: ${apiClient.baseUrl}", color = MutedText, fontSize = 12.sp)
                                Text("Auth State: ${if (apiClient.session != null) "Authenticated (${apiClient.session!!.email})" else "Local Only (Queue Enabled)"}", color = if (apiClient.session != null) LimeAccent else AmberWarn, fontSize = 12.sp)
                                Text("Durable Offline Queue: ${sosHandler.pendingQueueSize()} items persisted to storage", color = MutedText, fontSize = 11.sp)
                            }
                        }
                    }
                }
            }
        }
    }

    private fun requestBlePermissions() {
        val perms = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            arrayOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT)
        } else {
            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION)
        }
        permissionLauncher.launch(perms)
    }

    private fun requestAllPermissions() {
        val perms = mutableListOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            perms.add(Manifest.permission.BLUETOOTH_SCAN)
            perms.add(Manifest.permission.BLUETOOTH_CONNECT)
        }
        permissionLauncher.launch(perms.toTypedArray())
    }
}

@Composable
private fun DarkCard(border: Color = BorderDark, content: @Composable ColumnScope.() -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(SurfaceDark, RoundedCornerShape(12.dp))
            .border(1.dp, border, RoundedCornerShape(12.dp))
            .padding(14.dp),
        verticalArrangement = Arrangement.spacedBy(4.dp),
        content = content
    )
}

@Composable
private fun SensorGrid(frame: SensorTelemetryFrame?) {
    SensorChannel.entries.forEach { ch ->
        val obs = frame?.sensors?.get(ch)
        DarkCard {
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                Text(ch.name, color = MutedText, fontWeight = FontWeight.Bold, fontSize = 12.sp)
                Text(obs?.quality ?: "NO DATA", color = if (obs?.quality == "OK") LimeAccent else AmberWarn, fontSize = 11.sp, fontWeight = FontWeight.Bold)
            }
            Text(if (obs?.distanceCm != null) "${obs.distanceCm.toInt()} cm" else "--", color = Color.White, fontSize = 20.sp, fontWeight = FontWeight.ExtraBold)
            Text("Health: ${obs?.health ?: "UNKNOWN"}", color = MutedText, fontSize = 11.sp)
        }
    }
}
