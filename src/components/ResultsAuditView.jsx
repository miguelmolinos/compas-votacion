import {
  Check,
  CheckCircle2,
  ClipboardCheck,
  Download,
  ListMusic,
  Scale,
  Table2,
  Trophy,
  Users,
} from 'lucide-react'
import { useState } from 'react'
import ShareBar from './ShareBar.jsx'

export default function ResultsAuditView({ data }) {
  const { poll, members, audit } = data
  const [activeTab, setActiveTab] = useState('ranking')
  const [copiedSummary, setCopiedSummary] = useState(false)

  const hasTiebreaks = (audit.tiebreaks || []).length > 0

  function buildWhatsAppSummary() {
    const lines = [
      `🎸 *${poll.title}* — Resultados finales (Compás)`,
      `Participantes: ${poll.memberCount} · Corte: ${audit.winnersCount} canciones`,
      '',
      '✅ *CANCIONES SELECCIONADAS:*',
      ...audit.selectedSongs.map(
        (s) =>
          `${s.finalRank}. ${s.title}${s.artist ? ` (${s.artist})` : ''} — ${s.totalPoints} pts${
            s.decidedByTiebreak ? ' [Desempate]' : ''
          } · prop. ${s.proposedByName}`
      ),
      '',
      `🔍 Auditoría completa «quién votó qué»: ${window.location.origin}/r/${poll.slug}`,
    ]
    return lines.join('\n')
  }

  async function handleCopySummary() {
    const text = buildWhatsAppSummary()
    try {
      await navigator.clipboard.writeText(text)
      setCopiedSummary(true)
      setTimeout(() => setCopiedSummary(false), 2200)
    } catch {
      // Fallback
    }
  }

  function handleDownloadCsv() {
    const headers = [
      'Posicion',
      'Estado',
      'Cancion',
      'Artista',
      'Propuesta por',
      ...members.map((m) => `Voto ${m.name}`),
      'Total Puntos Ronda 1',
      'Desempate',
    ]

    const escapeCsv = (val) => `"${String(val ?? '').replace(/"/g, '""')}"`

    const rows = audit.finalRanking.map((song) => {
      const memberCells = song.breakdown.map((b) => {
        if (b.isOwn) return 'Propia (sin voto)'
        if (b.rank === null) return '0 pts (no rankeada)'
        return `#${b.rank} (${b.points} pts)`
      })
      const tbSummary =
        song.tiebreakScores.length > 0
          ? song.tiebreakScores.map((t) => `R${t.roundNumber}: ${t.points} pts`).join(' | ')
          : ''

      return [
        song.finalRank,
        song.selected ? 'SELECCIONADA' : 'Fuera de corte',
        song.title,
        song.artist,
        song.proposedByName,
        ...memberCells,
        song.totalPoints,
        tbSummary,
      ]
        .map(escapeCsv)
        .join(',')
    })

    const csv = '\uFEFF' + [headers.map(escapeCsv).join(','), ...rows].join('\n')
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = `auditoria-${poll.slug}.csv`
    a.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="container stack-lg">
      {/* Header summary */}
      <section className="stack-md">
        <div className="poll-banner" style={{ marginBottom: 0 }}>
          <div>
            <span className="badge badge-success" style={{ marginBottom: '0.5rem' }}>
              <CheckCircle2 size={13} />
              Votación completada · Transparencia total desbloqueada
            </span>
            <h1>{poll.title}</h1>
            <div className="poll-meta-strip">
              <span className="badge badge-neutral">
                {poll.memberCount} de {poll.memberCount} votos
              </span>
              <span className="badge badge-neutral">
                {audit.finalRanking.length} canciones propuestas
              </span>
              <span className="badge badge-success">
                {audit.winnersCount} seleccionadas para ensayar
              </span>
              {hasTiebreaks && (
                <span className="badge badge-warning">
                  <Scale size={12} />
                  {audit.tiebreaks.length}{' '}
                  {audit.tiebreaks.length === 1 ? 'desempate resuelto' : 'desempates resueltos'}
                </span>
              )}
            </div>
          </div>

          <div className="row-wrap">
            <button
              id="copy-whatsapp-summary-btn"
              type="button"
              className={`btn btn-sm ${copiedSummary ? 'btn-success' : 'btn-secondary'}`}
              onClick={handleCopySummary}
            >
              {copiedSummary ? <Check size={15} /> : <ClipboardCheck size={15} />}
              {copiedSummary ? 'Resumen copiado' : 'Copiar resumen'}
            </button>
            <button
              id="download-audit-csv-btn"
              type="button"
              className="btn btn-dark btn-sm"
              onClick={handleDownloadCsv}
            >
              <Download size={15} />
              Exportar CSV
            </button>
          </div>
        </div>

        <ShareBar slug={poll.slug} pollTitle={poll.title} mode="results" />
      </section>

      {/* Main tabbed transparency sheet */}
      <section className="sheet">
        <div className="tabs-bar" role="tablist" aria-label="Vistas de resultados y auditoría">
          <button
            id="tab-ranking"
            type="button"
            role="tab"
            aria-selected={activeTab === 'ranking'}
            className={`tab-btn ${activeTab === 'ranking' ? 'active' : ''}`}
            onClick={() => setActiveTab('ranking')}
          >
            <Trophy size={15} />
            Ranking final ({audit.winnersCount} elegidas)
          </button>

          <button
            id="tab-matrix"
            type="button"
            role="tab"
            aria-selected={activeTab === 'matrix'}
            className={`tab-btn ${activeTab === 'matrix' ? 'active' : ''}`}
            onClick={() => setActiveTab('matrix')}
          >
            <Table2 size={15} />
            Matriz «Quién votó qué»
          </button>

          <button
            id="tab-proposals"
            type="button"
            role="tab"
            aria-selected={activeTab === 'proposals'}
            className={`tab-btn ${activeTab === 'proposals' ? 'active' : ''}`}
            onClick={() => setActiveTab('proposals')}
          >
            <Users size={15} />
            Propuestas por miembro
          </button>

          {hasTiebreaks && (
            <button
              id="tab-tiebreaks"
              type="button"
              role="tab"
              aria-selected={activeTab === 'tiebreaks'}
              className={`tab-btn ${activeTab === 'tiebreaks' ? 'active' : ''}`}
              onClick={() => setActiveTab('tiebreaks')}
            >
              <Scale size={15} />
              Desempate ({audit.tiebreaks.length})
            </button>
          )}
        </div>

        {/* TAB 1: FINAL RANKING */}
        {activeTab === 'ranking' && (
          <div className="stack-sm">
            <div className="row-wrap" style={{ justifyContent: 'space-between', marginBottom: '0.35rem' }}>
              <h2>Repertorio seleccionado y clasificación general</h2>
              <span className="field-hint">
                Escala Ronda 1: #1 = {audit.rankCount} pts … #{audit.rankCount} = 1 pt
              </span>
            </div>

            {audit.finalRanking.map((song, idx) => {
              const showCutLineAfter = idx === audit.winnersCount - 1 && idx < audit.finalRanking.length - 1
              return (
                <div key={song.songId}>
                  <div className={`winner-card ${song.selected ? '' : 'out'}`}>
                    <div className="row-wrap" style={{ gap: '0.85rem', flex: 1, minWidth: 0 }}>
                      <div
                        className="rank-pill"
                        style={{
                          background: song.selected ? 'var(--success)' : 'var(--ink-muted)',
                        }}
                      >
                        <span className="rank-pos">#{song.finalRank}</span>
                        <span className="rank-pts">{song.totalPoints} pts</span>
                      </div>
                      <div className="song-info">
                        <div className="row-wrap" style={{ gap: '0.45rem' }}>
                          <span className="song-title">{song.title}</span>
                          {song.selected && <span className="badge badge-success">Seleccionada</span>}
                          {song.decidedByTiebreak && (
                            <span className="badge badge-warning">
                              <Scale size={11} />
                              Desempate:{' '}
                              {song.tiebreakScores.map((t) => `${t.points} pts`).join(' / ')}
                            </span>
                          )}
                        </div>
                        <div className="song-artist">
                          {song.artist ? `${song.artist} · ` : ''}
                          Propuesta por <strong>{song.proposedByName}</strong>
                        </div>
                        {song.note && <div className="song-note">{song.note}</div>}
                      </div>
                    </div>

                    <div style={{ textAlign: 'right', flexShrink: 0 }}>
                      <div className="mono" style={{ fontWeight: 700, fontSize: '1.05rem' }}>
                        {song.totalPoints} pts
                      </div>
                      <div className="sum-formula">
                        {song.breakdown
                          .filter((b) => !b.isOwn && b.points > 0)
                          .map((b) => b.points)
                          .join(' + ') || '0'}{' '}
                        ({song.votesReceived} votos)
                      </div>
                    </div>
                  </div>

                  {showCutLineAfter && (
                    <div className="cut-line-divider">
                      Línea de corte · {audit.winnersCount} canciones seleccionadas para la banda
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}

        {/* TAB 2: FULL TRANSPARENCY MATRIX ("QUIÉN VOTÓ QUÉ") */}
        {activeTab === 'matrix' && (
          <div className="stack-md">
            <div>
              <h2>Auditoría completa · Quién votó qué</h2>
              <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.2rem' }}>
                Cada celda muestra la posición y los puntos exactos asignados por cada integrante. Las
                celdas marcadas como <strong>Propia</strong> confirman que nadie pudo votar sus propias
                propuestas.
              </p>
            </div>

            <div className="matrix-wrap">
              <table className="audit-table">
                <thead>
                  <tr>
                    <th className="sticky-col">Canción (Autor)</th>
                    {members.map((m) => (
                      <th key={m.id}>{m.name}</th>
                    ))}
                    <th>Desglose suma</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.finalRanking.map((song, idx) => {
                    const isCutBoundary = idx === audit.winnersCount - 1
                    const nonZeroTerms = song.breakdown
                      .filter((b) => !b.isOwn)
                      .map((b) => b.points)
                    return (
                      <tr
                        key={song.songId}
                        className={`${song.selected ? 'row-selected' : ''} ${
                          isCutBoundary ? 'row-cut-border' : ''
                        }`}
                      >
                        <td className="sticky-col">
                          <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem' }}>
                            <span
                              className="mono"
                              style={{
                                fontWeight: 700,
                                color: song.selected ? 'var(--success)' : 'var(--ink-muted)',
                                minWidth: 24,
                              }}
                            >
                              #{song.finalRank}
                            </span>
                            <div>
                              <div style={{ fontWeight: 700, lineHeight: 1.2 }}>{song.title}</div>
                              <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                                {song.artist ? `${song.artist} · ` : ''}
                                {song.proposedByName}
                              </div>
                            </div>
                          </div>
                        </td>

                        {song.breakdown.map((cell) => (
                          <td key={cell.memberId}>
                            {cell.isOwn ? (
                              <span className="cell-own" title="Propuesta propia · No puede votarse">
                                Propia
                              </span>
                            ) : cell.rank !== null ? (
                              <span className={`cell-score ${cell.rank <= 2 ? 'top-pick' : ''}`}>
                                <strong>
                                  {cell.points} {cell.points === 1 ? 'pt' : 'pts'}
                                </strong>
                                <span>#{cell.rank}</span>
                              </span>
                            ) : (
                              <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                                0 pts
                              </span>
                            )}
                          </td>
                        ))}

                        <td className="sum-formula">
                          {nonZeroTerms.join(' + ')} = {song.totalPoints}
                        </td>

                        <td className="total-pts-cell">
                          {song.totalPoints} pts
                          {song.decidedByTiebreak && (
                            <div style={{ fontSize: '0.7rem', color: 'var(--warning)', fontWeight: 600 }}>
                              TB: {song.tiebreakScores.map((t) => `${t.points}p`).join('/')}
                            </div>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* TAB 3: PROPOSALS BY MEMBER */}
        {activeTab === 'proposals' && (
          <div className="stack-md">
            <div>
              <h2>Propuestas por miembro</h2>
              <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.2rem' }}>
                Autoría revelada de las {audit.finalRanking.length} canciones presentadas por la banda.
              </p>
            </div>

            <div className="proposals-audit-grid">
              {audit.proposalsByMember.map((group) => (
                <div key={group.memberId} className="sheet-inset stack-sm">
                  <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                    <h3 style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem' }}>
                      <ListMusic size={16} style={{ color: 'var(--accent)' }} />
                      {group.memberName}
                    </h3>
                    <span className="badge badge-neutral mono">
                      {group.songs.filter((s) => s.selected).length}/{group.songs.length} elegidas
                    </span>
                  </div>

                  <div className="stack-sm">
                    {group.songs.map((s) => (
                      <div
                        key={s.songId}
                        style={{
                          padding: '0.7rem 0.8rem',
                          borderRadius: 'var(--radius-sm)',
                          background: 'var(--bg-sheet)',
                          border: `1px solid ${s.selected ? 'var(--success-border)' : 'var(--border-subtle)'}`,
                        }}
                      >
                        <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                          <strong style={{ fontSize: '0.92rem' }}>{s.title}</strong>
                          <span className={`badge ${s.selected ? 'badge-success' : 'badge-neutral'} mono`}>
                            #{s.finalRank} · {s.totalPoints} pts
                          </span>
                        </div>
                        {s.artist && (
                          <div style={{ fontSize: '0.8rem', color: 'var(--ink-secondary)', marginTop: 2 }}>
                            {s.artist}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* TAB 4: TIEBREAK AUDIT */}
        {activeTab === 'tiebreaks' && hasTiebreaks && (
          <div className="stack-lg">
            <div>
              <h2>Auditoría de rondas de desempate</h2>
              <p style={{ color: 'var(--ink-secondary)', fontSize: '0.9rem', marginTop: '0.2rem' }}>
                Detalle exacto de cada votación de desempate, incluyendo los miembros exentos por
                autoría y el recuento que definió la línea de corte.
              </p>
            </div>

            {audit.tiebreaks.map((tb) => {
              const winnerSet = new Set(tb.resolvedWinnerIds || [])
              return (
                <div key={tb.id} className="stack-sm">
                  <div className="row-wrap" style={{ justifyContent: 'space-between' }}>
                    <h3>
                      Ronda de desempate #{tb.roundNumber} · {tb.slotsRemaining}{' '}
                      {tb.slotsRemaining === 1 ? 'plaza en juego' : 'plazas en juego'} (empate a{' '}
                      {tb.cutoffScore} pts)
                    </h3>
                    <span className="badge badge-warning">
                      {tb.resolutionMethod === 'draw' ? 'Resuelto por sorteo' : 'Votación ciega'}
                    </span>
                  </div>

                  <div className="matrix-wrap">
                    <table className="audit-table">
                      <thead>
                        <tr>
                          <th className="sticky-col">Canción empatada (Autor)</th>
                          {members.map((m) => (
                            <th key={m.id}>{m.name}</th>
                          ))}
                          <th style={{ textAlign: 'right' }}>Total desempate</th>
                        </tr>
                      </thead>
                      <tbody>
                        {tb.scoredSongs.map((song) => {
                          const won = winnerSet.has(song.songId)
                          return (
                            <tr key={song.songId} className={won ? 'row-selected' : ''}>
                              <td className="sticky-col">
                                <div className="row-wrap" style={{ gap: '0.45rem' }}>
                                  <strong>{song.title}</strong>
                                  {won && <span className="badge badge-success">Gana corte</span>}
                                </div>
                                <div style={{ fontSize: '0.75rem', color: 'var(--ink-muted)' }}>
                                  {song.artist ? `${song.artist} · ` : ''}
                                  {song.proposedByName}
                                </div>
                              </td>

                              {song.breakdown.map((cell) => (
                                <td key={cell.memberId}>
                                  {cell.isOwn ? (
                                    <span className="cell-own">Propia</span>
                                  ) : cell.exempt ? (
                                    <span className="cell-exempt">Exento (autor)</span>
                                  ) : cell.rank !== null ? (
                                    <span className={`cell-score ${cell.rank === 1 ? 'top-pick' : ''}`}>
                                      <strong>
                                        {cell.points} {cell.points === 1 ? 'pt' : 'pts'}
                                      </strong>
                                      <span>#{cell.rank}</span>
                                    </span>
                                  ) : (
                                    <span className="mono" style={{ color: 'var(--ink-muted)' }}>
                                      —
                                    </span>
                                  )}
                                </td>
                              ))}

                              <td className="total-pts-cell">{song.totalPoints} pts</td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
