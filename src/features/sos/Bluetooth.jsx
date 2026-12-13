import { useEffect, useState } from 'react'
import {
  Bluetooth as BtIcon,
  Check,
  AlertTriangle,
  RefreshCw,
  PlugZap,
  ShieldAlert,
  ChevronRight,
  Radio,
  FlaskConical,
} from 'lucide-react'
import { useStore } from '../../store/store.jsx'
import { useRouter } from '../../app/router.jsx'
import { AppHeader, Banner, Pill, TabBar } from '../../components/ui/ui.jsx'
import { bleConnectionManager, BLE_STATES } from '../../devices/ble/bleConnectionManager.js'
import { NAVICANE_SERVICE_UUID } from '../../devices/ble/telemetryProtocol.js'
import { navicaneApi } from '../../services/apiClient.js'
import { voiceFallController } from '../../services/voiceFallConfirmation.js'
import { voiceAlertGuidance } from '../../services/voiceAlertGuidance.js'

const BUSY_STATES = new Set([
  BLE_STATES.WAITING_FOR_PERMISSION,
  BLE_STATES.SELECTING_DEVICE,
  BLE_STATES.CONNECTING,
  BLE_STATES.DISCOVERING_SERVICE,
  BLE_STATES.DISCOVERING_CHARACTERISTICS,
  BLE_STATES.SUBSCRIBING_NOTIFICATIONS,
])

