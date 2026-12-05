import { AlertCircle, CheckCircle2, KeyRound, Lock, LogOut, ShieldAlert, UserCheck } from 'lucide-react'
import { useState } from 'react'
import { api } from '../api.js'

export default function MemberGate({
  poll,
  members,
  tiebreak,
  viewer,
  session,
  onIdentified,
  onClearIdentity,
}) {
  const [pendingMember, setPendingMember] = useState(null)
  const [editCodeInput, setEditCodeInput] = useState('')
  const [needsCode, setNeedsCode] = useState(false)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  function getMemberStatusBadge(member) {
    if (poll.status === 'proposals') {
      return member.proposalsSubmitted
        ? { label: 'Propuestas enviadas', cls: 'badge-success' }
        : { label: 'Pendiente de proponer', cls: 'badge-neutral' }
    }
    if (poll.status === 'voting') {
      return member.voteSubmitted
        ? { label: 'Voto enviado', cls: 'badge-success' }
        : { label: 'Pendiente de votar', cls: 'badge-accent' }
    }
    if ((poll.status === 'tiebreak' || poll.status === 'tiebreak_pending') && tiebreak) {
      const mp = tiebreak.memberProgress?.find((m) => m.memberId === member.id)
      if (mp?.exempt) return { label: 'Exento (autor)', cls: 'badge-neutral' }
      if (mp?.submitted) return { label: 'Desempate votado', cls: 'badge-success' }
      return { label: 'Pendiente desempate', cls: 'badge-warning' }
    }
    return { label: 'Completado', cls: 'badge-success' }
  }

  async function confirmIdentity(member, codeOverride = '') {
    setError('')
    setLoading(true)
    try {
      const storedToken =
        session?.memberId === member.id ? session.sessionToken : undefined
      const res = await api.identify(poll.slug, {
        memberId: member.id,
        sessionToken: storedToken,
        editCode: codeOverride || undefined,
      })
      onIdentified(
        {
          memberId: res.memberId,
          memberName: res.memberName,
          sessionToken: res.sessionToken,
          editCode: res.editCode,
        },
        res.state
      )
      setPendingMember(null)
      setEditCodeInput('')
      setNeedsCode(false)
    } catch (err) {
      if (err.status === 403 && (err.data?.reason === 'locked' || err.data?.reason === 'invalid_code')) {
        setNeedsCode(true)
      }
      setError(err.message || 'No se pudo confirmar tu identidad.')
    } finally {
      setLoading(false)
    }
  }

  // If already identified, render the compact active identity bar (+ quick demo switcher if demo)
  if (viewer) {
    return (
      <div className="stack-sm">
        <div className="identity-bar">
          <div className="row-wrap">
            <UserCheck size={18} style={{ color: 'var(--accent)' }} />
            <span>
              Participando como <strong>{viewer.memberName}</strong>
            </span>
            {!poll.isDemo && viewer.editCode && (
              <span
                className="identity-code"
                title="Guarda este código por si necesitas editar tu envío desde otro dispositivo"
              >
                Código: {viewer.editCode}
              </span>
            )}
          </div>
          <button
            id="switch-member-btn"
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={onClearIdentity}
          >
            <LogOut size={14} />
            Cambiar miembro
          </button>
        </div>

        {poll.isDemo && (
          <div className="demo-ribbon" role="region" aria-label="Selector rápido de simulación">
            <div>
              <strong>Modo simulación:</strong> cambia de integrante con un clic para probar la votación ciega y el desempate.
            </div>
            <div className="demo-member-pills">
              {members.map((m) => {
                const st = getMemberStatusBadge(m)
                const isCurrent = m.id === viewer.memberId
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`member-pill-btn ${isCurrent ? 'active' : ''}`}
                    disabled={loading}
                    onClick={() => confirmIdentity(m)}
                  >
                    {m.name.split(' ')[0]}
                    {st.cls === 'badge-success' && <CheckCircle2 size={13} />}
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>
    )
  }

  return (
    <section className="sheet stack-md">
      <div>
        <h2>Identifícate para participar</h2>
        <p style={{ color: 'var(--ink-secondary)', fontSize: '0.92rem', marginTop: '0.25rem' }}>
          Selecciona tu nombre de la lista. No necesitas cuenta ni contraseña; tu envío quedará
          protegido contra cambios accidentales.
        </p>
      </div>

      <div className="member-grid">
        {members.map((member) => {
          const st = getMemberStatusBadge(member)
          const isLockedForOther =
            !poll.isDemo &&
            (member.proposalsSubmitted || member.voteSubmitted) &&
            session?.memberId !== member.id
          const initial = (member.name || '?').trim().charAt(0).toUpperCase()

          return (
            <button
              key={member.id}
              id={`select-member-${member.displayOrder}`}
              type="button"
              className="member-card-btn"
              onClick={() => {
                if (poll.isDemo) {
                  confirmIdentity(member)
                } else {
                  setPendingMember(member)
                  setNeedsCode(false)
                  setEditCodeInput('')
                  setError('')
                }
              }}
            >
              <div className="row-wrap" style={{ width: '100%', justifyContent: 'space-between' }}>
                <div className="row-wrap" style={{ gap: '0.55rem' }}>
                  <span className={`member-avatar avatar-${member.displayOrder % 5}`} aria-hidden="true">
                    {initial}
                  </span>
                  <span style={{ fontWeight: 700, fontSize: '0.96rem', color: 'var(--ink-primary)' }}>
                    {member.name}
                  </span>
                </div>
                {isLockedForOther && (
                  <Lock size={14} style={{ color: 'var(--ink-muted)' }} aria-label="Envío protegido" />
                )}
              </div>
              <span className={`badge ${st.cls}`}>{st.label}</span>
            </button>
          )
        })}
      </div>

      {/* Explicit identity confirmation modal */}
      {pendingMember && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="confirm-identity-title"
          onClick={() => !loading && setPendingMember(null)}
        >
          <div className="modal-card stack-md" onClick={(e) => e.stopPropagation()}>
            <div className="row-wrap" style={{ gap: '0.5rem' }}>
              <ShieldAlert size={20} style={{ color: 'var(--accent)' }} />
              <h3 id="confirm-identity-title">Confirma tu identidad</h3>
            </div>

            <p style={{ color: 'var(--ink-secondary)', fontSize: '0.92rem' }}>
              Vas a entrar como <strong>{pendingMember.name}</strong>. Asegúrate de elegir únicamente
              tu propio nombre para no suplantar ni alterar el envío de otro compañero de la banda.
            </p>

            {needsCode && (
              <div className="field">
                <label htmlFor="unlock-code-input" style={{ display: 'inline-flex', alignItems: 'center', gap: '0.35rem' }}>
                  <KeyRound size={15} />
                  Código personal de edición (4 caracteres)
                </label>
                <input
                  id="unlock-code-input"
                  type="text"
                  className="input mono"
                  placeholder="Ej. K7M2"
                  maxLength={6}
                  value={editCodeInput}
                  onChange={(e) => setEditCodeInput(e.target.value.toUpperCase())}
                  autoFocus
                />
                <span className="field-hint">
                  Este miembro ya registró su envío en otro dispositivo. Introduce el código personal que
                  apareció al confirmar su participación.
                </span>
              </div>
            )}

            {error && (
              <div className="alert alert-error" role="alert">
                <AlertCircle size={17} />
                <span>{error}</span>
              </div>
            )}

            <div className="row-wrap" style={{ justifyContent: 'flex-end' }}>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={loading}
                onClick={() => setPendingMember(null)}
              >
                Cancelar
              </button>
              <button
                id="confirm-identity-btn"
                type="button"
                className="btn btn-primary"
                disabled={loading || (needsCode && editCodeInput.trim().length < 4)}
                onClick={() => confirmIdentity(pendingMember, editCodeInput)}
              >
                {loading
                  ? 'Verificando...'
                  : needsCode
                    ? 'Desbloquear y entrar'
                    : `Sí, soy ${pendingMember.name}`}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  )
}
