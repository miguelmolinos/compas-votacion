import { Check, ChevronRight, Home, Plus } from 'lucide-react'

const BASE_STEPS = [
  { key: 'setup', label: 'Configuración' },
  { key: 'proposals', label: 'Propuestas' },
  { key: 'voting', label: 'Votación ciega' },
  { key: 'tiebreak', label: 'Desempate' },
  { key: 'completed', label: 'Resultados y auditoría' },
]

function getStepState(stepKey, pollStatus, hasTiebreak) {
  const order = {
    setup: 0,
    proposals: 1,
    voting: 2,
    tiebreak_pending: 3,
    tiebreak: 3,
    completed: 4,
  }
  const currentIdx = order[pollStatus] ?? 0
  const stepIdx = order[stepKey] ?? 0

  if (stepKey === 'setup') return 'done'
  if (stepKey === 'tiebreak' && !hasTiebreak && pollStatus !== 'tiebreak_pending' && pollStatus !== 'tiebreak') {
    return 'hidden'
  }
  if (stepIdx < currentIdx) return 'done'
  if (stepIdx === currentIdx) return 'active'
  return 'upcoming'
}

export default function Header({ poll, hasTiebreak, onNavigateHome }) {
  const steps = poll
    ? BASE_STEPS.filter((s) => getStepState(s.key, poll.status, hasTiebreak) !== 'hidden')
    : []

  return (
    <>
      <header className="site-header">
        <div className="container header-inner">
          <button
            id="brand-home-btn"
            type="button"
            className="brand-btn"
            onClick={onNavigateHome}
          >
            <span className="brand-mark" aria-hidden="true">
              <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                <circle cx="12" cy="12" r="8.5" stroke="#FFFFFF" strokeWidth="2.3" />
                <circle cx="12" cy="12" r="3" fill="#FF7A59" />
              </svg>
            </span>
            <span className="brand-text">
              <span className="brand-name">Compás</span>
              <span className="brand-sub">Votación de repertorio para bandas</span>
            </span>
          </button>

          <div className="header-actions">
            {poll && (
              <button
                id="header-new-poll-btn"
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={onNavigateHome}
              >
                <Plus size={15} />
                Nueva votación
              </button>
            )}
            {!poll && (
              <a href="#crear-votacion" className="btn btn-primary btn-sm">
                <Plus size={15} />
                Crear votación
              </a>
            )}
          </div>
        </div>
      </header>

      {poll && (
        <nav className="stepper-bar" aria-label="Progreso de la votación">
          <div className="container">
            <div className="stepper-list">
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={onNavigateHome}
                aria-label="Volver al inicio"
                style={{ padding: '0.25rem 0.5rem', minHeight: 30 }}
              >
                <Home size={14} />
              </button>
              {steps.map((step, idx) => {
                const state = getStepState(step.key, poll.status, hasTiebreak)
                const isTie = step.key === 'tiebreak'
                return (
                  <span key={step.key} style={{ display: 'inline-flex', alignItems: 'center', gap: '0.45rem' }}>
                    {idx > 0 && <ChevronRight size={14} className="step-sep" aria-hidden="true" />}
                    <span
                      className={`step-item ${state} ${isTie ? 'tiebreak' : ''}`}
                      aria-current={state === 'active' ? 'step' : undefined}
                    >
                      <span className="step-num">
                        {state === 'done' ? <Check size={12} strokeWidth={3} /> : idx + 1}
                      </span>
                      {step.label}
                    </span>
                  </span>
                )
              })}
            </div>
          </div>
        </nav>
      )}
    </>
  )
}