export default function Bluetooth() {
  const { state, auth, update } = useStore()
  const { navigate } = useRouter()
  const btPref = state.bluetooth

  const [ble, setBle] = useState(() => bleConnectionManager.getSnapshot())
  const [diag, setDiag] = useState(null)
  const [backendDevices, setBackendDevices] = useState([])
  const [selectedBackendDeviceId, setSelectedBackendDeviceId] = useState('')
  const [showChars, setShowChars] = useState(false)
  const [showAdvanced, setShowAdvanced] = useState(false)

  useEffect(() => {
    const unsub = bleConnectionManager.subscribe((snap) => {
      setBle(snap)
      update((s) => ({
        ...s,
        bluetooth: {
          ...s.bluetooth,
          deviceName: snap.deviceName || s.bluetooth.deviceName,
          paired: snap.isConnected,
        },
      }))
    })
    bleConnectionManager.diagnoseEnvironment().then(setDiag).catch(() => {})
    return unsub
  }, [update])

  useEffect(() => {
    if (!auth?.token) return
    navicaneApi
      .listDevices()
      .then((list) => {
        const items = Array.isArray(list) ? list : []
        setBackendDevices(items)
        if (items.length && !selectedBackendDeviceId) {
          setSelectedBackendDeviceId(items[0].id)
        }
      })
      .catch(() => {})
  }, [auth?.token, selectedBackendDeviceId])

  const isBusy = BUSY_STATES.has(ble.connectionState)
  const isConnected = ble.isConnected
  const charList = Object.values(ble.characteristics || {})

  async function handleConnect() {
    try {
      voiceFallController.primeAudioAndSpeech()
      voiceAlertGuidance.prime()
      await bleConnectionManager.connect({
        namePrefix: btPref.namePrefix || '',
        backendDeviceId: selectedBackendDeviceId || null,
      })
    } catch {
      // State & firstFailingStage are updated inside bleConnectionManager
    }
  }

  async function handleReconnect() {
    try {
      voiceFallController.primeAudioAndSpeech()
      await bleConnectionManager.reconnect({
        backendDeviceId: selectedBackendDeviceId || null,
      })
    } catch {
      // State & firstFailingStage are updated inside bleConnectionManager
    }
  }

  function handleDisconnect() {
    bleConnectionManager.disconnect()
  }

  async function handleRetryQueuedSos() {
    await bleConnectionManager.flushOfflineSosQueue()
  }

  const stateTone = isConnected
    ? 'ok'
    : ble.connectionState === BLE_STATES.ERROR || ble.connectionState === BLE_STATES.CONNECTION_LOST
      ? 'danger'
      : isBusy
        ? 'warn'
        : 'neutral'

  return (
    <>
      <AppHeader title="Connect Physical ESP32" />
      <div className="screen" style={{ paddingTop: 4 }}>
        <p className="lead">
          Connect directly to your physical NAVICANE ESP32 over Chrome Web Bluetooth (BLE GATT v1).
        </p>

        {diag && !diag.ok && (
          <Banner tone="warn" icon={<AlertTriangle size={18} />}>
            <strong>{diag.firstFailingStage}:</strong> {diag.message}
          </Banner>
        )}

        {ble.errorMessage && (
          <Banner tone="danger" icon={<AlertTriangle size={18} />}>
            <div>
              <strong>{ble.firstFailingStage || 'BLE Error'}:</strong> {ble.errorMessage}
            </div>
          </Banner>
        )}

        {isConnected && (
          <Banner tone="ok" icon={<Check size={18} />}>
            Physical ESP32 connected and subscribed to all NAVICANE BLE notifications (`FE61`–`FE65`).
          </Banner>
        )}

        <div className="card" style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, marginBottom: 10 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <BtIcon size={18} color="var(--primary)" />
              <strong>PHYSICAL ESP32 BLE</strong>
            </div>
            <Pill tone={stateTone}>{ble.connectionState}</Pill>
          </div>

          <div className="kv">
            <span className="k">Device name</span>
            <span className="v">{ble.deviceName || 'Not selected'}</span>
          </div>
          <div className="kv">
            <span className="k">Device ID</span>
            <span className="v" style={{ fontFamily: 'monospace', fontSize: 12 }}>
              {ble.deviceId || 'Unavailable'}
            </span>
          </div>
          <div className="kv">
            <span className="k">Service (`FE60`)</span>
            <span className="v">{ble.serviceDiscovered ? 'Discovered' : 'Not discovered'}</span>
          </div>
          <div className="kv">
            <span className="k">Notifications</span>
            <span className="v">{ble.notificationsSubscribed ? 'Subscribed (FE61, FE63, FE64, FE65)' : 'Inactive'}</span>
          </div>
          <div className="kv">
            <span className="k">Last event</span>
            <span className="v">
              {ble.lastEvent ? `${ble.lastEvent.type} (seq ${ble.lastEvent.seq ?? '—'})` : 'None yet'}
            </span>
          </div>
          <div className="kv">
            <span className="k">Last event time</span>
            <span className="v">
              {ble.lastEventAt ? new Date(ble.lastEventAt).toLocaleTimeString() : '—'}
            </span>
          </div>
          <div className="kv">
            <span className="k">Last SOS (`FE64`)</span>
            <span className="v">
              {ble.lastSosEvent
                ? `seq ${ble.lastSosEvent.seq} @ ${new Date(ble.lastSosEvent.receivedAt).toLocaleTimeString()}`
                : 'None received'}
            </span>
          </div>
          <div className="kv">
            <span className="k">Backend SOS</span>
            <span className="v">
              {ble.backendSosStatus}
              {ble.backendSosSessionId ? ` (${ble.backendSosSessionId.slice(0, 8)}…)` : ''}
            </span>
          </div>

          {ble.queuedSosCount > 0 && (
            <button
              type="button"
              className="btn btn-secondary"
              style={{ marginTop: 10 }}
              onClick={handleRetryQueuedSos}
            >
              <RefreshCw size={16} /> Retry {ble.queuedSosCount} Queued SOS
            </button>
          )}

          {ble.backendSosStatus === 'PERSISTED' && (
            <button
              type="button"
              className="btn btn-primary"
              style={{ marginTop: 10 }}
              onClick={() => navigate('/sos/live')}
            >
              <ShieldAlert size={16} /> Open Active SOS Console
            </button>
          )}
        </div>

        <div style={{ display: 'grid', gap: 10, marginBottom: 14 }}>
          {!isConnected ? (
            <button
              type="button"
              className="btn btn-primary"
              onClick={handleConnect}
              disabled={isBusy}
            >
              <PlugZap size={18} /> {isBusy ? `${ble.connectionState}…` : 'Connect ESP32'}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleDisconnect}
            >
              Disconnect ESP32
            </button>
          )}

          {ble.canReconnect && !isConnected && (
            <button
              type="button"
              className="btn btn-secondary"
              onClick={handleReconnect}
              disabled={isBusy}
            >
              <RefreshCw size={16} /> Reconnect ESP32
            </button>
          )}
        </div>

        <div className="card" style={{ marginBottom: 14 }}>
          <div className="section-label" style={{ marginTop: 0 }}>Browser & BLE Diagnostics</div>
          <div className="kv">
            <span className="k">Secure context</span>
            <span className="v">{diag ? (diag.checks.secureContext ? 'Yes (localhost / HTTPS)' : 'No') : 'Checking…'}</span>
          </div>
          <div className="kv">
            <span className="k">Web Bluetooth API</span>
            <span className="v">{diag ? (diag.checks.webBluetoothApi ? 'Available' : 'Unsupported') : 'Checking…'}</span>
          </div>
          <div className="kv">
            <span className="k">OS Bluetooth adapter</span>
            <span className="v">
              {diag
                ? diag.checks.adapterAvailable === true
                  ? 'Available'
                  : diag.checks.adapterAvailable === false
                    ? 'Unavailable / Off'
                    : 'Unknown'
                : 'Checking…'}
            </span>
          </div>
          <div className="kv">
            <span className="k">First failing stage</span>
            <span className="v">{ble.firstFailingStage || diag?.firstFailingStage || 'None'}</span>
          </div>
          <p className="hint" style={{ marginBottom: 0 }}>
            Web Bluetooth works only while this Chrome tab remains open on <code>http://127.0.0.1</code>, <code>http://localhost</code>, or <code>HTTPS</code>.
          </p>
        </div>

        <div style={{ marginBottom: 12 }}>
          <button type="button" className="disclosure" aria-expanded={showChars} onClick={() => setShowChars(!showChars)}>
            GATT Characteristics (`FE61`–`FE65`)
            <ChevronRight size={18} className="chev" />
          </button>
          {showChars && (
            <div className="advanced-body">
              <div className="hint" style={{ marginTop: 0, fontFamily: 'monospace', fontSize: 11 }}>
                Service: {NAVICANE_SERVICE_UUID}
              </div>
              {charList.map((c) => (
                <div key={c.key} className="kv">
                  <span className="k">{c.label}</span>
                  <span className="v">
                    {!c.discovered
                      ? 'Not discovered'
                      : c.subscribed
                        ? 'Subscribed'
                        : c.writable
                          ? 'Writable'
                          : 'Discovered'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>

        <div style={{ marginBottom: 14 }}>
          <button type="button" className="disclosure" aria-expanded={showAdvanced} onClick={() => setShowAdvanced(!showAdvanced)}>
            Device Mapping & Filter
            <ChevronRight size={18} className="chev" />
          </button>
          {showAdvanced && (
            <div className="advanced-body">
              {backendDevices.length > 0 && (
                <div className="field">
                  <label htmlFor="ble-backend-dev">Associate SOS with registered device</label>
                  <select
                    id="ble-backend-dev"
                    className="input"
                    value={selectedBackendDeviceId}
                    onChange={(e) => setSelectedBackendDeviceId(e.target.value)}
                  >
                    <option value="">Account-level SOS (no specific device)</option>
                    {backendDevices.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.label} ({d.device_identifier})
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="field" style={{ marginBottom: 0 }}>
                <label htmlFor="bt-name">Optional BLE name prefix</label>
                <input
                  id="bt-name"
                  className="input"
                  placeholder="e.g. Navicane"
                  value={btPref.namePrefix}
                  onChange={(e) => update((s) => ({ ...s, bluetooth: { ...s.bluetooth, namePrefix: e.target.value } }))}
                />
              </div>
            </div>
          )}
        </div>

        <div className="card" style={{ marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 6 }}>
            <FlaskConical size={16} />
            <strong>SIMULATED DEVICE (Software Testing)</strong>
          </div>
          <p className="hint" style={{ marginTop: 0 }}>
            Need to test SOS and MapLibre without physical ESP32 hardware? Use the Virtual Device Lab (clearly separated from physical BLE).
          </p>
          <button type="button" className="btn btn-ghost" onClick={() => navigate('/virtual-device-lab')}>
            <Radio size={16} /> Open Virtual Device Lab (Simulated)
          </button>
        </div>
      </div>
      <TabBar active="trigger" />
    </>
  )
}
