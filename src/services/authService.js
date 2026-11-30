// Navicane authentication service.
// Supports:
//   1) Supabase GoTrue REST API when VITE_SUPABASE_URL & VITE_SUPABASE_ANON_KEY are set.
//   2) NAVICANE Phase 6/7 FastAPI backend (/api/v1/auth/*) at VITE_API_BASE_URL (default: http://localhost:8000).
//   3) Legacy prototype relay fallback (/auth/*) at VITE_RELAY_URL (default: http://localhost:8787) if FastAPI is unreachable.

const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL || '').replace(/\/+$/, '')
const SUPABASE_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY || ''
const API_BASE = (import.meta.env.VITE_API_BASE_URL || 'http://localhost:8000').replace(/\/+$/, '')
const RELAY_BASE = (import.meta.env.VITE_RELAY_URL || 'http://localhost:8787').replace(/\/+$/, '')

export const isSupabaseConfigured = () => Boolean(SUPABASE_URL && SUPABASE_KEY)

async function jsonFetch(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) {
    const err = new Error(data.detail || data.error || `Request failed (${res.status})`)
    err.status = res.status
    throw err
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

function normalizeUser(u, fallbackRole = 'user') {
  return {
    id: u.id,
    email: u.email,
    role: u.role || fallbackRole,
    name: u.full_name || u.name || '',
    account_status: u.account_status || 'active',
  }
}

export async function signIn({ email, password, role }) {
  if (isSupabaseConfigured()) {
    const data = await supabaseFetch('/token?grant_type=password', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    const u = data.user || {}
    return {
      token: data.access_token,
      refresh_token: data.refresh_token || '',
      user: { id: u.id, email: u.email, role: u.user_metadata?.role || role || 'user', name: u.user_metadata?.full_name || '' },
      provider: 'supabase',
    }
  }

  try {
    const data = await jsonFetch(`${API_BASE}/api/v1/auth/login`, {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    })
    if (role && data.user?.role && data.user.role !== role) {
      throw new Error(`This account is registered as a ${data.user.role}. Switch account type to sign in.`)
    }
    return {
      token: data.token,
      refresh_token: data.refresh_token || '',
      user: normalizeUser(data.user, role),
      provider: 'api_v1',
    }
  } catch (err) {
    // Only fall back to legacy relay if FastAPI is unreachable (network error, no HTTP status)
    if (err.status) throw err
    try {
      const data = await jsonFetch(`${RELAY_BASE}/auth/login`, {
        method: 'POST',
        body: JSON.stringify({ email, password, role }),
      })
      return { token: data.token, refresh_token: '', user: normalizeUser(data.user, role), provider: 'relay' }
    } catch (relayErr) {
      if (relayErr.status) throw relayErr
      throw new Error('Authentication server is unreachable. Ensure the NAVICANE backend is running.')
    }
  }
}

export async function demoSignIn({ role = 'user' } = {}) {
  const data = await jsonFetch(`${API_BASE}/api/v1/auth/demo-login`, {
    method: 'POST',
    body: JSON.stringify({ role }),
  })
  const session = {
    token: data.token,
    refresh_token: data.refresh_token || '',
    user: normalizeUser(data.user, role),
    provider: 'api_v1_demo',
  }
  try {
    localStorage.setItem('navicane.auth.v1', JSON.stringify({ token: session.token, refresh_token: session.refresh_token, user: session.user }))
  } catch {}
  return session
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
      refresh_token: data.refresh_token || '',
      user: { id: u.id, email: u.email || email, role, name: name || '' },
      needsEmailConfirmation: !data.access_token,
      provider: 'supabase',
    }
  }

  try {
    const data = await jsonFetch(`${API_BASE}/api/v1/auth/register`, {
      method: 'POST',
      body: JSON.stringify({ email, password, role, full_name: name || '' }),
    })
    return {
      token: data.token,
      refresh_token: data.refresh_token || '',
      user: normalizeUser(data.user, role),
      needsEmailConfirmation: false,
      provider: 'api_v1',
    }
  } catch (err) {
    if (err.status) throw err
    try {
      const data = await jsonFetch(`${RELAY_BASE}/auth/register`, {
        method: 'POST',
        body: JSON.stringify({ email, password, role, name }),
      })
      return {
        token: data.token,
        refresh_token: '',
        user: normalizeUser(data.user, role),
        needsEmailConfirmation: false,
        provider: 'relay',
      }
    } catch (relayErr) {
      if (relayErr.status) throw relayErr
      throw new Error('Authentication server is unreachable. Ensure the NAVICANE backend is running.')
    }
  }
}

export async function logoutSession({ token, refresh_token }) {
  if (token && refresh_token) {
    try {
      await jsonFetch(`${API_BASE}/api/v1/auth/logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: JSON.stringify({ refresh_token }),
      })
    } catch {}
  }
}

export async function requestPasswordRecovery({ email }) {
  if (isSupabaseConfigured()) {
    await supabaseFetch('/recover', {
      method: 'POST',
      body: JSON.stringify({ email }),
    })
    return { ok: true, message: 'Password recovery email sent.' }
  }
  return jsonFetch(`${RELAY_BASE}/auth/forgot-password`, {
    method: 'POST',
    body: JSON.stringify({ email }),
  })
}

export async function resetPassword({ email, code, newPassword }) {
  return jsonFetch(`${RELAY_BASE}/auth/reset-password`, {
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
    refresh_token: '',
    user: { id: u.id, email: u.email, role: u.user_metadata?.role || pendingRole, name: u.user_metadata?.full_name || '' },
    provider: 'supabase',
  }
}
