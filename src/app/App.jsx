import { useEffect } from 'react'
import { useRouter } from './router.jsx'
import { useStore } from '../store/store.jsx'
import { onDeviceTrigger } from '../devices/deviceManager.js'
import { parseOAuthCallback, demoSignIn } from '../services/authService.js'

import Welcome from '../features/sos/Welcome.jsx'
import Register from '../features/auth/Register.jsx'
import ForgotPassword from '../features/auth/ForgotPassword.jsx'
import CaregiverDashboard from '../features/caregiver/CaregiverDashboard.jsx'
import Overview from '../features/dashboard/Overview.jsx'
import Devices from '../features/dashboard/Devices.jsx'
import Caregivers from '../features/dashboard/Caregivers.jsx'
import ActiveSos from '../features/dashboard/ActiveSos.jsx'
import LocationHistory from '../features/dashboard/LocationHistory.jsx'
import Deliveries from '../features/dashboard/Deliveries.jsx'
import Profile from '../features/dashboard/Profile.jsx'
import Onboarding from '../features/sos/Onboarding.jsx'
import Home from '../features/sos/Home.jsx'
import Countdown from '../features/sos/Countdown.jsx'
import Alert from '../features/sos/Alert.jsx'
import Contacts from '../features/contacts/Contacts.jsx'
import ContactForm from '../features/contacts/ContactForm.jsx'
import Trigger from '../features/sos/Trigger.jsx'
import Bluetooth from '../features/sos/Bluetooth.jsx'
import Webhook from '../features/sos/Webhook.jsx'
import HistoryScreen from '../features/history/History.jsx'
import Settings from '../features/settings/Settings.jsx'
import SensorMonitor from '../features/sensors/SensorMonitor.jsx'
import EnvironmentAwareness from '../features/environment/EnvironmentAwareness.jsx'
import AlertCenter from '../features/alerts/AlertCenter.jsx'
import VirtualDeviceLab from '../features/virtual-lab/VirtualDeviceLab.jsx'
import { BackButton } from '../components/ui/ui.jsx'
import FallConfirmationModal from '../components/ble/FallConfirmationModal.jsx'
import { voiceFallController } from '../services/voiceFallConfirmation.js'
import { voiceAlertGuidance } from '../services/voiceAlertGuidance.js'
import { bleConnectionManager } from '../devices/ble/bleConnectionManager.js'
import { navicaneApi } from '../services/apiClient.js'

