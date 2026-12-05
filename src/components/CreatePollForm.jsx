import { AlertCircle, Plus, Trash2, Users } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api.js'

const DEFAULT_MEMBERS = [
  'Laura (Bajo)',
  'Carlos (Guitarra)',
  'Elena (Voz)',
  'David (Batería)',
  'Sofía (Teclado)',
]

export default function CreatePollForm({ onCreated }) {
  const [title, setTitle] = useState('Repertorio Ensayo')
  const [description, setDescription] = useState('')
  const [members, setMembers] = useState(DEFAULT_MEMBERS)
  const [proposalsPerMember, setProposalsPerMember] = useState(2)
  const [winnersCount, setWinnersCount] = useState(4)
  const [submitting, setSubmitting] = useState(false)
  const [error, setError] = useState('')

  const memberCount = members.length
  const parsedProposals = Math.max(1, Math.min(10, Number(proposalsPerMember) || 1))
  const totalSongs = memberCount * parsedProposals
  const autoRankCount = Math.max(1, (memberCount - 1) * parsedProposals)
  const maxWinners = Math.max(1, totalSongs - 1)

  function handleMemberCountChange(nextCount) {
    const clamped = Math.max(2, Math.min(25, Number(nextCount) || 2))
    let updated = [...members]
    if (clamped > updated.length) {
      while (updated.length < clamped) {
        updated.push(`Miembro ${updated.length + 1}`)
      }
    } else if (clamped < updated.length) {
      updated = updated.slice(0, clamped)
    }
    setMembers(updated)

    const nextMaxWin = Math.max(1, clamped * parsedProposals - 1)
    if (Number(winnersCount) > nextMaxWin) setWinnersCount(nextMaxWin)
  }

  function handleProposalsChange(val) {
    if (val === '') {
      setProposalsPerMember('')
      return
    }
    const p = Math.max(1, Math.min(10, Number(val) || 1))
    setProposalsPerMember(p)
    const nextMaxWin = Math.max(1, memberCount * p - 1)
    if (Number(winnersCount) > nextMaxWin) setWinnersCount(nextMaxWin)
  }

  function updateMemberName(idx, value) {
    setMembers((prev) => prev.map((m, i) => (i === idx ? value : m)))
  }

  function addMember() {
    if (members.length >= 25) return
    handleMemberCountChange(members.length + 1)
  }

  function removeMember(idx) {
    if (members.length <= 2) return
    const next = members.filter((_, i) => i !== idx)
    setMembers(next)
    const nextMaxWin = Math.max(1, next.length * parsedProposals - 1)
    if (Number(winnersCount) > nextMaxWin) setWinnersCount(nextMaxWin)
  }

  async function handleSubmit(e) {
    e.preventDefault()
    setError('')
    setSubmitting(true)
    try {
      const cleanedMembers = members.map((m) => m.trim())
      const created = await api.createPoll({
        title: title.trim(),
        description: description.trim(),
        members: cleanedMembers,
        proposalsPerMember: parsedProposals,
        rankCount: autoRankCount,
        winnersCount: Number(winnersCount),
      })
      onCreated(created.poll.slug)
    } catch (err) {
      setError(err.message || 'No se pudo crear la votación.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section id="crear-votacion" className="sheet">
      <div className="sheet-header">
        <div>
          <h2>Configurar nueva votación</h2>
          <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.25rem' }}>
            Define las reglas del ensayo y genera al instante un enlace compartible para toda la banda.
          </p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="stack-md">
        <div className="field">
          <label htmlFor="poll-title-input">Nombre de la votación</label>
          <input
            id="poll-title-input"
            type="text"
            className="input"
            placeholder="Ej. Repertorio Ensayo · Nuevas Versiones"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            required
            maxLength={100}
          />
        </div>

        <div className="field">
          <label htmlFor="poll-desc-input">Nota o criterio de selección (opcional)</label>
          <input
            id="poll-desc-input"
            type="text"
            className="input"
            placeholder="Ej. Temas bailables de menos de 4 minutos para el concierto de junio"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            maxLength={400}
          />
        </div>

        <div className="config-numbers-grid">
          <div className="field">
            <label htmlFor="poll-proposals-input">Propuestas por miembro</label>
            <input
              id="poll-proposals-input"
              type="number"
              min={1}
              max={10}
              className="input mono"
              value={proposalsPerMember}
              onChange={(e) => handleProposalsChange(e.target.value)}
              required
            />
            <span className="field-hint">
              Total: {totalSongs} canciones ({autoRankCount} a rankear por persona, sin las propias)
            </span>
          </div>

          <div className="field">
            <label htmlFor="poll-winners-input">Canciones seleccionadas</label>
            <input
              id="poll-winners-input"
              type="number"
              min={1}
              max={maxWinners}
              className="input mono"
              value={winnersCount}
              onChange={(e) =>
                setWinnersCount(
                  e.target.value === ''
                    ? ''
                    : Math.max(1, Math.min(maxWinners, Number(e.target.value) || 1))
                )
              }
              required
            />
            <span className="field-hint">Cuántas canciones pasan el corte final</span>
          </div>
        </div>

        {/* Live math summary */}
        <div className="math-summary" aria-label="Resumen de reglas matemáticas">
          <div className="math-stat">
            <span className="math-stat-val">{totalSongs}</span>
            <span className="math-stat-lbl">
              Propuestas ({memberCount}×{parsedProposals})
            </span>
          </div>
          <div className="math-stat">
            <span className="math-stat-val">{autoRankCount}</span>
            <span className="math-stat-lbl">A rankear (sin propias)</span>
          </div>
          <div className="math-stat">
            <span className="math-stat-val">{autoRankCount} → 1</span>
            <span className="math-stat-lbl">Escala de puntos</span>
          </div>
          <div className="math-stat">
            <span className="math-stat-val">Top {winnersCount || 1}</span>
            <span className="math-stat-lbl">Pasan el corte</span>
          </div>
        </div>

        {/* Members editor */}
        <div className="field">
          <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <Users size={15} />
              Miembros de la banda ({memberCount})
            </label>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => handleMemberCountChange(memberCount - 1)}
                disabled={memberCount <= 2}
              >
                −1
              </button>
              <button
                id="add-member-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={addMember}
                disabled={memberCount >= 25}
              >
                <Plus size={14} />
                Añadir miembro
              </button>
            </div>
          </div>

          <div className="members-editor-list" style={{ marginTop: '0.35rem' }}>
            {members.map((name, idx) => (
              <div key={idx} className="member-input-row">
                <span className="member-idx">#{idx + 1}</span>
                <input
                  id={`member-name-${idx}`}
                  type="text"
                  className="input input-sm"
                  placeholder={`Nombre miembro ${idx + 1}`}
                  value={name}
                  onChange={(e) => updateMemberName(idx, e.target.value)}
                  required
                  maxLength={48}
                />
                {members.length > 2 && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-icon"
                    onClick={() => removeMember(idx)}
                    aria-label={`Eliminar miembro ${idx + 1}`}
                    title="Eliminar miembro"
                  >
                    <Trash2 size={15} />
                  </button>
                )}
              </div>
            ))}
          </div>
          <span className="field-hint">
            Sin cuentas ni contraseñas: cada integrante elegirá su nombre y ordenará automáticamente
            todas las propuestas de sus compañeros.
          </span>
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            <AlertCircle size={18} />
            <span>{error}</span>
          </div>
        )}

        <button
          id="create-poll-submit-btn"
          type="submit"
          className="btn btn-primary"
          disabled={submitting}
        >
          {submitting ? 'Creando votación...' : 'Crear votación y generar enlace'}
        </button>
      </form>
    </section>
  )
}
