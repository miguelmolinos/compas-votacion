import {
  buildFinalAudit,
  computeMainRoundScores,
  computeTiebreakScores,
  detectCutLineTie,
  getTiebreakMemberEligibility,
  validateMainBallot,
  validatePollConfig,
  validateProposals,
  validateTiebreakBallot,
} from '../server/engine.js'

const LOCAL_DB_KEY = 'compas_local_db_v1'

const DEMO_MEMBERS = [
  'Laura (Bajo)',
  'Carlos (Guitarra)',
  'Elena (Voz)',
  'David (Batería)',
  'Sofía (Teclado)',
]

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

const DEMO_ROUND1_RANKINGS = {
  0: [4, 6, 2, 8, 7, 5, 9, 3],
  1: [6, 4, 1, 8, 7, 0, 5, 9],
  2: [2, 8, 6, 1, 0, 7, 9, 3],
  3: [4, 2, 1, 8, 0, 5, 3, 9],
  4: [4, 6, 2, 1, 7, 0, 5, 3],
}

export const LOCAL_DEMO_SCENARIOS = [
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

function randomBytes(length) {
  const bytes = new Uint8Array(length)
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < length; i++) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  return bytes
}

function randomHex(byteCount) {
  return Array.from(randomBytes(byteCount), (b) => b.toString(16).padStart(2, '0')).join('')
}

function generateId(prefix = '') {
  const rand = randomHex(8)
  return prefix ? `${prefix}_${rand}` : rand
}

function generateSlug(title) {
  const base =
    String(title || 'votacion')
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32) || 'votacion'
  return `${base}-${randomHex(2)}`
}

function generateEditCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  const bytes = randomBytes(4)
  let code = ''
  for (let i = 0; i < 4; i++) {
    code += alphabet[bytes[i] % alphabet.length]
  }
  return code
}

function generateSessionToken() {
  return randomHex(16)
}

function createHttpError(status, message, data = {}) {
  const err = new Error(message)
  err.status = status
  err.data = { error: message, ...data }
  return err
}

function emptyDb() {
  return {
    polls: [],
    members: [],
    songs: [],
    ballots: [],
    tiebreakRounds: [],
    tiebreakBallots: [],
    tiebreakSubmissions: [],
  }
}

function getDefaultStorage() {
  if (typeof localStorage !== 'undefined') return localStorage
  const map = new Map()
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
  }
}

function verifyMemberAccess({ poll, member, sessionToken, editCode }) {
  if (poll.is_demo) return { ok: true }

  const hasSubmittedSomething = Boolean(member.proposals_submitted || member.vote_submitted)

  if (member.session_token) {
    if (sessionToken && sessionToken === member.session_token) {
      return { ok: true }
    }
    if (editCode && editCode.trim().toUpperCase() === member.edit_code) {
      return { ok: true, rotateSession: true }
    }
    if (hasSubmittedSomething) {
      return {
        ok: false,
        reason: 'locked',
        message: `${member.name} ya ha registrado su participación y está protegida frente a cambios accidentales. Introduce tu código personal de 4 caracteres para desbloquear y editar.`,
      }
    }
    if (editCode && editCode.trim().toUpperCase() !== member.edit_code) {
      return {
        ok: false,
        reason: 'invalid_code',
        message: 'El código personal de 4 caracteres no es correcto.',
      }
    }
  }

  return { ok: true }
}

/**
 * Offline/local backend using browser localStorage and the exact same pure
 * voting engine (server/engine.js) as the Express + SQLite server.
 */
