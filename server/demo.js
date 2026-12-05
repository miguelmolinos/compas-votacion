import { generateEditCode, generateId, generateSlug, runInTransaction } from './db.js'
import {
  computeMainRoundScores,
  computeTiebreakScores,
  detectCutLineTie,
  getTiebreakMemberEligibility,
} from './engine.js'

const DEMO_MEMBERS = [
  'Laura (Bajo)',
  'Carlos (Guitarra)',
  'Elena (Voz)',
  'David (Batería)',
  'Sofía (Teclado)',
]

// 2 proposals per member (10 total)
const DEMO_SONGS = [
  { memberIdx: 0, title: 'La Flaca', artist: 'Jarabe de Palo', note: 'Groove limpio para abrir bloque' },
  { memberIdx: 0, title: 'Seven Nation Army', artist: 'The White Stripes', note: 'Línea de bajo potente y directa' },
  { memberIdx: 1, title: 'Sultans of Swing', artist: 'Dire Straits', note: 'Lucimiento de guitarra y dinámica' },
  { memberIdx: 1, title: 'Bienvenidos', artist: 'Miguel Ríos', note: 'Clásico rock para directo' },
  { memberIdx: 2, title: 'Dreams', artist: 'Fleetwood Mac', note: 'Base hipnótica y armonías vocales' },
  { memberIdx: 2, title: 'A Quién Le Importa', artist: 'Alaska y Dinarama', note: 'Subidón asegurado para el público' },
  { memberIdx: 3, title: 'Everlong', artist: 'Foo Fighters', note: 'Energía máxima en batería' },
  { memberIdx: 3, title: 'De Música Ligera', artist: 'Soda Stereo', note: 'Himno que entra al primer ensayo' },
  { memberIdx: 4, title: 'Take On Me', artist: 'a-ha', note: 'Sinte protagonista y estribillo épico' },
  { memberIdx: 4, title: 'Cien Gaviotas', artist: 'Duncan Dhu', note: 'Medio tiempo muy agradecido' },
]

// Engineered Round 1 ballots (8 ranked each, strictly excluding own 2 proposals)
// Produces exact tie at 22 pts between S1 (Seven Nation Army) & S8 (Take On Me) for 4th spot!
const DEMO_ROUND1_RANKINGS = {
  0: [4, 6, 2, 8, 7, 5, 9, 3], // Laura (excl. 0,1)
  1: [6, 4, 1, 8, 7, 0, 5, 9], // Carlos (excl. 2,3)
  2: [2, 8, 6, 1, 0, 7, 9, 3], // Elena (excl. 4,5)
  3: [4, 2, 1, 8, 0, 5, 3, 9], // David (excl. 6,7)
  4: [4, 6, 2, 1, 7, 0, 5, 3], // Sofía (excl. 8,9)
}

export const DEMO_SCENARIOS = [
  {
    id: 'tiebreak-ready',
    title: 'Simulación con empate (falta 1 voto)',
    subtitle: '5 miembros · 2 propuestas · ranking de 8 · corte de 4',
    description:
      '4 de 5 miembros ya votaron en ciego. Entra como Sofía (Teclado), vota sin tus canciones propias y comprueba cómo salta automáticamente el empate en el 4º puesto y se abre el desempate ciego.',
    badge: 'Recomendado para probar todo el flujo',
  },
  {
    id: 'completed-audit',
    title: 'Votación completada con desempate resuelto',
    subtitle: 'Resultados desbloqueados + matriz "Quién votó qué"',
    description:
      'Explora directamente el enlace final de resultados tras una ronda principal y una segunda votación de desempate resuelta, con desglose completo de puntos y auditoría transparente.',
    badge: 'Ver resultados y auditoría',
  },
  {
    id: 'proposals-live',
    title: 'Fase de propuestas (4/5 miembros listos)',
    subtitle: 'Añade las últimas 2 canciones y pasa a votación ciega',
    description:
      'Cuatro miembros ya enviaron sus propuestas. Entra como Sofía para añadir tus 2 canciones (con detección de duplicados) y desbloquear automáticamente la fase de votación.',
    badge: 'Probar propuestas',
  },
]