export default function App() {
  const { path, params, navigate } = useRouter()
  const { state, auth, setAuth, seedDemo } = useStore()

  useEffect(() => {
    voiceFallController.start()
    voiceAlertGuidance.start()
    return () => {
      voiceFallController.stop()
      voiceAlertGuidance.stop()
    }
  }, [])

  // When Telegram caregiver (or user) stops sharing on an active SOS session,
  // reset the ESP32 and app back to normal monitoring.
  useEffect(() => {
    if (!auth?.token) return
    let activeSessionId = bleConnectionManager.getSnapshot().backendSosSessionId
    const unsub = bleConnectionManager.subscribe((snap) => {
      activeSessionId = snap.backendSosSessionId
    })
    const timer = setInterval(async () => {
      if (!activeSessionId || document.visibilityState !== 'visible') return
      try {
        const session = await navicaneApi.getSos(activeSessionId)
        if (session && session.sharing_status === 'STOPPED') {
          await bleConnectionManager.resetDeviceToNormal()
          const h = window.location.hash
          if (h.includes('/sos/live') || h.includes('/countdown')) {
            navigate('/home')
          }
        }
      } catch {}
    }, 5000)
    return () => {
      unsub()
      clearInterval(timer)
    }
  }, [auth?.token, navigate])

  useEffect(() => {
    const q = new URLSearchParams(window.location.search)
    if (q.get('demo') === '1' && !window.__demoSeeded) {
      window.__demoSeeded = true
      seedDemo()
      demoSignIn().then((session) => {
        if (session) setAuth({ token: session.token, user: session.user })
      }).catch(() => {})
    }
  }, [seedDemo, setAuth])

  useEffect(() => {
    parseOAuthCallback().then((session) => {
      if (session) {
        setAuth({ token: session.token, user: session.user })
        let target = session.user.role === 'caregiver' ? '/caregiver' : '/home'
        try {
          const saved = sessionStorage.getItem('navicane.returnTo')
          if (saved) {
            sessionStorage.removeItem('navicane.returnTo')
            target = saved
          }
        } catch {}
        navigate(target)
      }
    }).catch(() => {})
  }, [setAuth, navigate])

  useEffect(() => {
    const publicRoutes = ['/welcome', '/onboarding', '/auth/register', '/auth/forgot-password', '/virtual-device-lab']
    const isDemo = new URLSearchParams(window.location.search).get('demo')
    const isAuthenticated = Boolean(auth?.token && auth?.user)
    if (!isAuthenticated && !state.onboarded && !publicRoutes.includes(path) && !isDemo) {
      navigate('/welcome')
    }
  }, [path, state.onboarded, auth, navigate])

  // A connected embedded SOS device (BLE or Wi-Fi relay) fires here.
  // If FE64 already persisted a real backend SOS session, open Active SOS Console directly.
  useEffect(() => onDeviceTrigger((evt) => {
    const h = window.location.hash
    if (evt?.sosPersisted && evt?.backendSession?.id) {
      if (!h.includes('/sos/live')) navigate('/sos/live')
      return
    }
    if (!h.includes('/countdown') && !h.includes('/alert')) navigate('/countdown')
  }), [navigate])

  let screen
  switch (path) {
    case '/welcome': screen = <Welcome />; break
    case '/auth/register': screen = <Register />; break
    case '/auth/forgot-password': screen = <ForgotPassword />; break
    case '/caregiver': screen = <CaregiverDashboard />; break
    case '/dashboard': screen = <Overview />; break
    case '/devices': screen = <Devices />; break
    case '/caregivers': screen = <Caregivers />; break
    case '/sos/live': screen = <ActiveSos />; break
    case '/locations': screen = <LocationHistory />; break
    case '/deliveries': screen = <Deliveries />; break
    case '/profile': screen = <Profile />; break
    case '/onboarding': screen = <Onboarding />; break
    case '/home': screen = <Home />; break
    case '/countdown': screen = <Countdown />; break
    case '/alert': screen = <Alert key={params.view || 'live'} />; break
    case '/contacts': screen = <Contacts />; break
    case '/contacts/new': screen = <ContactForm />; break
    case '/trigger': screen = <Trigger />; break
    case '/trigger/bluetooth': screen = <Bluetooth />; break
    case '/trigger/webhook': screen = <Webhook />; break
    case '/history': screen = <HistoryScreen />; break
    case '/settings': screen = <Settings />; break
    case '/sensors': screen = <SensorMonitor />; break
    case '/environment': screen = <EnvironmentAwareness />; break
    case '/alerts': screen = <AlertCenter />; break
    case '/virtual-device-lab': screen = <VirtualDeviceLab />; break
    default:
      screen = (
        <div className="screen" style={{ paddingTop: 24 }}>
          <div style={{ marginBottom: 16 }}>
            <BackButton fallback="/home" />
          </div>
          <div className="card">
            <h1 style={{ fontSize: 18, fontWeight: 800, marginTop: 0, marginBottom: 8 }}>Page Not Found</h1>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 14 }}>
              The route <code>{path}</code> does not exist. Use Back or return to the Home dashboard.
            </p>
            <button type="button" className="btn btn-primary" onClick={() => navigate('/home')}>
              Back to Home
            </button>
          </div>
        </div>
      )
  }

  return (
    <div className="app">
      {screen}
      <FallConfirmationModal />
    </div>
  )
}
