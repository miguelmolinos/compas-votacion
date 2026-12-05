import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Dices,
  Edit3,
  EyeOff,
  Lock,
  Plus,
  Scale,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { api } from '../api.js'

export default function TiebreakPhase({ poll, tiebreak, viewer, session, onStateUpdate }) {
  const [rankedIds, setRankedIds] = useState(() =>
    tiebreak?.myTiebreakBallot?.length ? tiebreak.myTiebreakBallot.map((b) => b.songId) : []
  )
  const [isEditing, setIsEditing] = useState(() => !(tiebreak?.myTiebreakBallot?.length > 0))
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const myProgress = useMemo(
    () => tiebreak?.memberProgress?.find((m) => m.memberId === viewer?.memberId) || null,
    [tiebreak, viewer]
  )

  const eligibleTiedSongs = useMemo(
    () => (tiebreak?.tiedSongs || []).filter((s) => !s.isOwn),
    [tiebreak]
  )
  const ownTiedSongs = useMemo(
    () => (tiebreak?.tiedSongs || []).filter((s) => s.isOwn),
    [tiebreak]
  )
  const songById = useMemo(
    () => new Map((tiebreak?.tiedSongs || []).map((s) => [s.id, s])),
    [tiebreak]
  )

  const rankedSet = useMemo(() => new Set(rankedIds), [rankedIds])
  const remainingPool = useMemo(
    () => eligibleTiedSongs.filter((s) => !rankedSet.has(s.id)),
    [eligibleTiedSongs, rankedSet]
  )

  async function handleStartTiebreak() {
    setError('')
    setLoading(true)
    try {
      const res = await api.startTiebreak(poll.slug, session)
      onStateUpdate(res.state)
    } catch (err) {
      setError(err.message || 'No se pudo iniciar la ronda de desempate.')
    } finally {
      setLoading(false)
    }
  }

  async function handleSubmitTiebreakVote() {
    setError('')
    if (rankedIds.length !== eligibleTiedSongs.length) {
      setError(`Debes ordenar las ${eligibleTiedSongs.length} canciones elegibles del desempate.`)
      return
    }
    setLoading(true)
    try {
      const res = await api.submitTiebreakVote(poll.slug, {
        memberId: viewer.memberId,
        sessionToken: session?.sessionToken,
        editCode: viewer.editCode,
        rankedSongIds: rankedIds,
      })
      setIsEditing(false)
      onStateUpdate(res.state, {
        memberId: viewer.memberId,
        memberName: viewer.memberName,
        sessionToken: res.sessionToken,
        editCode: res.editCode,
      })
    } catch (err) {
      setError(err.message || 'No se pudo registrar tu voto de desempate.')
    } finally {
      setLoading(false)
    }
  }

  async function handleDrawFallback() {
    setError('')
    setLoading(true)
    try {
      const res = await api.resolveTiebreakDraw(poll.slug)
      onStateUpdate(res.state)
    } catch (err) {
      setError(err.message || 'No se pudo resolver el desempate.')
    } finally {
      setLoading(false)
    }
  }

  function moveSong(idx, delta) {
    const target = idx + delta
    if (target < 0 || target >= rankedIds.length) return
    setRankedIds((prev) => {
      const next = [...prev]
      const [item] = next.splice(idx, 1)
      next.splice(target, 0, item)
      return next
    })
  }

  if (!tiebreak) return null

  const pct =
    tiebreak.eligibleVotersCount > 0
      ? Math.round((tiebreak.submittedCount / tiebreak.eligibleVotersCount) * 100)
      : 100

  // Pending state: Tie detected, waiting to launch tiebreak round
  if (poll.status === 'tiebreak_pending') {
    return (
      <section className="sheet stack-md">
        <div className="alert alert-warning">
          <Scale size={20} />
          <div>
            <strong>Empate detectado en la zona de corte (Ronda de desempate #{tiebreak.roundNumber})</strong>
            <p style={{ marginTop: 4, fontSize: '0.88rem' }}>
              Ya hay <strong>{tiebreak.lockedInCount}</strong> de{' '}
              <strong>{poll.winnersCount}</strong> canciones clasificadas directamente.{' '}
              {tiebreak.slotsRemaining === 1 ? 'Queda' : 'Quedan'}{' '}
              <strong>
                {tiebreak.slotsRemaining} {tiebreak.slotsRemaining === 1 ? 'plaza' : 'plazas'}
              </strong>{' '}
              por decidir entre las <strong>{tiebreak.tiedSongs.length} canciones empatadas</strong>. Las
              puntuaciones completas siguen ocultas para no condicionar el desempate.
            </p>
          </div>
        </div>

        <div className="stack-sm">
          <h3>Canciones empatadas en el corte</h3>
          {tiebreak.tiedSongs.map((s) => (
            <div key={s.id} className="ranked-row">
              <div className="rank-pill" style={{ background: 'var(--warning)' }}>
                <span className="rank-pos">EMP</span>
              </div>
              <div className="song-info">
                <div className="song-title">{s.title}</div>
                {s.artist && <div className="song-artist">{s.artist}</div>}
              </div>
              {s.isOwn && <span className="badge badge-neutral">Tu propuesta</span>}
            </div>
          ))}
        </div>

        <div className="sheet-inset stack-sm">
          <h3 style={{ fontSize: '0.92rem' }}>Regla de autoría aplicada al desempate</h3>
          <p style={{ fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
            Nadie puede votar canciones propias. Quien tenga menos de 2 candidatas ajenas en el empate
            queda exento automáticamente para preservar la equidad.
          </p>
          <div className="row-wrap">
            {tiebreak.memberProgress.map((mp) => (
              <span
                key={mp.memberId}
                className={`badge ${mp.exempt ? 'badge-neutral' : 'badge-warning'}`}
              >
                {mp.memberName}: {mp.exempt ? 'Exento (autor)' : 'Vota en desempate'}
              </span>
            ))}
          </div>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        <div className="row-wrap">
          {tiebreak.canResolveByVote ? (
            <button
              id="launch-tiebreak-btn"
              type="button"
              className="btn btn-warning"
              disabled={loading}
              onClick={handleStartTiebreak}
            >
              <Scale size={16} />
              {loading ? 'Iniciando desempate...' : 'Lanzar votación ciega de desempate'}
            </button>
          ) : (
            <button
              id="resolve-tiebreak-draw-btn"
              type="button"
              className="btn btn-warning"
              disabled={loading}
              onClick={handleDrawFallback}
            >
              <Dices size={16} />
              {loading ? 'Resolviendo...' : 'Resolver empate por sorteo transparente'}
            </button>
          )}
        </div>
      </section>
    )
  }

  // Active blind tiebreak voting
  return (
    <div className="stack-lg">
      <section className="sheet stack-sm">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <EyeOff size={17} style={{ color: 'var(--warning)' }} />
              Desempate #{tiebreak.roundNumber} · Votación ciega en curso
            </h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
              En juego: <strong>{tiebreak.slotsRemaining}</strong>{' '}
              {tiebreak.slotsRemaining === 1 ? 'plaza final' : 'plazas finales'} entre{' '}
              {tiebreak.tiedSongs.length} canciones empatadas. Los resultados globales se desbloquearán al
              terminar.
            </p>
          </div>
          <span className="badge badge-warning mono">
            {tiebreak.submittedCount}/{tiebreak.eligibleVotersCount} votos de desempate
          </span>
        </div>

        <div className="progress-track" aria-hidden="true">
          <div className={`progress-fill ${pct === 100 ? 'complete' : ''}`} style={{ width: `${pct}%` }} />
        </div>

        <div className="row-wrap">
          {tiebreak.memberProgress.map((mp) => (
            <span
              key={mp.memberId}
              className={`badge ${
                mp.exempt ? 'badge-neutral' : mp.submitted ? 'badge-success' : 'badge-warning'
              }`}
            >
              {mp.submitted && <CheckCircle2 size={12} />}
              {mp.memberName}
              {mp.exempt ? ' · Exento' : ''}
            </span>
          ))}
        </div>
      </section>

      {/* Exempt member view */}
      {myProgress?.exempt ? (
        <section className="sheet stack-md">
          <div className="alert alert-warning">
            <Scale size={18} />
            <div>
              <strong>Estás exento en esta ronda de desempate</strong>
              <p style={{ marginTop: 4, fontSize: '0.88rem' }}>
                {myProgress.exemptReason ||
                  'Por restricción de autoría no puedes votar en este desempate. En cuanto voten los compañeros elegibles se desbloquearán los resultados finales.'}
              </p>
            </div>
          </div>
          {poll.isDemo && (
            <p style={{ fontSize: '0.86rem', color: 'var(--ink-secondary)' }}>
              En el modo simulación puedes cambiar arriba a uno de los miembros elegibles (Carlos, Elena o
              David) para emitir los votos del desempate.
            </p>
          )}
        </section>
      ) : myProgress?.submitted && !isEditing ? (
        <section className="sheet stack-md">
          <div className="alert alert-success">
            <Lock size={18} />
            <div>
              <strong>Tu voto de desempate está guardado y bloqueado.</strong>
              <p style={{ marginTop: 3, fontSize: '0.86rem' }}>
                Esperando a los {tiebreak.eligibleVotersCount - tiebreak.submittedCount} votantes
                elegibles restantes para desbloquear los resultados y la auditoría final.
              </p>
            </div>
          </div>

          <div className="stack-sm">
            {(tiebreak.myTiebreakBallot || []).map((b) => {
              const s = songById.get(b.songId)
              if (!s) return null
              return (
                <div key={b.songId} className="ranked-row">
                  <div className="rank-pill top">
                    <span className="rank-pos">#{b.rankPosition}</span>
                    <span className="rank-pts">
                      {b.points} {b.points === 1 ? 'pt' : 'pts'}
                    </span>
                  </div>
                  <div className="song-info">
                    <div className="song-title">{s.title}</div>
                    {s.artist && <div className="song-artist">{s.artist}</div>}
                  </div>
                </div>
              )
            })}
          </div>

          <div>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setIsEditing(true)}
            >
              <Edit3 size={14} />
              Modificar mi voto de desempate
            </button>
          </div>
        </section>
      ) : (
        <section className="sheet stack-md">
          <div>
            <h2>Ordena las {eligibleTiedSongs.length} candidatas del desempate</h2>
            <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.2rem' }}>
              Elige de mayor a menor preferencia (#1 recibe {eligibleTiedSongs.length} pts … #{eligibleTiedSongs.length} recibe 1 pt).
            </p>
          </div>

          {ownTiedSongs.length > 0 && (
            <div className="sheet-inset" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
              Tu propuesta empatada ({ownTiedSongs.map((s) => `«${s.title}»`).join(', ')}) está excluida
              automáticamente de tu papeleta de desempate.
            </div>
          )}

          <div className="voting-layout">
            <div className="stack-sm">
              <h3>
                Tu orden ({rankedIds.length}/{eligibleTiedSongs.length})
              </h3>
              {rankedIds.length === 0 ? (
                <div className="empty-slot-placeholder">
                  Toca primero tu canción favorita para desempatar.
                </div>
              ) : (
                <div className="ballot-list">
                  {rankedIds.map((id, idx) => {
                    const s = songById.get(id)
                    if (!s) return null
                    const pts = eligibleTiedSongs.length - idx
                    return (
                      <div key={id} className="ranked-row">
                        <div className={`rank-pill ${idx === 0 ? 'top' : ''}`}>
                          <span className="rank-pos">#{idx + 1}</span>
                          <span className="rank-pts">
                            {pts} {pts === 1 ? 'pt' : 'pts'}
                          </span>
                        </div>
                        <div className="song-info">
                          <div className="song-title">{s.title}</div>
                          {s.artist && <div className="song-artist">{s.artist}</div>}
                        </div>
                        <div className="rank-controls">
                          <button
                            type="button"
                            className="btn btn-secondary btn-icon"
                            disabled={idx === 0}
                            onClick={() => moveSong(idx, -1)}
                            aria-label="Subir"
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-icon"
                            disabled={idx === rankedIds.length - 1}
                            onClick={() => moveSong(idx, 1)}
                            aria-label="Bajar"
                          >
                            <ArrowDown size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            onClick={() => setRankedIds((prev) => prev.filter((x) => x !== id))}
                            aria-label="Quitar"
                          >
                            <X size={15} />
                          </button>
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="stack-sm">
              <h3>Candidatas por ordenar ({remainingPool.length})</h3>
              <div className="ballot-list">
                {remainingPool.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    className="pool-song-btn"
                    onClick={() => setRankedIds((prev) => [...prev, s.id])}
                  >
                    <div className="song-info">
                      <div className="song-title">{s.title}</div>
                      {s.artist && <div className="song-artist">{s.artist}</div>}
                    </div>
                    <span className="badge badge-warning">
                      <Plus size={13} />
                      #{rankedIds.length + 1}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          {error && (
            <div className="alert alert-error" role="alert">
              <AlertCircle size={18} />
              <span>{error}</span>
            </div>
          )}

          <div className="sticky-submit-bar">
            <span style={{ fontSize: '0.88rem' }}>
              Desempate ciego · {rankedIds.length}/{eligibleTiedSongs.length} candidatas ordenadas
            </span>
            <button
              id="submit-tiebreak-vote-btn"
              type="button"
              className="btn btn-warning"
              disabled={loading || rankedIds.length !== eligibleTiedSongs.length}
              onClick={handleSubmitTiebreakVote}
            >
              {loading ? 'Enviando...' : 'Enviar voto de desempate'}
            </button>
          </div>
        </section>
      )}
    </div>
  )
}
