import { ArrowLeft } from 'lucide-react'
import { useRouter } from '../../app/router.jsx'

/**
 * Reusable global BackButton for all inner and nested NAVICANE screens.
 * Uses in-app navigation history when available and falls back safely to parent/Home.
 */
export default function BackButton({ fallback, label = 'Back', onClick }) {
  const { back } = useRouter()

  const handleClick = () => {
    if (onClick) {
      onClick()
      return
    }
    back(fallback)
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-label={label}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        padding: '6px 10px',
        borderRadius: 10,
        border: '1px solid var(--border)',
        background: 'var(--surface)',
        color: 'var(--text)',
        fontFamily: 'inherit',
        fontSize: 13,
        fontWeight: 600,
        cursor: 'pointer',
        whiteSpace: 'nowrap',
      }}
    >
      <ArrowLeft size={16} aria-hidden="true" />
      <span>{label}</span>
    </button>
  )
}
