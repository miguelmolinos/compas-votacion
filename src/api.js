import { isFirebaseConfigured } from './firebaseConfig.js'
import { createFirestoreBackend } from './firestoreBackend.js'
import { createLocalBackend } from './localBackend.js'
import { isNativeApp } from './native.js'

const STORAGE_PREFIX = 'compas_session_v1_'
const DEFAULT_PUBLIC_WEB_URL = 'https://miguelmolinos.github.io/compas-votacion'

export function saveMemberSession(slug, data) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}${slug}`, JSON.stringify(data))
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function loadMemberSession(slug) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}${slug}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export function clearMemberSession(slug) {
  try {
    localStorage.removeItem(`${STORAGE_PREFIX}${slug}`)
  } catch {
    // Ignore
  }
}

export function saveDemoHint(slug, hint) {
  try {
    localStorage.setItem(`${STORAGE_PREFIX}demo_${slug}`, JSON.stringify(hint))
  } catch {
    // Ignore
  }
}

export function loadDemoHint(slug) {
  try {
    const raw = localStorage.getItem(`${STORAGE_PREFIX}demo_${slug}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL || '').replace(/\/+$/, '')
const BACKEND_MODE_ENV = (import.meta.env.VITE_BACKEND_MODE || '').toLowerCase()

export function getBackendMode() {
  if (BACKEND_MODE_ENV === 'local' || import.meta.env.VITE_LOCAL_MODE === 'true') {
    return 'local'
  }
  if (BACKEND_MODE_ENV === 'http' || API_BASE_URL) {
    return 'http'
  }
  if (isFirebaseConfigured()) {
    return 'firestore'
  }
  if (isNativeApp()) {
    return 'local'
  }
  return 'http'
}

export function isLocalOfflineMode() {
  return getBackendMode() === 'local'
}

export function getPublicWebOrigin() {
  const configured = (import.meta.env.VITE_PUBLIC_WEB_URL || API_BASE_URL || '').replace(/\/+$/, '')
  if (configured) return configured
  if (isNativeApp() && getBackendMode() === 'firestore') {
    return DEFAULT_PUBLIC_WEB_URL
  }
  if (typeof window !== 'undefined') {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
    return `${window.location.origin}${base}`
  }
  return ''
}

export function usesHashRouting() {
  const origin = getPublicWebOrigin()
  if (origin.includes('github.io')) return true
  if (typeof window !== 'undefined') {
    const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
    if (base && base !== '') return true
    if (window.location.hash.startsWith('#/')) return true
  }
  return false
}

export function buildShareUrl(slug, mode = 'participate') {
  const origin = getPublicWebOrigin()
  const path = mode === 'results' ? `/r/${encodeURIComponent(slug)}` : `/v/${encodeURIComponent(slug)}`
  if (usesHashRouting()) {
    return `${origin}/#${path}`
  }
  return `${origin}${path}`
}

function resolveApiUrl(path) {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path
}

async function parseJsonResponse(res) {
  const text = await res.text()
  if (!text) return { ok: false, data: {} }
  try {
    return { ok: true, data: JSON.parse(text) }
  } catch {
    return { ok: false, data: {} }
  }
}

