import { AlertCircle, CheckCircle2, Edit3, Lock, Music2, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api.js'

const DEMO_SOFIA_PROPOSALS = [
  { title: 'Take On Me', artist: 'a-ha', note: 'Sinte protagonista y estribillo épico' },
  { title: 'Cien Gaviotas', artist: 'Duncan Dhu', note: 'Medio tiempo muy agradecido' },
]

export default function ProposalsPhase({ poll, progress, members, songs, viewer, session, onStateUpdate }) {
  const quota = poll.proposalsPerMember
  const [slots, setSlots] = useState(() => {
    const initial = []
    for (let i = 0; i < quota; i++) {
      const existing = viewer?.myProposals?.[i]
      initial.push({
        title: existing?.title || '',
        artist: existing?.artist || '',
        note: existing?.note || '',
      })
    }
    return initial
  })
  const [isEditing, setIsEditing] = useState(() => !viewer?.proposalsSubmitted)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  function updateSlot(idx, field, value) {
    setSlots((prev) => prev.map((s, i) => (i === idx ? { ...s, [field]: value } : s)))
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const res = await api.submitProposals(poll.slug, {
        memberId: viewer.memberId,
        sessionToken: session?.sessionToken,
        editCode: viewer.editCode,
        proposals: slots,
      })
      setIsEditing(false)
      onStateUpdate(res.state, {
        memberId: viewer.memberId,
        memberName: viewer.memberName,
        sessionToken: res.sessionToken,
        editCode: res.editCode,
      })
    } catch (err) {
      setError(err.message || 'No se pudieron guardar tus propuestas.')
    } finally {
      setSubmitting(false)
    }
  }

  const otherSongs = songs.filter((s) => !s.isOwn)
  const pct = Math.round((progress.proposalsDoneCount / progress.totalMembers) * 100)

  return (
    <div className="stack-lg">
      {/* Progress card */}
      <section className="sheet stack-sm">
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <div>
            <h3>Fase 1 · Recogida de propuestas</h3>
            <p style={{ fontSize: '0.88rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
              Cada miembro añade {quota} {quota === 1 ? 'canción' : 'canciones'}. Cuando los{' '}
              {progress.totalMembers} completen su cupo ({progress.totalExpectedSongs} temas), se abrirá
              automáticamente la votación ciega.
            </p>
          </div>
          <span className="badge badge-accent mono">
            {progress.proposalsDoneCount}/{progress.totalMembers} miembros
          </span>
        </div>

        <div className="progress-track" aria-hidden="true">
          <div className={`progress-fill ${pct === 100 ? 'complete' : ''}`} style={{ width: `${pct}%` }} />
        </div>

        <div className="row-wrap" style={{ marginTop: '0.2rem' }}>
          {members.map((m) => (
            <span
              key={m.id}
              className={`badge ${m.proposalsSubmitted ? 'badge-success' : 'badge-neutral'}`}
            >
              {m.proposalsSubmitted && <CheckCircle2 size={12} />}
              {m.name}
            </span>
          ))}
        </div>
      </section>

      {/* Locked confirmation OR editable proposals form */}
      {viewer.proposalsSubmitted && !isEditing ? (
        <section className="sheet stack-md">
          <div className="alert alert-success">
            <Lock size={18} />
            <div>
              <strong>Tus {quota} propuestas están guardadas y bloqueadas.</strong>
              <p style={{ marginTop: 3, fontSize: '0.86rem' }}>
                Esperando a que el resto de la banda complete su cupo ({progress.totalMembers - progress.proposalsDoneCount}{' '}
                pendiente{progress.totalMembers - progress.proposalsDoneCount === 1 ? '' : 's'}).
              </p>
            </div>
          </div>

          <div className="stack-sm">
            {viewer.myProposals.map((song, idx) => (
              <div key={song.id || idx} className="ranked-row">
                <div className="rank-pill">
                  <span className="rank-pos">#{idx + 1}</span>
                </div>
                <div className="song-info">
                  <div className="song-title">{song.title}</div>
                  {song.artist && <div className="song-artist">{song.artist}</div>}
                  {song.note && <div className="song-note">{song.note}</div>}
                </div>
                <span className="badge badge-neutral">Tu propuesta</span>
              </div>
            ))}
          </div>

          <div className="row-wrap">
            <button
              id="unlock-edit-proposals-btn"
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => setIsEditing(true)}
            >
              <Edit3 size={14} />
              Desbloquear y editar mis propuestas
            </button>
          </div>
        </section>
      ) : (
        <section className="sheet">
          <div className="sheet-header">
            <div>
              <h2>Tus {quota} propuestas musicales</h2>
              <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.2rem' }}>
                Recuerda: en la siguiente fase <strong>no podrás votar tus propias canciones</strong>;
                solo las votarán tus compañeros.
              </p>
            </div>
            {poll.isDemo && quota === 2 && (
              <button
                id="demo-fill-proposals-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setSlots(DEMO_SOFIA_PROPOSALS)}
              >
                <Sparkles size={14} />
                Rellenar propuestas de ejemplo
              </button>
            )}
          </div>

          <form onSubmit={handleSubmit} className="stack-md">
            {slots.map((slot, idx) => (
              <div key={idx} className="proposal-slot-card">
                <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                  <span style={{ fontWeight: 700, fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                    <Music2 size={15} style={{ color: 'var(--accent)' }} />
                    Propuesta #{idx + 1} de {quota}
                  </span>
                  <span className="badge badge-neutral">Autoría: {viewer.memberName}</span>
                </div>

                <div className="proposal-inputs-grid">
                  <div className="field">
                    <label htmlFor={`prop-title-${idx}`}>Título de la canción *</label>
                    <input
                      id={`prop-title-${idx}`}
                      type="text"
                      className="input"
                      placeholder="Ej. Dreams"
                      value={slot.title}
                      onChange={(e) => updateSlot(idx, 'title', e.target.value)}
                      required
                      maxLength={120}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor={`prop-artist-${idx}`}>Artista / Grupo (opcional)</label>
                    <input
                      id={`prop-artist-${idx}`}
                      type="text"
                      className="input"
                      placeholder="Ej. Fleetwood Mac"
                      value={slot.artist}
                      onChange={(e) => updateSlot(idx, 'artist', e.target.value)}
                      maxLength={100}
                    />
                  </div>
                </div>

                <div className="field" style={{ marginTop: '0.6rem' }}>
                  <label htmlFor={`prop-note-${idx}`}>Nota o comentario (opcional)</label>
                  <input
                    id={`prop-note-${idx}`}
                    type="text"
                    className="input input-sm"
                    placeholder="Ej. Versión acústica o tono en La menor"
                    value={slot.note}
                    onChange={(e) => updateSlot(idx, 'note', e.target.value)}
                    maxLength={240}
                  />
                </div>
              </div>
            ))}

            {error && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={18} />
                <span>{error}</span>
              </div>
            )}

            <div className="sticky-submit-bar">
              <span style={{ fontSize: '0.88rem' }}>
                Enviarás <strong>{quota}</strong> canciones como <strong>{viewer.memberName}</strong>
              </span>
              <div className="row-wrap">
                {viewer.proposalsSubmitted && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setIsEditing(false)}
                  >
                    Cancelar
                  </button>
                )}
                <button
                  id="submit-proposals-btn"
                  type="submit"
                  className="btn btn-primary"
                  disabled={submitting}
                >
                  {submitting ? 'Guardando...' : 'Confirmar y enviar propuestas'}
                </button>
              </div>
            </div>
          </form>
        </section>
      )}

      {/* Already proposed songs (anonymized to prevent duplicates without biasing authorship) */}
      {otherSongs.length > 0 && (
        <section className="sheet-inset stack-sm">
          <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
            <h3 style={{ fontSize: '0.94rem' }}>
              Canciones ya propuestas por otros miembros ({otherSongs.length})
            </h3>
            <span className="field-hint">Autoría oculta hasta el final</span>
          </div>
          <div className="row-wrap">
            {otherSongs.map((s) => (
              <span key={s.id} className="badge badge-neutral" style={{ background: 'var(--bg-sheet)', border: '1px solid var(--border-subtle)', padding: '0.35rem 0.7rem' }}>
                <strong>{s.title}</strong>
                {s.artist ? ` · ${s.artist}` : ''}
              </span>
            ))}
          </div>
        </section>
      )}
    </div>
  )
}
