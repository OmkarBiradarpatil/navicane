// Navicane authentication service.
// Supports:
//   1) Supabase GoTrue REST API when VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are set.
//   2) Navicane Relay Auth (/auth/*) at VITE_RELAY_URL (default: http://localhost:8787).

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
const RELAY_BASE = (import.meta.env.VITE_RELAY_URL || 'http://localhost:8787').replace(/\/+$/, '')

export const isSupabaseConfigured = () => Boolean(SUPABASE_URL && SUPABASE_KEY)

async function relayFetch(path, options = {}) {
  let res
  try {
    res = await fetch(`${RELAY_BASE}${path}`, {
      ...options,
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    })
  } catch {
    throw new Error('Authentication server is unreachable. Ensure the Navicane relay is running.')
  }
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `Request failed (${res.status})`)
  }
  return data
}

async function supabaseFetch(path, options = {}) {
  const res = await fetch(`${SUPABASE_URL}/auth/v1${path}`, {
    ...options,
    headers: {
      apikey: SUPABASE_KEY,
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error_description || data.msg || data.message || `Auth failed (${res.status})`)
  }
  return data
}

export async function signIn({ email, password, role }) {
  if (isSupabaseConfigured()) {
    const data = await supabaseFetch('/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    const u = data.user || {}
    const userRole = u.user_metadata?.role || role || 'user'
    return {
      token: data.access_token,
      user: { id: u.id, email: u.email, role: userRole, name: u.user_metadata?.full_name || '' },
      provider: 'supabase',
    }
  }
  const data = await relayFetch('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password, role }),
  })
  return { token: data.token, user: data.user, provider: 'relay' }
}

export async function registerAccount({ email, password, role, name }) {
  if (isSupabaseConfigured()) {
    const data = await supabaseFetch('/signup', {
      method: 'POST',
      body: JSON.stringify({ email, password, data: { role, full_name: name || '' } }),
    })
    const u = data.user || {}
    return {
      token: data.access_token || '',
      user: { id: u.id, email: u.email || email, role, name: name || '' },
      needsEmailConfirmation: !data.access_token,
      provider: 'supabase',
    }
  }
  const data = await relayFetch('/auth/register', {
    method: 'POST',
    body: JSON.stringify({ email, password, role, name }),
  })
  return { token: data.token, user: data.user, needsEmailConfirmation: false, provider: 'relay' }
}

export async function requestPasswordRecovery({ email }) {
  if (isSupabaseConfigured()) {
    await supabaseFetch('/recover', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    return { ok: true, message: 'Password recovery email sent.' }
  }
  return relayFetch('/auth/forgot-password', {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export async function resetPassword({ email, code, newPassword }) {
  return relayFetch('/auth/reset-password', {
    method: 'POST',
    body: JSON.stringify({ email, code, newPassword }),
  })
}

export function startGoogleSignIn({ role }) {
  if (!isSupabaseConfigured()) {
    const err = new Error('Google Sign-In is not configured in this environment. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable OAuth.')
    err.code = 'GOOGLE_NOT_CONFIGURED'
    throw err
  }
  try { localStorage.setItem('navicane.pending_role', role || 'user') } catch {}
  const redirectTo = encodeURIComponent(window.location.origin + window.location.pathname)
  window.location.href = `${SUPABASE_URL}/auth/v1/authorize?provider=google&redirect_to=${redirectTo}`
}

export async function parseOAuthCallback() {
  if (!window.location.hash || !window.location.hash.includes('access_token=')) return null
  const raw = window.location.hash.replace(/^#/, '')
  const params = new URLSearchParams(raw)
  const accessToken = params.get('access_token')
  if (!accessToken || !isSupabaseConfigured()) return null
  const u = await supabaseFetch('/user', {
    headers: { Authorization: `Bearer ${accessToken}` },
  })
  let pendingRole = 'user'
  try {
    pendingRole = localStorage.getItem('navicane.pending_role') || 'user'
    localStorage.removeItem('navicane.pending_role')
  } catch {}
  return {
    token: accessToken,
    user: { id: u.id, email: u.email, role: u.user_metadata?.role || pendingRole, name: u.user_metadata?.full_name || '' },
    provider: 'supabase',
  }
}

export async function validateSession(token) {
  if (!token) return null
  if (isSupabaseConfigured()) {
    try {
      const u = await supabaseFetch('/user', { headers: { Authorization: `Bearer ${token}` } })
      return { id: u.id, email: u.email, role: u.user_metadata?.role || 'user', name: u.user_metadata?.full_name || '' }
    } catch { return null }
  }
  try {
    const data = await relayFetch('/auth/me', { headers: { Authorization: `Bearer ${token}` } })
    return data.user
  } catch { return null }
}
