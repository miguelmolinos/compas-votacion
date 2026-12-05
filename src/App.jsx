import { useCallback, useEffect, useState } from 'react'
import { getBackendMode, usesHashRouting } from './api.js'
import Header from './components/Header.jsx'
import HomeView from './components/HomeView.jsx'
import PollView from './components/PollView.jsx'
import { initNativeBridge } from './native.js'

function parseRoute(pathOrHash) {
  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
  let normalized = pathOrHash || '/'
  if (normalized.startsWith('#')) {
    normalized = normalized.slice(1) || '/'
  } else if (base && normalized.startsWith(base)) {
    normalized = normalized.slice(base.length) || '/'
  }
  const clean = normalized.replace(/\/+$/, '') || '/'
  const voteMatch = clean.match(/^\/v\/([^/]+)$/)
  if (voteMatch) return { page: 'poll', slug: decodeURIComponent(voteMatch[1]) }

  const resultsMatch = clean.match(/^\/r\/([^/]+)$/)
  if (resultsMatch) return { page: 'results', slug: decodeURIComponent(resultsMatch[1]) }

  return { page: 'home', slug: null }
}

function getCurrentRoute() {
  if (window.location.hash && window.location.hash.startsWith('#/')) {
    return parseRoute(window.location.hash)
  }
  return parseRoute(window.location.pathname)
}

export default function App() {
  const [route, setRoute] = useState(() => getCurrentRoute())
  const [activePollMeta, setActivePollMeta] = useState(null)
  const [hasTiebreak, setHasTiebreak] = useState(false)

  useEffect(() => {
    const onRouteChange = () => {
      const next = getCurrentRoute()
      setRoute(next)
      if (next.page === 'home') {
        setActivePollMeta(null)
        setHasTiebreak(false)
      }
    }
    window.addEventListener('popstate', onRouteChange)
    window.addEventListener('hashchange', onRouteChange)
    return () => {
      window.removeEventListener('popstate', onRouteChange)
      window.removeEventListener('hashchange', onRouteChange)
    }
  }, [])

  useEffect(() => {
    if (route.page === 'home') {
      document.title = 'Compás — Votación de Repertorio para Bandas'
    } else if (activePollMeta?.title) {
      document.title =
        route.page === 'results'
          ? `Resultados · ${activePollMeta.title} — Compás`
          : `${activePollMeta.title} — Compás`
    }
  }, [route.page, activePollMeta?.title])

  const navigate = useCallback((path) => {
    if (usesHashRouting()) {
      const targetHash = path === '/' ? '#/' : `#${path}`
      if (window.location.hash !== targetHash) {
        window.location.hash = targetHash
      }
    } else if (window.location.pathname !== path) {
      window.history.pushState({}, '', path)
    }
    const next = parseRoute(path)
    setRoute(next)
    if (next.page === 'home') {
      setActivePollMeta(null)
      setHasTiebreak(false)
    }
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [])

  useEffect(() => {
    let cleanup = () => {}
    initNativeBridge({
      onDeepLinkRoute: (path) => navigate(path),
      onHardwareBack: () => {
        if (getCurrentRoute().page !== 'home') {
          navigate('/')
          return true
        }
        return false
      },
    }).then((fn) => {
      cleanup = fn
    })
    return () => cleanup()
  }, [navigate])

  const handlePollMetaChange = useCallback((poll, tiebreakExists) => {
    setActivePollMeta(poll)
    setHasTiebreak(Boolean(tiebreakExists))
  }, [])

  const backendMode = getBackendMode()
  const footerStorageLabel =
    backendMode === 'firestore'
      ? 'Firebase Firestore · Sincronizado en la nube'
      : backendMode === 'local'
        ? 'Modo local en dispositivo · Sin registro'
        : 'Persistencia SQLite · Sin registro'

  return (
    <div className="app-shell">
      <Header
        poll={route.page !== 'home' ? activePollMeta : null}
        hasTiebreak={hasTiebreak}
        onNavigateHome={() => navigate('/')}
      />

      <main className="main-content">
        {route.page === 'home' ? (
          <HomeView
            onOpenPoll={(slug) => navigate(`/v/${encodeURIComponent(slug)}`)}
            onOpenResults={(slug) => navigate(`/r/${encodeURIComponent(slug)}`)}
          />
        ) : (
          <PollView
            key={`${route.slug}-${route.page}`}
            slug={route.slug}
            viewMode={route.page === 'results' ? 'results' : 'participate'}
            onOpenPoll={(slug) => navigate(`/v/${encodeURIComponent(slug)}`)}
            onOpenResults={(slug) => navigate(`/r/${encodeURIComponent(slug)}`)}
            onPollMetaChange={handlePollMetaChange}
          />
        )}
      </main>

      <footer className="site-footer">
        <div className="container row-wrap" style={{ justifyContent: 'space-between' }}>
          <span>
            <strong>Compás</strong> · Votación ciega, sin autovoto y con auditoría verificable para bandas.
          </span>
          <span className="mono" style={{ fontSize: '0.76rem' }}>
            {footerStorageLabel}
          </span>
        </div>
      </footer>
    </div>
  )
}
