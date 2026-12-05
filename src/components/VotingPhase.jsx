import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  Edit3,
  EyeOff,
  GripVertical,
  Lock,
  Plus,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { api, loadDemoHint } from '../api.js'

export default function VotingPhase({ poll, progress, members, songs, viewer, session, onStateUpdate }) {
  const rankCount = poll.rankCount
  const eligibleSongs = useMemo(() => songs.filter((s) => !s.isOwn), [songs])
  const ownSongs = useMemo(() => songs.filter((s) => s.isOwn), [songs])
  const songById = useMemo(() => new Map(songs.map((s) => [s.id, s])), [songs])

  const [rankedIds, setRankedIds] = useState(() =>
    viewer?.myBallot?.length ? viewer.myBallot.map((b) => b.songId) : []
  )
  const [isEditing, setIsEditing] = useState(() => !(viewer?.myBallot?.length > 0))
  const [dragIdx, setDragIdx] = useState(null)
  const [dragOverIdx, setDragOverIdx] = useState(null)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const demoHint = useMemo(() => (poll.isDemo ? loadDemoHint(poll.slug) : null), [poll.isDemo, poll.slug])

  const rankedSet = useMemo(() => new Set(rankedIds), [rankedIds])
  const remainingPool = useMemo(
    () => eligibleSongs.filter((s) => !rankedSet.has(s.id)),
    [eligibleSongs, rankedSet]
  )

  function addSongToRanking(songId) {
    if (rankedIds.length >= rankCount || rankedSet.has(songId)) return
    setRankedIds((prev) => [...prev, songId])
  }

  function removeSongFromRanking(songId) {
    setRankedIds((prev) => prev.filter((id) => id !== songId))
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

  function fillRemainingInOrder() {
    const needed = rankCount - rankedIds.length
    if (needed <= 0) return
    const extra = remainingPool.slice(0, needed).map((s) => s.id)
    setRankedIds((prev) => [...prev, ...extra])
  }

  function handleDrop(targetIdx) {
    if (dragIdx === null || dragIdx === targetIdx) {
      setDragIdx(null)
      setDragOverIdx(null)
      return
    }
    setRankedIds((prev) => {
      const next = [...prev]
      const [moved] = next.splice(dragIdx, 1)
      next.splice(targetIdx, 0, moved)
      return next
    })
    setDragIdx(null)
    setDragOverIdx(null)
  }

  function applyDemoTieRanking() {
    if (demoHint?.suggestedSofiasTieRanking?.length === rankCount) {
      const validIds = demoHint.suggestedSofiasTieRanking.filter((id) =>
        eligibleSongs.some((s) => s.id === id)
      )
      if (validIds.length === rankCount) {
        setRankedIds(validIds)
        return
      }
    }
    fillRemainingInOrder()
  }

  async function handleSubmitVote() {
    setError('')
    if (rankedIds.length !== rankCount) {
      setError(`Debes ordenar exactamente ${rankCount} canciones antes de enviar tu voto.`)
      return
    }
    setSubmitting(true)
    try {
      const res = await api.submitVote(poll.slug, {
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
      setError(err.message || 'No se pudo registrar tu voto.')
    } finally {
      setSubmitting(false)
    }
  }

  const pct = Math.round((progress.votesDoneCount / progress.totalMembers) * 100)
  const canSubmit = rankedIds.length === rankCount && !submitting
  const showDemoTieHelper =
    poll.isDemo &&
    demoHint?.suggestedMemberId === viewer.memberId &&
    demoHint?.suggestedSofiasTieRanking?.length === rankCount

  return (
    <div className="stack-lg">
      {/* Blind voting status & progress */}
      <section className="sheet stack-sm">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
              <EyeOff size={17} style={{ color: 'var(--accent)' }} />
              Fase 2 · Votación ciega en curso
            </h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
              Nadie puede ver puntuaciones ni votos ajenos hasta que los {progress.totalMembers}{' '}
              miembros completen su papeleta.
            </p>
          </div>
          <span className="badge badge-accent mono">
            {progress.votesDoneCount}/{progress.totalMembers} votos recibidos
          </span>
        </div>

        <div className="progress-track" aria-hidden="true">
          <div className={`progress-fill ${pct === 100 ? 'complete' : ''}`} style={{ width: `${pct}%` }} />
        </div>

        <div className="row-wrap">
          {members.map((m) => (
            <span
              key={m.id}
              className={`badge ${m.voteSubmitted ? 'badge-success' : 'badge-neutral'}`}
            >
              {m.voteSubmitted && <CheckCircle2 size={12} />}
              {m.name}
            </span>
          ))}
        </div>
      </section>

      {/* Submitted locked ballot OR active ranking editor */}
      {viewer.voteSubmitted && !isEditing ? (
        <section className="sheet stack-md">
          <div className="alert alert-success">
            <Lock size={18} />
            <div>
              <strong>Tu voto ciego ha sido registrado y bloqueado.</strong>
              <p style={{ marginTop: 3, fontSize: '0.86rem' }}>
                Los resultados permanecerán ocultos hasta que voten los{' '}
                {progress.totalMembers - progress.votesDoneCount} compañeros restantes.
              </p>
            </div>
          </div>

          <div className="stack-sm">
            <h3>Tu papeleta enviada ({rankCount} canciones)</h3>
            {viewer.myBallot.map((b) => {
              const s = songById.get(b.songId)
              if (!s) return null
              return (
                <div key={b.songId} className="ranked-row">
                  <div className={`rank-pill ${b.rankPosition <= 3 ? 'top' : ''}`}>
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

          <div className="row-wrap">
            <button
              id="unlock-edit-vote-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setIsEditing(true)}
            >
              <Edit3 size={14} />
              Desbloquear y modificar mi voto
            </button>
          </div>
        </section>
      ) : (
        <section className="sheet stack-md">
          <div className="sheet-header" style={{ marginBottom: 0 }}>
            <div>
              <h2>Ordena tus {rankCount} canciones preferidas</h2>
              <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.2rem' }}>
                Tu <strong>#1</strong> recibe <span className="mono">{rankCount} pts</span>, tu{' '}
                <strong>#2</strong> recibe <span className="mono">{Math.max(1, rankCount - 1)} pts</span>…
                hasta <strong>#{rankCount}</strong> (<span className="mono">1 pt</span>). Toca las
                canciones en orden de preferencia o reordénalas con las flechas o arrastrando.
              </p>
            </div>

            {showDemoTieHelper && (
              <button
                id="demo-trigger-tie-btn"
                type="button"
                className="btn btn-warning btn-sm"
                onClick={applyDemoTieRanking}
              >
                <Sparkles size={14} />
                Rellenar voto de ejemplo (provoca empate)
              </button>
            )}
          </div>

          {/* Authorship exclusion notice */}
          <div className="sheet-inset" style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)' }}>
            <strong>Restricción de autoría aplicada:</strong> tus {ownSongs.length} propuestas propias (
            {ownSongs.map((s) => `«${s.title}»`).join(', ')}) quedan excluidas automáticamente de tu
            papeleta. Solo ves las {eligibleSongs.length} canciones propuestas por el resto de la banda.
          </div>

          <div className="voting-layout">
            {/* Left column: Ranked ballot */}
            <div className="stack-sm">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <h3>
                  Tu ranking ({rankedIds.length} / {rankCount})
                </h3>
                {rankedIds.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setRankedIds([])}
                  >
                    <RotateCcw size={13} />
                    Limpiar
                  </button>
                )}
              </div>

              {rankedIds.length === 0 ? (
                <div className="empty-slot-placeholder">
                  Toca canciones de la lista de elegibles para colocarlas aquí en orden de preferencia (#1 es
                  tu favorita).
                </div>
              ) : (
                <div className="ballot-list">
                  {rankedIds.map((songId, idx) => {
                    const song = songById.get(songId)
                    if (!song) return null
                    const pts = rankCount - idx
                    return (
                      <div
                        key={songId}
                        className={`ranked-row ${dragIdx === idx ? 'dragging' : ''} ${
                          dragOverIdx === idx ? 'drag-over' : ''
                        }`}
                        draggable
                        onDragStart={() => setDragIdx(idx)}
                        onDragOver={(e) => {
                          e.preventDefault()
                          setDragOverIdx(idx)
                        }}
                        onDragLeave={() => setDragOverIdx(null)}
                        onDrop={() => handleDrop(idx)}
                        onDragEnd={() => {
                          setDragIdx(null)
                          setDragOverIdx(null)
                        }}
                      >
                        <span className="drag-handle" aria-hidden="true" title="Arrastrar para reordenar">
                          <GripVertical size={16} />
                        </span>
                        <div className={`rank-pill ${idx === 0 ? 'first' : idx < 3 ? 'top' : ''}`}>
                          <span className="rank-pos">#{idx + 1}</span>
                          <span className="rank-pts">
                            {pts} {pts === 1 ? 'pt' : 'pts'}
                          </span>
                        </div>
                        <div className="song-info">
                          <div className="song-title">{song.title}</div>
                          {song.artist && <div className="song-artist">{song.artist}</div>}
                        </div>
                        <div className="rank-controls">
                          <button
                            type="button"
                            className="btn btn-secondary btn-icon"
                            disabled={idx === 0}
                            onClick={() => moveSong(idx, -1)}
                            aria-label={`Subir ${song.title}`}
                            title="Subir posición"
                          >
                            <ArrowUp size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-secondary btn-icon"
                            disabled={idx === rankedIds.length - 1}
                            onClick={() => moveSong(idx, 1)}
                            aria-label={`Bajar ${song.title}`}
                            title="Bajar posición"
                          >
                            <ArrowDown size={15} />
                          </button>
                          <button
                            type="button"
                            className="btn btn-ghost btn-icon"
                            onClick={() => removeSongFromRanking(songId)}
                            aria-label={`Quitar ${song.title}`}
                            title="Quitar del ranking"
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

            {/* Right column: Eligible songs pool */}
            <div className="stack-sm">
              <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                <h3>Canciones elegibles ({remainingPool.length})</h3>
                {remainingPool.length > 0 && rankedIds.length < rankCount && (
                  <button
                    id="fill-remaining-songs-btn"
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={fillRemainingInOrder}
                  >
                    Añadir restantes
                  </button>
                )}
              </div>

              {remainingPool.length === 0 ? (
                <div className="empty-slot-placeholder">
                  Has colocado todas las canciones elegibles. Ajusta el orden si lo deseas y confirma tu
                  voto.
                </div>
              ) : (
                <div className="ballot-list">
                  {remainingPool.map((song) => (
                    <button
                      key={song.id}
                      type="button"
                      className="pool-song-btn"
                      disabled={rankedIds.length >= rankCount}
                      onClick={() => addSongToRanking(song.id)}
                    >
                      <div className="song-info">
                        <div className="song-title">{song.title}</div>
                        {song.artist && <div className="song-artist">{song.artist}</div>}
                        {song.note && <div className="song-note">{song.note}</div>}
                      </div>
                      <span className="badge badge-accent">
                        <Plus size={13} />
                        #{rankedIds.length + 1}
                      </span>
                    </button>
                  ))}
                </div>
              )}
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
              {rankedIds.length === rankCount ? (
                <>
                  Papeleta completa (<strong>{rankCount}/{rankCount}</strong>). Tu voto será secreto hasta
                  que voten todos.
                </>
              ) : (
                <>
                  Te faltan <strong>{rankCount - rankedIds.length}</strong> canciones por añadir al
                  ranking.
                </>
              )}
            </span>
            <div className="row-wrap">
              {viewer.voteSubmitted && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setIsEditing(false)}
                >
                  Cancelar
                </button>
              )}
              <button
                id="submit-vote-btn"
                type="button"
                className="btn btn-primary"
                disabled={!canSubmit}
                onClick={handleSubmitVote}
              >
                {submitting ? 'Registrando voto...' : 'Confirmar y enviar voto ciego'}
              </button>
            </div>
          </div>
        </section>
      )}
    </div>
  )
}
