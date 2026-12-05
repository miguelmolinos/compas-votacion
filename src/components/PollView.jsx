import { AlertCircle, RefreshCw } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { api, clearMemberSession, loadMemberSession, saveMemberSession } from '../api.js'
import MemberGate from './MemberGate.jsx'
import ProposalsPhase from './ProposalsPhase.jsx'
import ResultsAuditView from './ResultsAuditView.jsx'
import ResultsLocked from './ResultsLocked.jsx'
import ShareBar from './ShareBar.jsx'
import TiebreakPhase from './TiebreakPhase.jsx'
import VotingPhase from './VotingPhase.jsx'

export default function PollView({
  slug,
  viewMode, // 'participate' | 'results'
  onOpenResults,
  onOpenPoll,
  onPollMetaChange,
}) {
  const [session, setSession] = useState(() => loadMemberSession(slug))
  const [pollState, setPollState] = useState(null)
  const [resultsData, setResultsData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const fetchAll = useCallback(
    async (activeSession) => {
      setError('')
      try {
        if (viewMode === 'results') {
          const res = await api.getResults(slug)
          setResultsData(res)
          if (res.poll) {
            onPollMetaChange?.(res.poll, (res.audit?.tiebreaks?.length || 0) > 0)
          }
        } else {
          const st = await api.getPoll(slug, activeSession)
          setPollState(st)
          onPollMetaChange?.(st.poll, Boolean(st.tiebreak))

          // Automatically fetch final audit when poll is completed
          if (st.poll.status === 'completed') {
            const res = await api.getResults(slug)
            setResultsData(res)
          } else {
            setResultsData(null)
          }
        }
      } catch (err) {
        setError(err.message || 'No se pudo cargar la votación.')
      } finally {
        setLoading(false)
      }
    },
    [slug, viewMode, onPollMetaChange]
  )

  useEffect(() => {
    const saved = loadMemberSession(slug)
    fetchAll(saved)
  }, [slug, viewMode, fetchAll])

  function handleIdentified(nextSession, nextState) {
    saveMemberSession(slug, nextSession)
    setSession(nextSession)
    setPollState(nextState)
    onPollMetaChange?.(nextState.poll, Boolean(nextState.tiebreak))
    if (nextState.poll.status === 'completed') {
      api.getResults(slug).then(setResultsData).catch(() => {})
    }
  }

  function handleStateUpdate(nextState, updatedSession) {
    if (updatedSession) {
      saveMemberSession(slug, updatedSession)
      setSession(updatedSession)
    }
    setPollState(nextState)
    onPollMetaChange?.(nextState.poll, Boolean(nextState.tiebreak))
    if (nextState.poll.status === 'completed') {
      api.getResults(slug).then(setResultsData).catch(() => {})
    }
  }

  function handleClearIdentity() {
    clearMemberSession(slug)
    setSession(null)
    fetchAll(null)
  }

  if (loading) {
    return (
      <div className="container">
        <div className="sheet" style={{ textAlign: 'center', padding: '3rem 1.5rem' }}>
          <p style={{ color: 'var(--ink-secondary)' }}>Cargando votación...</p>
        </div>
      </div>
    )
  }

  if (error) {
    return (
      <div className="container" style={{ maxWidth: 640 }}>
        <div className="sheet stack-md">
          <div className="alert alert-error">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
          <div>
            <button type="button" className="btn btn-secondary" onClick={() => fetchAll(session)}>
              <RefreshCw size={15} />
              Reintentar
            </button>
          </div>
        </div>
      </div>
    )
  }

  // Dedicated /r/:slug results view
  if (viewMode === 'results') {
    if (resultsData?.locked) {
      return (
        <ResultsLocked
          lockedData={resultsData}
          onGoToPoll={() => onOpenPoll(slug)}
          onRefresh={() => fetchAll(session)}
        />
      )
    }
    if (resultsData && !resultsData.locked) {
      return <ResultsAuditView data={resultsData} />
    }
    return null
  }

  if (!pollState) return null
  const { poll, progress, members, songs, tiebreak, viewer } = pollState

  // If completed on /v/:slug, show the full unlocked Results & Transparency Audit immediately!
  if (poll.status === 'completed' && resultsData && !resultsData.locked) {
    return <ResultsAuditView data={resultsData} />
  }

  return (
    <div className="container stack-lg">
      {/* Poll header + share bar */}
      <section className="stack-md">
        <div className="poll-banner" style={{ marginBottom: 0 }}>
          <div>
            <h1>{poll.title}</h1>
            {poll.description && (
              <p style={{ color: 'var(--ink-secondary)', marginTop: '0.35rem', maxWidth: '65ch' }}>
                {poll.description}
              </p>
            )}
            <div className="poll-meta-strip">
              <span className="badge badge-neutral">{poll.memberCount} miembros</span>
              <span className="badge badge-neutral">
                {poll.proposalsPerMember} prop./miembro ({poll.totalExpectedSongs} temas)
              </span>
              <span className="badge badge-neutral">Ranking de {poll.rankCount}</span>
              <span className="badge badge-success">Corte: Top {poll.winnersCount}</span>
              {poll.isDemo && <span className="badge badge-warning">Simulación de prueba</span>}
            </div>
          </div>

          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => fetchAll(session)}
            title="Actualizar estado de la banda"
          >
            <RefreshCw size={14} />
            Actualizar
          </button>
        </div>

        <ShareBar
          slug={poll.slug}
          pollTitle={poll.title}
          mode="participate"
          onOpenResults={() => onOpenResults(poll.slug)}
        />
      </section>

      {/* Member Identification Gate (always shown as active bar once identified) */}
      <MemberGate
        poll={poll}
        members={members}
        tiebreak={tiebreak}
        viewer={viewer}
        session={session}
        onIdentified={handleIdentified}
        onClearIdentity={handleClearIdentity}
      />

      {/* Tiebreak pending can be launched even before identifying, OR after identifying */}
      {poll.status === 'tiebreak_pending' && (
        <TiebreakPhase
          poll={poll}
          tiebreak={tiebreak}
          viewer={viewer}
          session={session}
          onStateUpdate={handleStateUpdate}
        />
      )}

      {/* Phase-specific workspace (requires member identity) */}
      {viewer && poll.status === 'proposals' && (
        <ProposalsPhase
          key={`prop-${viewer.memberId}-${viewer.proposalsSubmitted}`}
          poll={poll}
          progress={progress}
          members={members}
          songs={songs}
          viewer={viewer}
          session={session}
          onStateUpdate={handleStateUpdate}
        />
      )}

      {viewer && poll.status === 'voting' && (
        <VotingPhase
          key={`vote-${viewer.memberId}-${viewer.voteSubmitted}`}
          poll={poll}
          progress={progress}
          members={members}
          songs={songs}
          viewer={viewer}
          session={session}
          onStateUpdate={handleStateUpdate}
        />
      )}

      {viewer && poll.status === 'tiebreak' && (
        <TiebreakPhase
          key={`tb-${tiebreak?.id}-${viewer.memberId}-${tiebreak?.myTiebreakBallot?.length || 0}`}
          poll={poll}
          tiebreak={tiebreak}
          viewer={viewer}
          session={session}
          onStateUpdate={handleStateUpdate}
        />
      )}
    </div>
  )
}
