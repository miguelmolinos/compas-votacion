const STORAGE_PREFIX = 'compas_session_v1_'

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

export function getPublicWebOrigin() {
  const configured = (import.meta.env.VITE_PUBLIC_WEB_URL || API_BASE_URL || '').replace(/\/+$/, '')
  if (configured) return configured
  if (typeof window !== 'undefined') return window.location.origin
  return ''
}

function resolveApiUrl(path) {
  return API_BASE_URL ? `${API_BASE_URL}${path}` : path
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

  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    const err = new Error(data.error || data.message || `Error HTTP ${res.status}`)
    err.status = res.status
    err.data = data
    throw err
  }
  return data
}

export const api = {
  listPolls() {
    return request('/api/polls')
  },
  listDemos() {
    return request('/api/demos')
  },
  createDemo(scenario) {
    return request('/api/demos', { method: 'POST', body: { scenario } })
  },
  createPoll(payload) {
    return request('/api/polls', { method: 'POST', body: payload })
  },
  getPoll(slug, session) {
    const headers = {}
    if (session?.memberId) headers['x-member-id'] = session.memberId
    if (session?.sessionToken) headers['x-session-token'] = session.sessionToken
    return request(`/api/polls/${encodeURIComponent(slug)}`, { headers })
  },
  identify(slug, payload) {
    return request(`/api/polls/${encodeURIComponent(slug)}/identify`, {
      method: 'POST',
      body: payload,
    })
  },
  submitProposals(slug, payload) {
    return request(`/api/polls/${encodeURIComponent(slug)}/proposals`, {
      method: 'POST',
      body: payload,
    })
  },
  submitVote(slug, payload) {
    return request(`/api/polls/${encodeURIComponent(slug)}/vote`, {
      method: 'POST',
      body: payload,
    })
  },
  startTiebreak(slug, session) {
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
    return request(`/api/polls/${encodeURIComponent(slug)}/tiebreak/vote`, {
      method: 'POST',
      body: payload,
    })
  },
  resolveTiebreakDraw(slug) {
    return request(`/api/polls/${encodeURIComponent(slug)}/tiebreak/resolve-draw`, {
      method: 'POST',
      body: {},
    })
  },
  async getResults(slug) {
    const res = await fetch(resolveApiUrl(`/api/polls/${encodeURIComponent(slug)}/results`))
    const data = await res.json().catch(() => ({}))
    if (res.status === 423) {
      return { ...data, locked: true }
    }
    if (!res.ok) {
      const err = new Error(data.error || `Error HTTP ${res.status}`)
      err.status = res.status
      err.data = data
      throw err
    }
    return data
  },
}