async function request(path, options = {}) {
  const { headers = {}, body, method = 'GET' } = options
  const res = await fetch(resolveApiUrl(path), {
    method,
    headers: {
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...headers,
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  })

  const parsed = await parseJsonResponse(res)
  const data = parsed.data
  if (!res.ok) {
    const err = new Error(data.error || data.message || `Error HTTP ${res.status}`)
    err.status = res.status
    err.data = data
    throw err
  }
  if (!parsed.ok) {
    throw new Error(
      'El servidor de votación no devolvió una respuesta JSON válida. Comprueba que el backend esté activo y configurado en VITE_API_BASE_URL.'
    )
  }
  return data
}

let localBackendInstance = null
function getLocalBackend() {
  if (!localBackendInstance) {
    localBackendInstance = createLocalBackend()
  }
  return localBackendInstance
}

let firestoreBackendInstance = null
function getFirestoreBackend() {
  if (!firestoreBackendInstance) {
    firestoreBackendInstance = createFirestoreBackend()
  }
  return firestoreBackendInstance
}

function getClientBackend() {
  const mode = getBackendMode()
  if (mode === 'firestore') return getFirestoreBackend()
  if (mode === 'local') return getLocalBackend()
  return null
}

export const api = {
  listPolls() {
    const backend = getClientBackend()
    if (backend) return backend.listPolls()
    return request('/api/polls')
  },
  listDemos() {
    const backend = getClientBackend()
    if (backend) return backend.listDemos()
    return request('/api/demos')
  },
  createDemo(scenario) {
    const backend = getClientBackend()
    if (backend) return backend.createDemo(scenario)
    return request('/api/demos', { method: 'POST', body: { scenario } })
  },
  createPoll(payload) {
    const backend = getClientBackend()
    if (backend) return backend.createPoll(payload)
    return request('/api/polls', { method: 'POST', body: payload })
  },
  getPoll(slug, session) {
    const backend = getClientBackend()
    if (backend) return backend.getPoll(slug, session)
    const headers = {}
    if (session?.memberId) headers['x-member-id'] = session.memberId
    if (session?.sessionToken) headers['x-session-token'] = session.sessionToken
    return request(`/api/polls/${encodeURIComponent(slug)}`, { headers })
  },
  identify(slug, payload) {
    const backend = getClientBackend()
    if (backend) return backend.identify(slug, payload)
    return request(`/api/polls/${encodeURIComponent(slug)}/identify`, {
      method: 'POST',
      body: payload,
    })
  },
  submitProposals(slug, payload) {
    const backend = getClientBackend()
    if (backend) return backend.submitProposals(slug, payload)
    return request(`/api/polls/${encodeURIComponent(slug)}/proposals`, {
      method: 'POST',
      body: payload,
    })
  },
  submitVote(slug, payload) {
    const backend = getClientBackend()
    if (backend) return backend.submitVote(slug, payload)
    return request(`/api/polls/${encodeURIComponent(slug)}/vote`, {
      method: 'POST',
      body: payload,
    })
  },
  startTiebreak(slug, session) {
    const backend = getClientBackend()
    if (backend) return backend.startTiebreak(slug, session)
    const headers = {}
    if (session?.memberId) headers['x-member-id'] = session.memberId
    if (session?.sessionToken) headers['x-session-token'] = session.sessionToken
    return request(`/api/polls/${encodeURIComponent(slug)}/tiebreak/start`, {
      method: 'POST',
      headers,
      body: {},
    })
  },
  submitTiebreakVote(slug, payload) {
    const backend = getClientBackend()
    if (backend) return backend.submitTiebreakVote(slug, payload)
    return request(`/api/polls/${encodeURIComponent(slug)}/tiebreak/vote`, {
      method: 'POST',
      body: payload,
    })
  },
  resolveTiebreakDraw(slug) {
    const backend = getClientBackend()
    if (backend) return backend.resolveTiebreakDraw(slug)
    return request(`/api/polls/${encodeURIComponent(slug)}/tiebreak/resolve-draw`, {
      method: 'POST',
      body: {},
    })
  },
  async getResults(slug) {
    const backend = getClientBackend()
    if (backend) return backend.getResults(slug)
    const res = await fetch(resolveApiUrl(`/api/polls/${encodeURIComponent(slug)}/results`))
    const parsed = await parseJsonResponse(res)
    const data = parsed.data
    if (res.status === 423) {
      return { ...data, locked: true }
    }
    if (!res.ok) {
      const err = new Error(data.error || `Error HTTP ${res.status}`)
      err.status = res.status
      err.data = data
      throw err
    }
    if (!parsed.ok) {
      throw new Error(
        'El servidor de votación no devolvió una respuesta JSON válida. Comprueba que el backend esté activo y configurado en VITE_API_BASE_URL.'
      )
    }
    return data
  },
}
