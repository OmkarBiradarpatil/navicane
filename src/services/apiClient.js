// Canonical NAVICANE /api/v1/* HTTP client.
// Never fabricates fallback mock data when backend requests fail.

const API_BASE = ((import.meta.env && import.meta.env.VITE_API_BASE_URL) || 'http://localhost:8000').replace(/\/+$/, '')
const AUTH_KEY = 'navicane.auth.v1'

export function getApiBaseUrl() {
  return API_BASE
}

function readStoredAuth() {
  try {
    const raw = localStorage.getItem(AUTH_KEY)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

function writeStoredAuth(next) {
  try {
    if (next?.token) localStorage.setItem(AUTH_KEY, JSON.stringify(next))
    else localStorage.removeItem(AUTH_KEY)
  } catch {}
}

async function tryRefresh(stored) {
  if (!stored?.refresh_token) return null
  try {
    const res = await fetch(`${API_BASE}/api/v1/auth/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ refresh_token: stored.refresh_token }),
    })
    if (!res.ok) return null
    const data = await res.json()
    const updated = { token: data.token, refresh_token: data.refresh_token, user: data.user }
    writeStoredAuth(updated)
    return updated
  } catch {
    return null
  }
}

export async function apiRequest(path, { method = 'GET', body, token } = {}) {
  const stored = readStoredAuth()
  const authToken = token || stored?.token || ''
  const headers = { 'Content-Type': 'application/json' }
  if (authToken) headers.Authorization = `Bearer ${authToken}`

  let res
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
  } catch {
    throw new Error('NAVICANE backend API is unreachable. Ensure the FastAPI server is running.')
  }

  if (res.status === 401 && !token && stored?.refresh_token) {
    const refreshed = await tryRefresh(stored)
    if (refreshed?.token) {
      res = await fetch(`${API_BASE}${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${refreshed.token}` },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    }
  }

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.detail || data.error || `Request failed (${res.status})`)
    err.status = res.status
    throw err
  }
  return data
}

export const navicaneApi = {
  getDashboardSummary: () => apiRequest('/api/v1/dashboard/summary'),
  getMe: () => apiRequest('/api/v1/me'),
  demoLogin: (role = 'user') => apiRequest('/api/v1/auth/demo-login', { method: 'POST', body: { role } }),
  listDevices: () => apiRequest('/api/v1/devices'),
  pairDevice: (payload) => apiRequest('/api/v1/devices/pair', { method: 'POST', body: payload }),
  ingestDeviceEvent: (deviceId, payload) =>
    apiRequest(`/api/v1/devices/${deviceId}/events`, { method: 'POST', body: payload }),
  listCaregivers: () => apiRequest('/api/v1/caregivers'),
  listPendingInvitations: () => apiRequest('/api/v1/caregivers/invitations/pending'),
  inviteCaregiver: (caregiver_email) =>
    apiRequest('/api/v1/caregivers/invitations', { method: 'POST', body: { caregiver_email } }),
  acceptInvitation: (id) => apiRequest(`/api/v1/caregivers/invitations/${id}/accept`, { method: 'POST' }),
  revokeInvitation: (id) => apiRequest(`/api/v1/caregivers/invitations/${id}/revoke`, { method: 'POST' }),
  revokeCaregiver: (relationship_id) =>
    apiRequest(`/api/v1/caregivers/${relationship_id}/revoke`, { method: 'POST' }),
  getTelegramStatus: () => apiRequest('/api/v1/telegram/status'),
  startTelegramLink: (relationship_id) =>
    apiRequest('/api/v1/telegram/link', { method: 'POST', body: { relationship_id } }),
  startDirectTelegramLink: (caregiver_name = 'Telegram Caregiver') =>
    apiRequest('/api/v1/telegram/direct-link', { method: 'POST', body: { caregiver_name } }),
  unlinkTelegram: (relationship_id) =>
    apiRequest(`/api/v1/telegram/unlink/${relationship_id}`, { method: 'POST' }),
  createSos: (payload) => apiRequest('/api/v1/sos', { method: 'POST', body: payload }),
  listActiveSos: () => apiRequest('/api/v1/sos/active'),
  listSosHistory: (limit = 25, offset = 0) => apiRequest(`/api/v1/sos/history?limit=${limit}&offset=${offset}`),
  getSos: (id) => apiRequest(`/api/v1/sos/${id}`),
  submitSosLocation: (id, payload) => apiRequest(`/api/v1/sos/${id}/locations`, { method: 'POST', body: payload }),
  listSosLocations: (id, limit = 50, offset = 0) =>
    apiRequest(`/api/v1/sos/${id}/locations?limit=${limit}&offset=${offset}`),
  stopSosSharing: (id) => apiRequest(`/api/v1/sos/${id}/stop`, { method: 'POST' }),
  listDeliveries: (limit = 50, offset = 0) => apiRequest(`/api/v1/deliveries?limit=${limit}&offset=${offset}`),
  listSessionDeliveries: (id) => apiRequest(`/api/v1/sos/${id}/deliveries`),
}
