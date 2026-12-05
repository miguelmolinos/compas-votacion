import { ArrowLeft, EyeOff, Lock, RefreshCw } from 'lucide-react'

export default function ResultsLocked({ lockedData, onGoToPoll, onRefresh }) {
  const { poll, progress, message, status } = lockedData
  const isProposals = status === 'proposals'
  const isTiebreak = status === 'tiebreak' || status === 'tiebreak_pending'
  const doneCount = isProposals ? progress?.proposalsDone : progress?.votesDone
  const total = progress?.totalMembers || poll?.memberCount || 1
  const pct = Math.round(((doneCount || 0) / total) * 100)

  return (
    <div className="container" style={{ maxWidth: 700 }}>
      <section className="sheet stack-md" style={{ textAlign: 'left' }}>
        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
          <span className="badge badge-warning">
            <Lock size={13} />
            Resultados bloqueados
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onRefresh}>
            <RefreshCw size={14} />
            Actualizar estado
          </button>
        </div>

        <div>
          <h1>{poll?.title || 'Resultados bloqueados'}</h1>
          <p style={{ color: 'var(--ink-secondary)', marginTop: '0.45rem' }}>
            {message ||
              'Los resultados finales solo se desbloquean cuando todos los miembros han completado su votación.'}
          </p>
        </div>

        <div className="sheet-inset stack-sm">
          <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
            <span style={{ fontWeight: 700, fontSize: '0.9rem', display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
              <EyeOff size={16} style={{ color: 'var(--accent)' }} />
              {isProposals
                ? 'Fase actual: Recogida de propuestas'
                : isTiebreak
                  ? 'Fase actual: Desempate en curso'
                  : 'Fase actual: Votación ciega'}
            </span>
            <span className="mono" style={{ fontWeight: 600 }}>
              {doneCount ?? 0}/{total}
            </span>
          </div>

          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${pct}%` }} />
          </div>

          {progress?.pendingMembers?.length > 0 && !isTiebreak && (
            <div style={{ fontSize: '0.84rem', color: 'var(--ink-secondary)', marginTop: '0.2rem' }}>
              Pendientes: <strong>{progress.pendingMembers.join(', ')}</strong>
            </div>
          )}
        </div>

        <div className="row-wrap">
          <button
            id="go-participate-from-locked-btn"
            type="button"
            className="btn btn-primary"
            onClick={onGoToPoll}
          >
            <ArrowLeft size={16} />
            Ir a participar en la votación
          </button>
        </div>
      </section>
    </div>
  )
}