export function createLocalBackend(storageOverride = null) {
  const storage = storageOverride || getDefaultStorage()

  function loadDb() {
    try {
      const raw = storage.getItem(LOCAL_DB_KEY)
      if (!raw) return emptyDb()
      const parsed = JSON.parse(raw)
      return { ...emptyDb(), ...parsed }
    } catch {
      return emptyDb()
    }
  }

  function saveDb(db) {
    storage.setItem(LOCAL_DB_KEY, JSON.stringify(db))
  }

  function getPollBySlug(db, slug) {
    return db.polls.find((p) => p.slug === slug) || null
  }

  function getPollMembers(db, pollId) {
    return db.members
      .filter((m) => m.poll_id === pollId)
      .sort((a, b) => a.display_order - b.display_order)
  }

  function getPollSongs(db, pollId) {
    return db.songs
      .filter((s) => s.poll_id === pollId)
      .sort((a, b) => {
        if (a.created_at !== b.created_at) return a.created_at.localeCompare(b.created_at)
        return a.id.localeCompare(b.id)
      })
  }

  function getPollTiebreakRounds(db, pollId) {
    return db.tiebreakRounds
      .filter((r) => r.poll_id === pollId)
      .sort((a, b) => a.round_number - b.round_number)
  }

  function getLatestTiebreakRound(db, pollId) {
    const rounds = getPollTiebreakRounds(db, pollId)
    return rounds.length > 0 ? rounds[rounds.length - 1] : null
  }

  function buildPollStatePayload(db, poll, viewerMemberId = null, viewerSessionToken = null) {
    const members = getPollMembers(db, poll.id)
    const songs = getPollSongs(db, poll.id)
    const tiebreakRounds = getPollTiebreakRounds(db, poll.id)
    const activeTiebreak = tiebreakRounds.length > 0 ? tiebreakRounds[tiebreakRounds.length - 1] : null

    let authenticatedMember = null
    if (viewerMemberId) {
      const found = members.find((m) => m.id === viewerMemberId)
      if (
        found &&
        (poll.is_demo || (viewerSessionToken && found.session_token === viewerSessionToken))
      ) {
        authenticatedMember = found
      }
    }

    let tiebreakState = null
    if (activeTiebreak) {
      const tiedSongIds = JSON.parse(activeTiebreak.tied_song_ids)
      const lockedInSongIds = JSON.parse(activeTiebreak.locked_in_song_ids)
      const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })
      const subs = db.tiebreakSubmissions.filter((s) => s.tiebreak_round_id === activeTiebreak.id)
      const subMap = new Map(subs.map((s) => [s.member_id, s]))

      const tiedSongSet = new Set(tiedSongIds)
      const tiedSongsPublic = songs
        .filter((s) => tiedSongSet.has(s.id))
        .map((s) => ({
          id: s.id,
          title: s.title,
          artist: s.artist,
          note: s.note,
          isOwn: authenticatedMember ? s.proposed_by_member_id === authenticatedMember.id : false,
        }))

      const memberProgress = eligibility.map((e) => {
        const sub = subMap.get(e.memberId)
        return {
          memberId: e.memberId,
          memberName: e.memberName,
          canVote: e.canVote,
          exempt: e.exempt,
          exemptReason: authenticatedMember?.id === e.memberId ? e.exemptReason : null,
          submitted: sub?.status === 'submitted',
        }
      })

      const eligibleVotersCount = memberProgress.filter((m) => m.canVote).length
      const submittedCount = memberProgress.filter((m) => m.canVote && m.submitted).length

      let myTiebreakBallot = null
      if (authenticatedMember) {
        const rows = db.tiebreakBallots
          .filter(
            (r) => r.tiebreak_round_id === activeTiebreak.id && r.member_id === authenticatedMember.id
          )
          .sort((a, b) => a.rank_position - b.rank_position)
        if (rows.length > 0) {
          myTiebreakBallot = rows.map((r) => ({
            songId: r.song_id,
            rankPosition: r.rank_position,
            points: r.points,
          }))
        }
      }

      tiebreakState = {
        id: activeTiebreak.id,
        roundNumber: activeTiebreak.round_number,
        status: activeTiebreak.status,
        slotsRemaining: activeTiebreak.slots_remaining,
        lockedInCount: lockedInSongIds.length,
        tiedSongs: tiedSongsPublic,
        eligibleVotersCount,
        submittedCount,
        canResolveByVote: eligibleVotersCount > 0,
        memberProgress,
        myTiebreakBallot,
      }
    }

    const publicMembers = members.map((m) => ({
      id: m.id,
      name: m.name,
      displayOrder: m.display_order,
      proposalsSubmitted: Boolean(m.proposals_submitted),
      voteSubmitted: Boolean(m.vote_submitted),
      hasClaimedSession: Boolean(m.session_token),
    }))

    const publicSongs = songs.map((s) => ({
      id: s.id,
      title: s.title,
      artist: s.artist,
      note: s.note,
      isOwn: authenticatedMember ? s.proposed_by_member_id === authenticatedMember.id : false,
      ...(poll.status === 'completed' ? { proposedByMemberId: s.proposed_by_member_id } : {}),
    }))

    let viewerState = null
    if (authenticatedMember) {
      const myProposals = songs
        .filter((s) => s.proposed_by_member_id === authenticatedMember.id)
        .map((s) => ({ id: s.id, title: s.title, artist: s.artist, note: s.note }))

      const myBallotRows = db.ballots
        .filter((b) => b.poll_id === poll.id && b.member_id === authenticatedMember.id)
        .sort((a, b) => a.rank_position - b.rank_position)

      viewerState = {
        memberId: authenticatedMember.id,
        memberName: authenticatedMember.name,
        editCode: authenticatedMember.edit_code,
        proposalsSubmitted: Boolean(authenticatedMember.proposals_submitted),
        voteSubmitted: Boolean(authenticatedMember.vote_submitted),
        myProposals,
        myBallot: myBallotRows.map((r) => ({
          songId: r.song_id,
          rankPosition: r.rank_position,
          points: r.points,
        })),
      }
    }

    const proposalsDoneCount = members.filter((m) => m.proposals_submitted).length
    const votesDoneCount = members.filter((m) => m.vote_submitted).length

    return {
      poll: {
        id: poll.id,
        slug: poll.slug,
        title: poll.title,
        description: poll.description,
        memberCount: poll.member_count,
        proposalsPerMember: poll.proposals_per_member,
        totalExpectedSongs: poll.member_count * poll.proposals_per_member,
        rankCount: poll.rank_count,
        winnersCount: poll.winners_count,
        status: poll.status,
        isDemo: Boolean(poll.is_demo),
        createdAt: poll.created_at,
        completedAt: poll.completed_at,
      },
      progress: {
        proposalsDoneCount,
        votesDoneCount,
        totalMembers: members.length,
        songsSubmittedCount: songs.length,
        totalExpectedSongs: poll.member_count * poll.proposals_per_member,
        resultsUnlocked: poll.status === 'completed',
      },
      members: publicMembers,
      songs: publicSongs,
      tiebreak: tiebreakState,
      viewer: viewerState,
    }
  }

  return {
    async listPolls() {
      const db = loadDb()
      const sorted = [...db.polls]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, 20)

      return {
        polls: sorted.map((p) => {
          const ms = db.members.filter((m) => m.poll_id === p.id)
          return {
            id: p.id,
            slug: p.slug,
            title: p.title,
            memberCount: p.member_count,
            proposalsPerMember: p.proposals_per_member,
            rankCount: p.rank_count,
            winnersCount: p.winners_count,
            status: p.status,
            isDemo: Boolean(p.is_demo),
            proposalsDone: ms.filter((m) => m.proposals_submitted).length,
            votesDone: ms.filter((m) => m.vote_submitted).length,
            createdAt: p.created_at,
            completedAt: p.completed_at,
          }
        }),
      }
    },

    async listDemos() {
      return { scenarios: LOCAL_DEMO_SCENARIOS }
    },

    async createDemo(scenario = 'tiebreak-ready') {
      const validIds = new Set(LOCAL_DEMO_SCENARIOS.map((s) => s.id))
      if (!validIds.has(scenario)) {
        throw createHttpError(400, 'Escenario de demostración no válido.')
      }

      const db = loadDb()
      const now = new Date().toISOString()
      const titles = {
        'tiebreak-ready': 'Repertorio Ensayo · Demo Empate',
        'completed-audit': 'Nuevas Versiones · Demo Completa',
        'proposals-live': 'Setlist Verano · Demo Propuestas',
      }
      const pollTitle = titles[scenario] || titles['tiebreak-ready']
      const pollId = generateId('poll')
      const slug = generateSlug(pollTitle)
      const initialStatus =
        scenario === 'proposals-live'
          ? 'proposals'
          : scenario === 'completed-audit'
            ? 'completed'
            : 'voting'

      db.polls.push({
        id: pollId,
        slug,
        title: pollTitle,
        description:
          'Votación de ejemplo con 5 miembros, 2 propuestas por persona, ranking de 8 temas y 4 canciones seleccionadas para el repertorio.',
        member_count: 5,
        proposals_per_member: 2,
        rank_count: 8,
        winners_count: 4,
        status: initialStatus,
        is_demo: 1,
        created_at: now,
        completed_at: initialStatus === 'completed' ? now : null,
      })

      const memberIds = []
      DEMO_MEMBERS.forEach((name, idx) => {
        const mId = generateId('mem')
        memberIds.push(mId)
        const proposalsDone = scenario === 'proposals-live' ? idx < 4 : true
        const voteDone =
          scenario === 'completed-audit' ? true : scenario === 'tiebreak-ready' ? idx < 4 : false

        db.members.push({
          id: mId,
          poll_id: pollId,
          name,
          display_order: idx,
          edit_code: generateEditCode(),
          session_token: null,
          proposals_submitted: proposalsDone ? 1 : 0,
          proposals_submitted_at: proposalsDone ? now : null,
          vote_submitted: voteDone ? 1 : 0,
          vote_submitted_at: voteDone ? now : null,
        })
      })

      const songIds = []
      DEMO_SONGS.forEach((s) => {
        if (scenario === 'proposals-live' && s.memberIdx === 4) {
          songIds.push(null)
          return
        }
        const sId = generateId('song')
        songIds.push(sId)
        db.songs.push({
          id: sId,
          poll_id: pollId,
          proposed_by_member_id: memberIds[s.memberIdx],
          title: s.title,
          artist: s.artist,
          note: s.note,
          created_at: now,
        })
      })

      if (scenario === 'tiebreak-ready' || scenario === 'completed-audit') {
        const voterIndices = scenario === 'completed-audit' ? [0, 1, 2, 3, 4] : [0, 1, 2, 3]
        for (const mIdx of voterIndices) {
          const ranking = DEMO_ROUND1_RANKINGS[mIdx]
          ranking.forEach((songIdx, pos) => {
            db.ballots.push({
              id: generateId('bal'),
              poll_id: pollId,
              member_id: memberIds[mIdx],
              song_id: songIds[songIdx],
              rank_position: pos + 1,
              points: 8 - pos,
              created_at: now,
            })
          })
        }
      }

      if (scenario === 'completed-audit') {
        const membersRows = getPollMembers(db, pollId)
        const songsRows = getPollSongs(db, pollId)
        const ballotsRows = db.ballots.filter((b) => b.poll_id === pollId)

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

          const s1Id = songIds[1]
          const s8Id = songIds[8]
          const tbVotes = {
            [memberIds[1]]: [s1Id, s8Id],
            [memberIds[2]]: [s8Id, s1Id],
            [memberIds[3]]: [s1Id, s8Id],
          }

          const roundRecord = {
            id: roundId,
            poll_id: pollId,
            round_number: 1,
            status: 'completed',
            slots_remaining: tieCheck.slotsRemaining,
            cutoff_score: tieCheck.cutoffScore,
            locked_in_song_ids: JSON.stringify(tieCheck.lockedInSongIds),
            tied_song_ids: JSON.stringify(tieCheck.tiedSongIds),
            resolved_winner_ids: JSON.stringify([s1Id]),
            resolution_method: 'vote',
            created_at: now,
            started_at: now,
            completed_at: now,
          }
          db.tiebreakRounds.push(roundRecord)

          for (const elig of eligibility) {
            if (elig.exempt) {
              db.tiebreakSubmissions.push({
                tiebreak_round_id: roundId,
                member_id: elig.memberId,
                status: 'exempt',
                submitted_at: now,
              })
            } else {
              const ranking = tbVotes[elig.memberId]
              ranking.forEach((songId, pos) => {
                db.tiebreakBallots.push({
                  id: generateId('tbb'),
                  tiebreak_round_id: roundId,
                  poll_id: pollId,
                  member_id: elig.memberId,
                  song_id: songId,
                  rank_position: pos + 1,
                  points: ranking.length - pos,
                  created_at: now,
                })
              })
              db.tiebreakSubmissions.push({
                tiebreak_round_id: roundId,
                member_id: elig.memberId,
                status: 'submitted',
                submitted_at: now,
              })
            }
          }

          const tbBallotsRows = db.tiebreakBallots.filter((b) => b.tiebreak_round_id === roundId)
          const tbScored = computeTiebreakScores({
            tiedSongIds: tieCheck.tiedSongIds,
            songs: songsRows,
            members: membersRows,
            ballots: tbBallotsRows,
            eligibility,
          })
          const winnerIds = tbScored.slice(0, tieCheck.slotsRemaining).map((s) => s.songId)
          roundRecord.resolved_winner_ids = JSON.stringify(winnerIds)
        }
      }

      saveDb(db)

      return {
        pollId,
        slug,
        scenario,
        suggestedMemberId: memberIds[4],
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
    },

    async createPoll(payload) {
      const validation = validatePollConfig(payload)
      if (!validation.valid) {
        throw createHttpError(400, validation.errors[0], { errors: validation.errors })
      }

      const db = loadDb()
      const {
        title,
        description,
        members,
        memberCount,
        proposalsPerMember,
        rankCount,
        winnersCount,
      } = validation.data

      const pollId = generateId('poll')
      const slug = generateSlug(title)
      const now = new Date().toISOString()

      const poll = {
        id: pollId,
        slug,
        title,
        description,
        member_count: memberCount,
        proposals_per_member: proposalsPerMember,
        rank_count: rankCount,
        winners_count: winnersCount,
        status: 'proposals',
        is_demo: 0,
        created_at: now,
        completed_at: null,
      }
      db.polls.push(poll)

      members.forEach((name, idx) => {
        db.members.push({
          id: generateId('mem'),
          poll_id: pollId,
          name,
          display_order: idx,
          edit_code: generateEditCode(),
          session_token: null,
          proposals_submitted: 0,
          proposals_submitted_at: null,
          vote_submitted: 0,
          vote_submitted_at: null,
        })
      })

      saveDb(db)
      return buildPollStatePayload(db, poll)
    },

    async getPoll(slug, session) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) {
        throw createHttpError(404, 'Votación no encontrada. Comprueba el enlace compartido.')
      }
      return buildPollStatePayload(db, poll, session?.memberId || null, session?.sessionToken || null)
    },

    async identify(slug, payload = {}) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      const { memberId, sessionToken, editCode } = payload
      const member = db.members.find((m) => m.poll_id === poll.id && m.id === memberId)
      if (!member) {
        throw createHttpError(404, 'Miembro no encontrado en esta votación.')
      }

      const check = verifyMemberAccess({ poll, member, sessionToken, editCode })
      if (!check.ok) {
        throw createHttpError(403, check.message, { reason: check.reason })
      }

      let token = member.session_token
      if (!token || check.rotateSession) {
        token = generateSessionToken()
        member.session_token = token
        saveDb(db)
      }

      return {
        sessionToken: token,
        editCode: member.edit_code,
        memberId: member.id,
        memberName: member.name,
        state: buildPollStatePayload(db, poll, member.id, token),
      }
    },

    async submitProposals(slug, payload = {}) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      if (poll.status !== 'proposals') {
        throw createHttpError(
          409,
          'La fase de propuestas ya está cerrada porque todos los miembros completaron su cupo.'
        )
      }

      const { memberId, sessionToken, editCode, proposals } = payload
      const member = db.members.find((m) => m.poll_id === poll.id && m.id === memberId)
      if (!member) throw createHttpError(404, 'Miembro no encontrado.')

      const access = verifyMemberAccess({ poll, member, sessionToken, editCode })
      if (!access.ok) {
        throw createHttpError(403, access.message, { reason: access.reason })
      }

      const existingOtherSongs = db.songs.filter(
        (s) => s.poll_id === poll.id && s.proposed_by_member_id !== member.id
      )

      const validation = validateProposals({
        proposals,
        expectedCount: poll.proposals_per_member,
        existingOtherSongs,
      })
      if (!validation.valid) {
        throw createHttpError(400, validation.errors[0], { errors: validation.errors })
      }

      const now = new Date().toISOString()
      const token = member.session_token || generateSessionToken()

      db.songs = db.songs.filter(
        (s) => !(s.poll_id === poll.id && s.proposed_by_member_id === member.id)
      )

      for (const item of validation.cleaned) {
        db.songs.push({
          id: generateId('song'),
          poll_id: poll.id,
          proposed_by_member_id: member.id,
          title: item.title,
          artist: item.artist,
          note: item.note,
          created_at: now,
        })
      }

      member.proposals_submitted = 1
      member.proposals_submitted_at = now
      member.session_token = token

      const remaining = db.members.filter(
        (m) => m.poll_id === poll.id && !m.proposals_submitted
      ).length
      if (remaining === 0) {
        poll.status = 'voting'
      }

      saveDb(db)
      return {
        sessionToken: token,
        editCode: member.edit_code,
        state: buildPollStatePayload(db, poll, member.id, token),
      }
    },

    async submitVote(slug, payload = {}) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      if (poll.status !== 'voting') {
        throw createHttpError(
          409,
          poll.status === 'proposals'
            ? 'Todavía estamos en la fase de propuestas. La votación se abrirá cuando todos añadan sus canciones.'
            : 'La votación principal ya se ha cerrado.'
        )
      }

      const { memberId, sessionToken, editCode, rankedSongIds } = payload
      const member = db.members.find((m) => m.poll_id === poll.id && m.id === memberId)
      if (!member) throw createHttpError(404, 'Miembro no encontrado.')

      const access = verifyMemberAccess({ poll, member, sessionToken, editCode })
      if (!access.ok) {
        throw createHttpError(403, access.message, { reason: access.reason })
      }

      const songs = getPollSongs(db, poll.id)
      const validation = validateMainBallot({
        memberId: member.id,
        rankedSongIds,
        songs,
        rankCount: poll.rank_count,
      })
      if (!validation.valid) {
        throw createHttpError(400, validation.errors[0], { errors: validation.errors })
      }

      const now = new Date().toISOString()
      const token = member.session_token || generateSessionToken()

      db.ballots = db.ballots.filter(
        (b) => !(b.poll_id === poll.id && b.member_id === member.id)
      )

      for (const entry of validation.entries) {
        db.ballots.push({
          id: generateId('bal'),
          poll_id: poll.id,
          member_id: member.id,
          song_id: entry.songId,
          rank_position: entry.rankPosition,
          points: entry.points,
          created_at: now,
        })
      }

      member.vote_submitted = 1
      member.vote_submitted_at = now
      member.session_token = token

      const remaining = db.members.filter((m) => m.poll_id === poll.id && !m.vote_submitted).length
      if (remaining === 0) {
        const allMembers = getPollMembers(db, poll.id)
        const allBallots = db.ballots.filter((b) => b.poll_id === poll.id)
        const scored = computeMainRoundScores({
          songs,
          members: allMembers,
          ballots: allBallots,
          rankCount: poll.rank_count,
        })
        const tie = detectCutLineTie({ scoredSongs: scored, winnersCount: poll.winners_count })

        if (tie.hasTie) {
          poll.status = 'tiebreak_pending'
          db.tiebreakRounds.push({
            id: generateId('tb'),
            poll_id: poll.id,
            round_number: 1,
            status: 'pending',
            slots_remaining: tie.slotsRemaining,
            cutoff_score: tie.cutoffScore,
            locked_in_song_ids: JSON.stringify(tie.lockedInSongIds),
            tied_song_ids: JSON.stringify(tie.tiedSongIds),
            resolved_winner_ids: null,
            resolution_method: 'vote',
            created_at: now,
            started_at: null,
            completed_at: null,
          })
        } else {
          poll.status = 'completed'
          poll.completed_at = now
        }
      }

      saveDb(db)
      return {
        sessionToken: token,
        editCode: member.edit_code,
        state: buildPollStatePayload(db, poll, member.id, token),
      }
    },

    async startTiebreak(slug, session) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      if (poll.status !== 'tiebreak_pending') {
        throw createHttpError(409, 'No hay ningún desempate pendiente de iniciar.')
      }

      const round = getLatestTiebreakRound(db, poll.id)
      if (!round || round.status !== 'pending') {
        throw createHttpError(409, 'La ronda de desempate ya fue iniciada.')
      }

      const now = new Date().toISOString()
      const members = getPollMembers(db, poll.id)
      const songs = getPollSongs(db, poll.id)
      const tiedSongIds = JSON.parse(round.tied_song_ids)
      const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })

      round.status = 'active'
      round.started_at = now
      poll.status = 'tiebreak'

      for (const e of eligibility) {
        if (e.exempt) {
          const exists = db.tiebreakSubmissions.some(
            (s) => s.tiebreak_round_id === round.id && s.member_id === e.memberId
          )
          if (!exists) {
            db.tiebreakSubmissions.push({
              tiebreak_round_id: round.id,
              member_id: e.memberId,
              status: 'exempt',
              submitted_at: now,
            })
          }
        }
      }

      saveDb(db)
      return {
        state: buildPollStatePayload(
          db,
          poll,
          session?.memberId || null,
          session?.sessionToken || null
        ),
      }
    },

    async submitTiebreakVote(slug, payload = {}) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      if (poll.status !== 'tiebreak') {
        throw createHttpError(409, 'No hay una votación de desempate activa en este momento.')
      }

      const round = getLatestTiebreakRound(db, poll.id)
      if (!round || round.status !== 'active') {
        throw createHttpError(409, 'Esta ronda de desempate ya finalizó.')
      }

      const { memberId, sessionToken, editCode, rankedSongIds } = payload
      const member = db.members.find((m) => m.poll_id === poll.id && m.id === memberId)
      if (!member) throw createHttpError(404, 'Miembro no encontrado.')

      const access = verifyMemberAccess({ poll, member, sessionToken, editCode })
      if (!access.ok) {
        throw createHttpError(403, access.message, { reason: access.reason })
      }

      const songs = getPollSongs(db, poll.id)
      const tiedSongIds = JSON.parse(round.tied_song_ids)

      const validation = validateTiebreakBallot({
        memberId: member.id,
        rankedSongIds,
        tiedSongIds,
        songs,
      })
      if (!validation.valid) {
        throw createHttpError(400, validation.errors[0], { errors: validation.errors })
      }

      const now = new Date().toISOString()
      const token = member.session_token || generateSessionToken()

      db.tiebreakBallots = db.tiebreakBallots.filter(
        (b) => !(b.tiebreak_round_id === round.id && b.member_id === member.id)
      )

      for (const entry of validation.entries) {
        db.tiebreakBallots.push({
          id: generateId('tbb'),
          tiebreak_round_id: round.id,
          poll_id: poll.id,
          member_id: member.id,
          song_id: entry.songId,
          rank_position: entry.rankPosition,
          points: entry.points,
          created_at: now,
        })
      }

      const existingSub = db.tiebreakSubmissions.find(
        (s) => s.tiebreak_round_id === round.id && s.member_id === member.id
      )
      if (existingSub) {
        existingSub.status = 'submitted'
        existingSub.submitted_at = now
      } else {
        db.tiebreakSubmissions.push({
          tiebreak_round_id: round.id,
          member_id: member.id,
          status: 'submitted',
          submitted_at: now,
        })
      }

      member.session_token = token

      const allMembers = getPollMembers(db, poll.id)
      const eligibility = getTiebreakMemberEligibility({ members: allMembers, tiedSongIds, songs })
      const eligibleIds = eligibility.filter((e) => e.canVote).map((e) => e.memberId)

      const submittedSet = new Set(
        db.tiebreakSubmissions
          .filter((s) => s.tiebreak_round_id === round.id && s.status === 'submitted')
          .map((s) => s.member_id)
      )

      const allEligibleDone = eligibleIds.every((id) => submittedSet.has(id))

      if (allEligibleDone) {
        const tbBallots = db.tiebreakBallots.filter((b) => b.tiebreak_round_id === round.id)
        const scoredTied = computeTiebreakScores({
          tiedSongIds,
          songs,
          members: allMembers,
          ballots: tbBallots,
          eligibility,
        })
        const nextTie = detectCutLineTie({
          scoredSongs: scoredTied,
          winnersCount: round.slots_remaining,
        })

        const previousLockedIn = JSON.parse(round.locked_in_song_ids)

        if (nextTie.hasTie) {
          round.status = 'completed'
          round.resolved_winner_ids = JSON.stringify(nextTie.lockedInSongIds)
          round.completed_at = now

          const newLockedIn = [...previousLockedIn, ...nextTie.lockedInSongIds]
          db.tiebreakRounds.push({
            id: generateId('tb'),
            poll_id: poll.id,
            round_number: round.round_number + 1,
            status: 'pending',
            slots_remaining: nextTie.slotsRemaining,
            cutoff_score: nextTie.cutoffScore,
            locked_in_song_ids: JSON.stringify(newLockedIn),
            tied_song_ids: JSON.stringify(nextTie.tiedSongIds),
            resolved_winner_ids: null,
            resolution_method: 'vote',
            created_at: now,
            started_at: null,
            completed_at: null,
          })
          poll.status = 'tiebreak_pending'
        } else {
          round.status = 'completed'
          round.resolved_winner_ids = JSON.stringify(nextTie.lockedInSongIds)
          round.completed_at = now
          poll.status = 'completed'
          poll.completed_at = now
        }
      }

      saveDb(db)
      return {
        sessionToken: token,
        editCode: member.edit_code,
        state: buildPollStatePayload(db, poll, member.id, token),
      }
    },

    async resolveTiebreakDraw(slug) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      const round = getLatestTiebreakRound(db, poll.id)
      if (!round || round.status === 'completed') {
        throw createHttpError(409, 'No hay un desempate abierto para resolver.')
      }

      const members = getPollMembers(db, poll.id)
      const songs = getPollSongs(db, poll.id)
      const tiedSongIds = JSON.parse(round.tied_song_ids)
      const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })
      const eligibleCount = eligibility.filter((e) => e.canVote).length

      if (eligibleCount > 0) {
        throw createHttpError(
          400,
          'Existen miembros elegibles para votar el desempate; debe resolverse mediante votación ciega.'
        )
      }

      const shuffled = [...tiedSongIds]
      for (let i = shuffled.length - 1; i > 0; i--) {
        const j = randomBytes(1)[0] % (i + 1)
        ;[shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]]
      }
      const winners = shuffled.slice(0, round.slots_remaining)
      const now = new Date().toISOString()

      round.status = 'completed'
      round.resolved_winner_ids = JSON.stringify(winners)
      round.resolution_method = 'draw'
      round.completed_at = now
      poll.status = 'completed'
      poll.completed_at = now

      saveDb(db)
      return { state: buildPollStatePayload(db, poll) }
    },

    async getResults(slug) {
      const db = loadDb()
      const poll = getPollBySlug(db, slug)
      if (!poll) throw createHttpError(404, 'Votación no encontrada.')

      const members = getPollMembers(db, poll.id)
      const proposalsDone = members.filter((m) => m.proposals_submitted).length
      const votesDone = members.filter((m) => m.vote_submitted).length

      if (poll.status !== 'completed') {
        return {
          locked: true,
          status: poll.status,
          poll: {
            slug: poll.slug,
            title: poll.title,
            memberCount: poll.member_count,
            winnersCount: poll.winners_count,
            status: poll.status,
          },
          progress: {
            proposalsDone,
            votesDone,
            totalMembers: members.length,
            pendingMembers: members
              .filter((m) =>
                poll.status === 'proposals' ? !m.proposals_submitted : !m.vote_submitted
              )
              .map((m) => m.name),
          },
          message:
            'Los resultados están bloqueados por privacidad hasta que todos los miembros completen la votación y se resuelva cualquier desempate.',
        }
      }

      const songs = getPollSongs(db, poll.id)
      const mainBallots = db.ballots.filter((b) => b.poll_id === poll.id)
      const tiebreakRounds = getPollTiebreakRounds(db, poll.id)
      const tiebreakBallots = db.tiebreakBallots.filter((b) => b.poll_id === poll.id)

      const audit = buildFinalAudit({
        poll,
        members,
        songs,
        mainBallots,
        tiebreakRounds,
        tiebreakBallots,
      })

      return {
        locked: false,
        poll: {
          id: poll.id,
          slug: poll.slug,
          title: poll.title,
          description: poll.description,
          memberCount: poll.member_count,
          proposalsPerMember: poll.proposals_per_member,
          rankCount: poll.rank_count,
          winnersCount: poll.winners_count,
          status: poll.status,
          isDemo: Boolean(poll.is_demo),
          createdAt: poll.created_at,
          completedAt: poll.completed_at,
        },
        members: members.map((m) => ({ id: m.id, name: m.name })),
        audit,
      }
    },
  }
}
