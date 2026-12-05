import { ArrowRight, CheckCircle2, Clock, Play, Scale, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { api, saveDemoHint } from '../api.js'
import CreatePollForm from './CreatePollForm.jsx'

const STATUS_LABELS = {
  proposals: { label: 'Propuestas', cls: 'badge-neutral' },
  voting: { label: 'Votación ciega', cls: 'badge-accent' },
  tiebreak_pending: { label: 'Empate detectado', cls: 'badge-warning' },
  tiebreak: { label: 'En desempate', cls: 'badge-warning' },
  completed: { label: 'Finalizada', cls: 'badge-success' },
}

export default function HomeView({ onOpenPoll, onOpenResults }) {
  const [demos, setDemos] = useState([])
  const [recentPolls, setRecentPolls] = useState([])
  const [launchingDemo, setLaunchingDemo] = useState(null)
  const [demoError, setDemoError] = useState('')

  useEffect(() => {
    api.listDemos().then((r) => setDemos(r.scenarios || [])).catch(() => {})
    api.listPolls().then((r) => setRecentPolls(r.polls || [])).catch(() => {})
  }, [])

  async function handleLaunchDemo(scenarioId) {
    setDemoError('')
    setLaunchingDemo(scenarioId)
    try {
      const created = await api.createDemo(scenarioId)
      saveDemoHint(created.slug, {
        scenario: created.scenario,
        suggestedMemberId: created.suggestedMemberId,
        suggestedSofiasTieRanking: created.suggestedSofiasTieRanking,
      })
      if (scenarioId === 'completed-audit') {
        onOpenResults(created.slug)
      } else {
        onOpenPoll(created.slug)
      }
    } catch (err) {
      setDemoError(err.message || 'No se pudo iniciar la simulación.')
    } finally {
      setLaunchingDemo(null)
    }
  }

  return (
    <div className="container">
      <section className="hero-section">
        <p className="hero-kicker">Repertorio sin hojas de cálculo</p>
        <h1>Propuestas, voto ciego y auditoría limpia para tu banda.</h1>
        <p className="hero-lead">
          Cada integrante añade su cupo de canciones y ordena las propuestas de los demás sin poder
          votarse a sí mismo. Nadie ve puntuaciones parciales hasta que votan todos; si hay empate en
          el corte, se lanza un desempate ciego y al final se abre el desglose completo de «quién votó qué».
        </p>
        <div className="hero-steps" aria-label="Fases del proceso">
          <span className="hero-step-chip">
            <span className="hero-step-dot avatar-0">1</span>
            Propuestas por miembro
          </span>
          <span className="hero-step-chip">
            <span className="hero-step-dot avatar-1">2</span>
            Votación ciega sin autovoto
          </span>
          <span className="hero-step-chip">
            <span className="hero-step-dot avatar-3">3</span>
            Desempate automático
          </span>
          <span className="hero-step-chip">
            <span className="hero-step-dot avatar-2">4</span>
            Matriz «Quién votó qué»
          </span>
        </div>
      </section>

      <div className="home-grid">
        <CreatePollForm onCreated={(slug) => onOpenPoll(slug)} />

        <aside className="stack-lg">
          {/* Interactive Demo Launcher */}
          <section className="sheet">
            <div className="sheet-header" style={{ marginBottom: '0.9rem' }}>
              <div>
                <h2>Modo prueba y simulación</h2>
                <p style={{ color: 'var(--ink-secondary)', fontSize: '0.88rem', marginTop: '0.2rem' }}>
                  Prueba el flujo completo con una banda de 5 miembros sin rellenar datos manualmente.
                </p>
              </div>
            </div>

            {demoError && (
              <div className="alert alert-error" style={{ marginBottom: '0.85rem' }}>
                <span>{demoError}</span>
              </div>
            )}

            <div className="stack-sm">
              {demos.map((demo, idx) => {
                const badgeCls =
                  idx === 0 ? 'badge-coral' : idx === 1 ? 'badge-success' : 'badge-accent'
                return (
                  <div key={demo.id} className="demo-card">
                    <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                      <span className={`badge ${badgeCls}`}>{demo.badge}</span>
                    </div>
                    <div className="demo-card-title">{demo.title}</div>
                    <div style={{ fontSize: '0.8rem', fontWeight: 600, color: 'var(--ink-muted)' }}>
                      {demo.subtitle}
                    </div>
                    <p className="demo-card-desc">{demo.description}</p>
                    <div style={{ marginTop: '0.25rem' }}>
                      <button
                        id={`launch-demo-${demo.id}`}
                        type="button"
                        className={`btn btn-sm ${idx === 0 ? 'btn-primary' : 'btn-secondary'}`}
                        disabled={launchingDemo !== null}
                        onClick={() => handleLaunchDemo(demo.id)}
                      >
                        <Play size={14} />
                        {launchingDemo === demo.id ? 'Preparando simulación...' : 'Abrir simulación'}
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          </section>

          {/* How it guarantees fairness */}
          <section className="sheet-inset stack-sm">
            <h3 style={{ fontSize: '0.95rem' }}>Garantías del proceso</h3>
            <div style={{ display: 'flex', gap: '0.6rem', fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
              <ShieldCheck size={17} style={{ flexShrink: 0, color: 'var(--accent)', marginTop: 2 }} />
              <span>
                <strong>Voto ciego real en servidor:</strong> el servidor bloquea puntuaciones y votos
                ajenos hasta recibir el 100% de las papeletas.
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
              <Scale size={17} style={{ flexShrink: 0, color: 'var(--accent)', marginTop: 2 }} />
              <span>
                <strong>Desempate justo en el corte:</strong> respeta la restricción de no votar temas
                propios también en la segunda vuelta.
              </span>
            </div>
            <div style={{ display: 'flex', gap: '0.6rem', fontSize: '0.85rem', color: 'var(--ink-secondary)' }}>
              <CheckCircle2 size={17} style={{ flexShrink: 0, color: 'var(--success)', marginTop: 2 }} />
              <span>
                <strong>Auditoría «quién votó qué»:</strong> tabla verificable suma a suma al terminar,
                exportable a WhatsApp o CSV.
              </span>
            </div>
          </section>

          {/* Recent persisted polls */}
          {recentPolls.length > 0 && (
            <section className="sheet">
              <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.85rem' }}>
                <h3>Votaciones guardadas</h3>
                <span className="badge badge-neutral mono">{recentPolls.length}</span>
              </div>
              <div className="stack-sm">
                {recentPolls.slice(0, 6).map((p) => {
                  const st = STATUS_LABELS[p.status] || STATUS_LABELS.proposals
                  return (
                    <button
                      key={p.id}
                      type="button"
                      className="recent-poll-row"
                      onClick={() => (p.status === 'completed' ? onOpenResults(p.slug) : onOpenPoll(p.slug))}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--ink-primary)' }}>
                          {p.title}
                        </div>
                        <div style={{ fontSize: '0.78rem', color: 'var(--ink-muted)', marginTop: 2 }}>
                          {p.memberCount} miembros · {p.memberCount * p.proposalsPerMember} temas · corte{' '}
                          {p.winnersCount}
                        </div>
                      </div>
                      <div className="row-wrap" style={{ flexShrink: 0 }}>
                        <span className={`badge ${st.cls}`}>
                          <Clock size={12} />
                          {st.label}
                        </span>
                        <ArrowRight size={15} style={{ color: 'var(--ink-muted)' }} />
                      </div>
                    </button>
                  )
                })}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