export function createDemoPoll(db, scenario = 'tiebreak-ready') {
  const now = new Date().toISOString()

  const titles = {
    'tiebreak-ready': 'Repertorio Ensayo · Demo Empate',
    'completed-audit': 'Nuevas Versiones · Demo Completa',
    'proposals-live': 'Setlist Verano · Demo Propuestas',
  }

  const pollTitle = titles[scenario] || titles['tiebreak-ready']
  const pollId = generateId('poll')
  const slug = generateSlug(pollTitle)

  return runInTransaction(db, () => {
    const initialStatus =
      scenario === 'proposals-live'
        ? 'proposals'
        : scenario === 'completed-audit'
          ? 'completed'
          : 'voting'

    db.prepare(
      `INSERT INTO polls (
        id, slug, title, description, member_count, proposals_per_member,
        rank_count, winners_count, status, is_demo, created_at, completed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
    ).run(
      pollId,
      slug,
      pollTitle,
      'Votación de ejemplo con 5 miembros, 2 propuestas por persona, ranking de 8 temas y 4 canciones seleccionadas para el repertorio.',
      5,
      2,
      8,
      4,
      initialStatus,
      now,
      initialStatus === 'completed' ? now : null
    )

    const memberIds = []
    const insertMember = db.prepare(
      `INSERT INTO members (
        id, poll_id, name, display_order, edit_code, session_token,
        proposals_submitted, proposals_submitted_at, vote_submitted, vote_submitted_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )

    DEMO_MEMBERS.forEach((name, idx) => {
      const mId = generateId('mem')
      memberIds.push(mId)
      const proposalsDone = scenario === 'proposals-live' ? idx < 4 : true
      const voteDone =
        scenario === 'completed-audit' ? true : scenario === 'tiebreak-ready' ? idx < 4 : false

      insertMember.run(
        mId,
        pollId,
        name,
        idx,
        generateEditCode(),
        null,
        proposalsDone ? 1 : 0,
        proposalsDone ? now : null,
        voteDone ? 1 : 0,
        voteDone ? now : null
      )
    })

    const songIds = []
    const insertSong = db.prepare(
      `INSERT INTO songs (id, poll_id, proposed_by_member_id, title, artist, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    )

    DEMO_SONGS.forEach((s) => {
      if (scenario === 'proposals-live' && s.memberIdx === 4) {
        songIds.push(null)
        return
      }
      const sId = generateId('song')
      songIds.push(sId)
      insertSong.run(sId, pollId, memberIds[s.memberIdx], s.title, s.artist, s.note, now)
    })

    if (scenario === 'tiebreak-ready' || scenario === 'completed-audit') {
      const insertBallot = db.prepare(
        `INSERT INTO ballots (id, poll_id, member_id, song_id, rank_position, points, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )

      const voterIndices = scenario === 'completed-audit' ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]
      for (const mIdx of voterIndices) {
        const ranking = DEMO_ROUND1_RANKINGS[mIdx]
        ranking.forEach((songIdx, pos) => {
          insertBallot.run(
            generateId('bal'),
            pollId,
            memberIds[mIdx],
            songIds[songIdx],
            pos + 1,
            8 - pos,
            now
          )
        })
      }
    }

    if (scenario === 'completed-audit') {
      const membersRows = db
        .prepare('SELECT * FROM members WHERE poll_id = ? ORDER BY display_order ASC')
        .all(pollId)
      const songsRows = db.prepare('SELECT * FROM songs WHERE poll_id = ?').all(pollId)
      const ballotsRows = db.prepare('SELECT * FROM ballots WHERE poll_id = ?').all(pollId)

      const mainScored = computeMainRoundScores({
        songs: songsRows,
        members: membersRows,
        ballots: ballotsRows,
        rankCount: 8,
      })
      const tieCheck = detectCutLineTie({ scoredSongs: mainScored, winnersCount: 4 })

      if (tieCheck.hasTie) {
        const roundId = generateId('tb')
        const eligibility = getTiebreakMemberEligibility({
          members: membersRows,
          tiedSongIds: tieCheck.tiedSongIds,
          songs: songsRows,
        })

        // S1 (Seven Nation Army) vs S8 (Take On Me)
        const s1Id = songIds[1]
        const s8Id = songIds[8]
        const tbVotes = {
          [memberIds[1]]: [s1Id, s8Id], // Carlos -> Seven Nation Army #1
          [memberIds[2]]: [s8Id, s1Id], // Elena -> Take On Me #1
          [memberIds[3]]: [s1Id, s8Id], // David -> Seven Nation Army #1
        }

        const insertTbBallot = db.prepare(
          `INSERT INTO tiebreak_ballots (
            id, tiebreak_round_id, poll_id, member_id, song_id, rank_position, points, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        const insertTbSub = db.prepare(
          `INSERT INTO tiebreak_submissions (tiebreak_round_id, member_id, status, submitted_at)
           VALUES (?, ?, ?, ?)`
        )

        db.prepare(
          `INSERT INTO tiebreak_rounds (
            id, poll_id, round_number, status, slots_remaining, cutoff_score,
            locked_in_song_ids, tied_song_ids, resolved_winner_ids, resolution_method,
            created_at, started_at, completed_at
          ) VALUES (?, ?, 1, 'completed', ?, ?, ?, ?, ?, 'vote', ?, ?, ?)`
        ).run(
          roundId,
          pollId,
          tieCheck.slotsRemaining,
          tieCheck.cutoffScore,
          JSON.stringify(tieCheck.lockedInSongIds),
          JSON.stringify(tieCheck.tiedSongIds),
          JSON.stringify([s1Id]),
          now,
          now,
          now
        )

        for (const elig of eligibility) {
          if (elig.exempt) {
            insertTbSub.run(roundId, elig.memberId, 'exempt', now)
          } else {
            const ranking = tbVotes[elig.memberId]
            ranking.forEach((songId, pos) => {
              insertTbBallot.run(
                generateId('tbb'),
                roundId,
                pollId,
                elig.memberId,
                songId,
                pos + 1,
                ranking.length - pos,
                now
              )
            })
            insertTbSub.run(roundId, elig.memberId, 'submitted', now)
          }
        }

        // Verify scoring consistency
        const tbBallotsRows = db
          .prepare('SELECT * FROM tiebreak_ballots WHERE tiebreak_round_id = ?')
          .all(roundId)
        const tbScored = computeTiebreakScores({
          tiedSongIds: tieCheck.tiedSongIds,
          songs: songsRows,
          members: membersRows,
          ballots: tbBallotsRows,
          eligibility,
        })
        const winnerIds = tbScored.slice(0, tieCheck.slotsRemaining).map((s) => s.songId)
        db.prepare('UPDATE tiebreak_rounds SET resolved_winner_ids = ? WHERE id = ?').run(
          JSON.stringify(winnerIds),
          roundId
        )
      }
    }

    return {
      pollId,
      slug,
      scenario,
      suggestedMemberId: memberIds[4], // Sofía (Teclado)
      suggestedSofiasTieRanking: [
        songIds[4],
        songIds[6],
        songIds[2],
        songIds[1],
        songIds[7],
        songIds[0],
        songIds[5],
        songIds[3],
      ].filter(Boolean),
    }
  })
}
