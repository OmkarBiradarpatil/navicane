import { LayoutDashboard, ShieldAlert, Radio, Users, MapPin, Send, User, FlaskConical } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'

const ITEMS = [
  { key: 'overview', label: 'Overview', path: '/dashboard', icon: LayoutDashboard },
  { key: 'sos', label: 'Active SOS', path: '/sos/live', icon: ShieldAlert },
  { key: 'devices', label: 'Devices', path: '/devices', icon: Radio },
  { key: 'caregivers', label: 'Caregivers', path: '/caregivers', icon: Users },
  { key: 'locations', label: 'Locations', path: '/locations', icon: MapPin },
  { key: 'deliveries', label: 'Deliveries', path: '/deliveries', icon: Send },
  { key: 'profile', label: 'Profile', path: '/profile', icon: User },
  { key: 'lab', label: 'Virtual Lab', path: '/virtual-device-lab', icon: FlaskConical },
]

export default function DashboardNav({ active }) {
  const { navigate } = useRouter()
  return (
    <nav className="dash-nav" aria-label="NAVICANE Dashboard">
      {ITEMS.map((item) => {
        const isCurrent = active === item.key
        return (
          <button
            key={item.key}
            type="button"
            className={`dash-nav-btn ${isCurrent ? 'is-active' : ''}`}
            aria-current={isCurrent ? 'page' : undefined}
            onClick={() => navigate(item.path)}
          >
            <item.icon size={15} aria-hidden="true" />
            <span>{item.label}</span>
          </button>
        )
      })}
    </nav>
  )
}
