import { useEffect, useState, useCallback } from 'react'

export const PARENT_ROUTES = Object.freeze({
  '/trigger/bluetooth': '/trigger',
  '/trigger/webhook': '/trigger',
  '/contacts/new': '/contacts',
  '/trigger': '/home',
  '/contacts': '/home',
  '/history': '/home',
  '/settings': '/home',
  '/sensors': '/home',
  '/environment': '/home',
  '/alerts': '/home',
  '/dashboard': '/home',
  '/devices': '/dashboard',
  '/caregivers': '/dashboard',
  '/sos/live': '/dashboard',
  '/locations': '/dashboard',
  '/deliveries': '/dashboard',
  '/profile': '/dashboard',
  '/auth/register': '/welcome',
  '/auth/forgot-password': '/welcome',
})

// Module-level in-app route stack so direct URL opens don't jump to external sites on Back.
const inAppStack = []

function parse() {
  const hash = window.location.hash.replace(/^#/, '') || '/welcome'
  const [path, qs] = hash.split('?')
  const params = Object.fromEntries(new URLSearchParams(qs || ''))
  return { path: path || '/welcome', params }
}

export function useRouter() {
  const [route, setRoute] = useState(() => {
    const initial = parse()
    if (inAppStack.length === 0) inAppStack.push(initial.path)
    return initial
  })

  useEffect(() => {
    const on = () => {
      const next = parse()
      if (inAppStack[inAppStack.length - 1] !== next.path) {
        inAppStack.push(next.path)
        if (inAppStack.length > 32) inAppStack.shift()
      }
      setRoute(next)
    }
    window.addEventListener('hashchange', on)
    return () => window.removeEventListener('hashchange', on)
  }, [])

  const navigate = useCallback((path, params) => {
    const qs = params ? '?' + new URLSearchParams(params).toString() : ''
    window.location.hash = path + qs
  }, [])

  const back = useCallback((explicitFallback) => {
    const current = parse().path
    const parent = explicitFallback || PARENT_ROUTES[current] || '/home'

    // If we have an in-app previous route distinct from current, pop and go there.
    if (inAppStack.length > 1) {
      inAppStack.pop()
      const prev = inAppStack[inAppStack.length - 1]
      if (prev && prev !== current) {
        window.history.back()
        return
      }
    }

    window.location.hash = parent === current ? '/home' : parent
  }, [])

  return { ...route, navigate, back }
}
