import crypto from 'node:crypto'
import express from 'express'
import {
  generateEditCode,
  generateId,
  generateSessionToken,
  generateSlug,
  runInTransaction,
} from './db.js'
import { createDemoPoll, DEMO_SCENARIOS } from './demo.js'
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
} from './engine.js'

function getPollBySlug(db, slug) {
  return db.prepare('SELECT * FROM polls WHERE slug = ?').get(slug)
}

function getPollMembers(db, pollId) {
  return db
    .prepare('SELECT * FROM members WHERE poll_id = ? ORDER BY display_order ASC')
    .all(pollId)
}

function getPollSongs(db, pollId) {
  return db.prepare('SELECT * FROM songs WHERE poll_id = ? ORDER BY created_at ASC, id ASC').all(pollId)
}

function getLatestTiebreakRound(db, pollId) {
  return db
    .prepare('SELECT * FROM tiebreak_rounds WHERE poll_id = ? ORDER BY round_number DESC LIMIT 1')
    .get(pollId)
}

function verifyMemberAccess({ poll, member, sessionToken, editCode }) {
  // In demo mode, allow smooth member switching on a single device while still issuing tokens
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
    // If claimed earlier without submitting yet, allow explicit confirmation or code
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
 * Builds the privacy-safe public payload for GET /api/polls/:slug.
 * STRICT BLIND VOTING RULE: While poll.status !== 'completed', NEVER leak
 * other members' votes, scores, or authorship of songs!
 */
function buildPollStatePayload(db, poll, viewerMemberId = null, viewerSessionToken = null) {
  const members = getPollMembers(db, poll.id)
  const songs = getPollSongs(db, poll.id)
  const tiebreakRounds = db
    .prepare('SELECT * FROM tiebreak_rounds WHERE poll_id = ? ORDER BY round_number ASC')
    .all(poll.id)
  const activeTiebreak = tiebreakRounds.length > 0 ? tiebreakRounds[tiebreakRounds.length - 1] : null

  // Validate viewer identity strictly before returning personal ballot/proposals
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

  // Tiebreak submissions status (who voted / who is exempt) - NO scores or votes!
  let tiebreakState = null
  if (activeTiebreak) {
    const tiedSongIds = JSON.parse(activeTiebreak.tied_song_ids)
    const lockedInSongIds = JSON.parse(activeTiebreak.locked_in_song_ids)
    const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })
    const subs = db
      .prepare('SELECT * FROM tiebreak_submissions WHERE tiebreak_round_id = ?')
      .all(activeTiebreak.id)
    const subMap = new Map(subs.map((s) => [s.member_id, s]))

    const tiedSongSet = new Set(tiedSongIds)
    const tiedSongsPublic = songs
      .filter((s) => tiedSongSet.has(s.id))
      .map((s) => ({
        id: s.id,
        title: s.title,
        artist: s.artist,
        note: s.note,
        // Never expose author to other members before completion; only tell the viewer if it's their own!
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
      const rows = db
        .prepare(
          'SELECT song_id, rank_position, points FROM tiebreak_ballots WHERE tiebreak_round_id = ? AND member_id = ? ORDER BY rank_position ASC'
        )
        .all(activeTiebreak.id, authenticatedMember.id)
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

  // Public member list (no edit_code or session_token exposed!)
  const publicMembers = members.map((m) => ({
    id: m.id,
    name: m.name,
    displayOrder: m.display_order,
    proposalsSubmitted: Boolean(m.proposals_submitted),
    voteSubmitted: Boolean(m.vote_submitted),
    hasClaimedSession: Boolean(m.session_token),
  }))

  // Public songs list (anonymized during blind phases!)
  const publicSongs = songs.map((s) => ({
    id: s.id,
    title: s.title,
    artist: s.artist,
    note: s.note,
    isOwn: authenticatedMember ? s.proposed_by_member_id === authenticatedMember.id : false,
    ...(poll.status === 'completed'
      ? { proposedByMemberId: s.proposed_by_member_id }
      : {}),
  }))

  // Viewer's own private state (only returned to authenticated viewer)
  let viewerState = null
  if (authenticatedMember) {
    const myProposals = songs
      .filter((s) => s.proposed_by_member_id === authenticatedMember.id)
      .map((s) => ({ id: s.id, title: s.title, artist: s.artist, note: s.note }))

    const myBallotRows = db
      .prepare(
        'SELECT song_id, rank_position, points FROM ballots WHERE poll_id = ? AND member_id = ? ORDER BY rank_position ASC'
      )
      .all(poll.id, authenticatedMember.id)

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

export function createApiRouter(db) {
  const router = express.Router()

  router.get('/health', (_req, res) => {
    res.json({ ok: true, service: 'compas-votacion' })
  })

  router.get('/demos', (_req, res) => {
    res.json({ scenarios: DEMO_SCENARIOS })
  })

  router.post('/demos', (req, res) => {
    const scenario = String(req.body?.scenario || 'tiebreak-ready')
    const validIds = new Set(DEMO_SCENARIOS.map((s) => s.id))
    if (!validIds.has(scenario)) {
      return res.status(400).json({ error: 'Escenario de demostración no válido.' })
    }
    const created = createDemoPoll(db, scenario)
    res.status(201).json(created)
  })

  // List recent polls (summary only — never exposes votes or scores!)
  router.get('/polls', (_req, res) => {
    const rows = db
      .prepare(
        `SELECT p.*,
          (SELECT COUNT(*) FROM members m WHERE m.poll_id = p.id AND m.proposals_submitted = 1) AS proposals_done,
          (SELECT COUNT(*) FROM members m WHERE m.poll_id = p.id AND m.vote_submitted = 1) AS votes_done
         FROM polls p
         ORDER BY p.created_at DESC
         LIMIT 20`
      )
      .all()

    res.json({
      polls: rows.map((p) => ({
        id: p.id,
        slug: p.slug,
        title: p.title,
        memberCount: p.member_count,
        proposalsPerMember: p.proposals_per_member,
        rankCount: p.rank_count,
        winnersCount: p.winners_count,
        status: p.status,
        isDemo: Boolean(p.is_demo),
        proposalsDone: p.proposals_done,
        votesDone: p.votes_done,
        createdAt: p.created_at,
        completedAt: p.completed_at,
      })),
    })
  })

  // Create new poll
  router.post('/polls', (req, res) => {
    const validation = validatePollConfig(req.body)
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors })
    }

    const { title, description, members, memberCount, proposalsPerMember, rankCount, winnersCount } =
      validation.data
    const pollId = generateId('poll')
    const slug = generateSlug(title)
    const now = new Date().toISOString()

    runInTransaction(db, () => {
      db.prepare(
        `INSERT INTO polls (
          id, slug, title, description, member_count, proposals_per_member,
          rank_count, winners_count, status, is_demo, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'proposals', 0, ?)`
      ).run(pollId, slug, title, description, memberCount, proposalsPerMember, rankCount, winnersCount, now)

      const insertMember = db.prepare(
        `INSERT INTO members (id, poll_id, name, display_order, edit_code)
         VALUES (?, ?, ?, ?, ?)`
      )
      members.forEach((name, idx) => {
        insertMember.run(generateId('mem'), pollId, name, idx, generateEditCode())
      })
    })

    const poll = getPollBySlug(db, slug)
    res.status(201).json(buildPollStatePayload(db, poll))
  })

  // Get poll state (strictly blind until completed)
  router.get('/polls/:slug', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) {
      return res.status(404).json({ error: 'Votación no encontrada. Comprueba el enlace compartido.' })
    }
    const viewerMemberId = req.header('x-member-id') || req.query.memberId || null
    const viewerSessionToken = req.header('x-session-token') || null
    res.json(buildPollStatePayload(db, poll, viewerMemberId, viewerSessionToken))
  })

  // Claim / identify member without account or password
  router.post('/polls/:slug/identify', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) return res.status(404).json({ error: 'Votación no encontrada.' })

    const { memberId, sessionToken, editCode } = req.body || {}
    const member = db
      .prepare('SELECT * FROM members WHERE poll_id = ? AND id = ?')
      .get(poll.id, memberId)

    if (!member) {
      return res.status(404).json({ error: 'Miembro no encontrado en esta votación.' })
    }

    const check = verifyMemberAccess({ poll, member, sessionToken, editCode })
    if (!check.ok) {
      return res.status(403).json({ error: check.message, reason: check.reason })
    }

    let token = member.session_token
    if (!token || check.rotateSession) {
      token = generateSessionToken()
      db.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(token, member.id)
    }

    const updatedPoll = getPollBySlug(db, poll.slug)
    const state = buildPollStatePayload(db, updatedPoll, member.id, token)

    res.json({
      sessionToken: token,
      editCode: member.edit_code,
      memberId: member.id,
      memberName: member.name,
      state,
    })
  })

  // Submit or update proposals (only during 'proposals' phase)
  router.post('/polls/:slug/proposals', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) return res.status(404).json({ error: 'Votación no encontrada.' })

    if (poll.status !== 'proposals') {
      return res.status(409).json({
        error: 'La fase de propuestas ya está cerrada porque todos los miembros completaron su cupo.',
      })
    }

    const { memberId, sessionToken, editCode, proposals } = req.body || {}
    const member = db
      .prepare('SELECT * FROM members WHERE poll_id = ? AND id = ?')
      .get(poll.id, memberId)
    if (!member) return res.status(404).json({ error: 'Miembro no encontrado.' })

    const access = verifyMemberAccess({ poll, member, sessionToken, editCode })
    if (!access.ok) {
      return res.status(403).json({ error: access.message, reason: access.reason })
    }

    const existingOtherSongs = db
      .prepare('SELECT * FROM songs WHERE poll_id = ? AND proposed_by_member_id != ?')
      .all(poll.id, member.id)

    const validation = validateProposals({
      proposals,
      expectedCount: poll.proposals_per_member,
      existingOtherSongs,
    })
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors })
    }

    const now = new Date().toISOString()
    let token = member.session_token || generateSessionToken()

    runInTransaction(db, () => {
      db.prepare('DELETE FROM songs WHERE poll_id = ? AND proposed_by_member_id = ?').run(
        poll.id,
        member.id
      )

      const insertSong = db.prepare(
        `INSERT INTO songs (id, poll_id, proposed_by_member_id, title, artist, note, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      for (const item of validation.cleaned) {
        insertSong.run(generateId('song'), poll.id, member.id, item.title, item.artist, item.note, now)
      }

      db.prepare(
        `UPDATE members
         SET proposals_submitted = 1, proposals_submitted_at = ?, session_token = ?
         WHERE id = ?`
      ).run(now, token, member.id)

      // Check if all members submitted proposals -> advance to blind voting!
      const remaining = db
        .prepare('SELECT COUNT(*) AS cnt FROM members WHERE poll_id = ? AND proposals_submitted = 0')
        .get(poll.id).cnt

      if (remaining === 0) {
        db.prepare("UPDATE polls SET status = 'voting' WHERE id = ?").run(poll.id)
      }
    })

    const updatedPoll = getPollBySlug(db, poll.slug)
    res.json({
      sessionToken: token,
      editCode: member.edit_code,
      state: buildPollStatePayload(db, updatedPoll, member.id, token),
    })
  })

  // Submit or update Round 1 blind vote
  router.post('/polls/:slug/vote', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) return res.status(404).json({ error: 'Votación no encontrada.' })

    if (poll.status !== 'voting') {
      return res.status(409).json({
        error:
          poll.status === 'proposals'
            ? 'Todavía estamos en la fase de propuestas. La votación se abrirá cuando todos añadan sus canciones.'
            : 'La votación principal ya se ha cerrado.',
      })
    }

    const { memberId, sessionToken, editCode, rankedSongIds } = req.body || {}
    const member = db
      .prepare('SELECT * FROM members WHERE poll_id = ? AND id = ?')
      .get(poll.id, memberId)
    if (!member) return res.status(404).json({ error: 'Miembro no encontrado.' })

    const access = verifyMemberAccess({ poll, member, sessionToken, editCode })
    if (!access.ok) {
      return res.status(403).json({ error: access.message, reason: access.reason })
    }

    const songs = getPollSongs(db, poll.id)
    const validation = validateMainBallot({
      memberId: member.id,
      rankedSongIds,
      songs,
      rankCount: poll.rank_count,
    })
    if (!validation.valid) {
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors })
    }

    const now = new Date().toISOString()
    const token = member.session_token || generateSessionToken()

    runInTransaction(db, () => {
      db.prepare('DELETE FROM ballots WHERE poll_id = ? AND member_id = ?').run(poll.id, member.id)

      const insertBallot = db.prepare(
        `INSERT INTO ballots (id, poll_id, member_id, song_id, rank_position, points, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`
      )
      for (const entry of validation.entries) {
        insertBallot.run(
          generateId('bal'),
          poll.id,
          member.id,
          entry.songId,
          entry.rankPosition,
          entry.points,
          now
        )
      }

      db.prepare(
        `UPDATE members
         SET vote_submitted = 1, vote_submitted_at = ?, session_token = ?
         WHERE id = ?`
      ).run(now, token, member.id)

      // Check if ALL members have voted!
      const remaining = db
        .prepare('SELECT COUNT(*) AS cnt FROM members WHERE poll_id = ? AND vote_submitted = 0')
        .get(poll.id).cnt

      if (remaining === 0) {
        const allMembers = getPollMembers(db, poll.id)
        const allBallots = db.prepare('SELECT * FROM ballots WHERE poll_id = ?').all(poll.id)
        const scored = computeMainRoundScores({
          songs,
          members: allMembers,
          ballots: allBallots,
          rankCount: poll.rank_count,
        })
        const tie = detectCutLineTie({ scoredSongs: scored, winnersCount: poll.winners_count })

        if (tie.hasTie) {
          db.prepare("UPDATE polls SET status = 'tiebreak_pending' WHERE id = ?").run(poll.id)
          db.prepare(
            `INSERT INTO tiebreak_rounds (
              id, poll_id, round_number, status, slots_remaining, cutoff_score,
              locked_in_song_ids, tied_song_ids, created_at
            ) VALUES (?, ?, 1, 'pending', ?, ?, ?, ?, ?)`
          ).run(
            generateId('tb'),
            poll.id,
            tie.slotsRemaining,
            tie.cutoffScore,
            JSON.stringify(tie.lockedInSongIds),
            JSON.stringify(tie.tiedSongIds),
            now
          )
        } else {
          db.prepare("UPDATE polls SET status = 'completed', completed_at = ? WHERE id = ?").run(
            now,
            poll.id
          )
        }
      }
    })

    const updatedPoll = getPollBySlug(db, poll.slug)
    res.json({
      sessionToken: token,
      editCode: member.edit_code,
      state: buildPollStatePayload(db, updatedPoll, member.id, token),
    })
  })

  // Launch detected tiebreak round
  router.post('/polls/:slug/tiebreak/start', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) return res.status(404).json({ error: 'Votación no encontrada.' })

    if (poll.status !== 'tiebreak_pending') {
      return res.status(409).json({ error: 'No hay ningún desempate pendiente de iniciar.' })
    }

    const round = getLatestTiebreakRound(db, poll.id)
    if (!round || round.status !== 'pending') {
      return res.status(409).json({ error: 'La ronda de desempate ya fue iniciada.' })
    }

    const now = new Date().toISOString()
    const members = getPollMembers(db, poll.id)
    const songs = getPollSongs(db, poll.id)
    const tiedSongIds = JSON.parse(round.tied_song_ids)
    const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })

    runInTransaction(db, () => {
      db.prepare("UPDATE tiebreak_rounds SET status = 'active', started_at = ? WHERE id = ?").run(
        now,
        round.id
      )
      db.prepare("UPDATE polls SET status = 'tiebreak' WHERE id = ?").run(poll.id)

      // Record automatically exempt members so progress is crystal clear
      const insertSub = db.prepare(
        `INSERT OR IGNORE INTO tiebreak_submissions (tiebreak_round_id, member_id, status, submitted_at)
         VALUES (?, ?, 'exempt', ?)`
      )
      for (const e of eligibility) {
        if (e.exempt) {
          insertSub.run(round.id, e.memberId, now)
        }
      }
    })

    const viewerMemberId = req.header('x-member-id') || req.body?.memberId || null
    const viewerSessionToken = req.header('x-session-token') || req.body?.sessionToken || null
    const updatedPoll = getPollBySlug(db, poll.slug)
    res.json({
      state: buildPollStatePayload(db, updatedPoll, viewerMemberId, viewerSessionToken),
    })
  })

  // Submit blind tiebreak vote
  router.post('/polls/:slug/tiebreak/vote', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) return res.status(404).json({ error: 'Votación no encontrada.' })

    if (poll.status !== 'tiebreak') {
      return res.status(409).json({ error: 'No hay una votación de desempate activa en este momento.' })
    }

    const round = getLatestTiebreakRound(db, poll.id)
    if (!round || round.status !== 'active') {
      return res.status(409).json({ error: 'Esta ronda de desempate ya finalizó.' })
    }

    const { memberId, sessionToken, editCode, rankedSongIds } = req.body || {}
    const member = db
      .prepare('SELECT * FROM members WHERE poll_id = ? AND id = ?')
      .get(poll.id, memberId)
    if (!member) return res.status(404).json({ error: 'Miembro no encontrado.' })

    const access = verifyMemberAccess({ poll, member, sessionToken, editCode })
    if (!access.ok) {
      return res.status(403).json({ error: access.message, reason: access.reason })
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
      return res.status(400).json({ error: validation.errors[0], errors: validation.errors })
    }

    const now = new Date().toISOString()
    const token = member.session_token || generateSessionToken()

    runInTransaction(db, () => {
      db.prepare('DELETE FROM tiebreak_ballots WHERE tiebreak_round_id = ? AND member_id = ?').run(
        round.id,
        member.id
      )

      const insertTb = db.prepare(
        `INSERT INTO tiebreak_ballots (
          id, tiebreak_round_id, poll_id, member_id, song_id, rank_position, points, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      for (const entry of validation.entries) {
        insertTb.run(
          generateId('tbb'),
          round.id,
          poll.id,
          member.id,
          entry.songId,
          entry.rankPosition,
          entry.points,
          now
        )
      }

      db.prepare(
        `INSERT INTO tiebreak_submissions (tiebreak_round_id, member_id, status, submitted_at)
         VALUES (?, ?, 'submitted', ?)
         ON CONFLICT(tiebreak_round_id, member_id)
         DO UPDATE SET status = 'submitted', submitted_at = excluded.submitted_at`
      ).run(round.id, member.id, now)

      db.prepare('UPDATE members SET session_token = ? WHERE id = ?').run(token, member.id)

      // Check if all eligible voters in this tiebreak have submitted
      const allMembers = getPollMembers(db, poll.id)
      const eligibility = getTiebreakMemberEligibility({ members: allMembers, tiedSongIds, songs })
      const eligibleIds = eligibility.filter((e) => e.canVote).map((e) => e.memberId)

      const subs = db
        .prepare("SELECT member_id FROM tiebreak_submissions WHERE tiebreak_round_id = ? AND status = 'submitted'")
        .all(round.id)
      const submittedSet = new Set(subs.map((s) => s.member_id))

      const allEligibleDone = eligibleIds.every((id) => submittedSet.has(id))

      if (allEligibleDone) {
        const tbBallots = db
          .prepare('SELECT * FROM tiebreak_ballots WHERE tiebreak_round_id = ?')
          .all(round.id)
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
          // Resolve this round as partial & create next tiebreak round
          db.prepare(
            `UPDATE tiebreak_rounds
             SET status = 'completed', resolved_winner_ids = ?, completed_at = ?
             WHERE id = ?`
          ).run(JSON.stringify(nextTie.lockedInSongIds), now, round.id)

          const newLockedIn = [...previousLockedIn, ...nextTie.lockedInSongIds]
          db.prepare(
            `INSERT INTO tiebreak_rounds (
              id, poll_id, round_number, status, slots_remaining, cutoff_score,
              locked_in_song_ids, tied_song_ids, created_at
            ) VALUES (?, ?, ?, 'pending', ?, ?, ?, ?, ?)`
          ).run(
            generateId('tb'),
            poll.id,
            round.round_number + 1,
            nextTie.slotsRemaining,
            nextTie.cutoffScore,
            JSON.stringify(newLockedIn),
            JSON.stringify(nextTie.tiedSongIds),
            now
          )
          db.prepare("UPDATE polls SET status = 'tiebreak_pending' WHERE id = ?").run(poll.id)
        } else {
          // Tie completely resolved!
          db.prepare(
            `UPDATE tiebreak_rounds
             SET status = 'completed', resolved_winner_ids = ?, completed_at = ?
             WHERE id = ?`
          ).run(JSON.stringify(nextTie.lockedInSongIds), now, round.id)

          db.prepare("UPDATE polls SET status = 'completed', completed_at = ? WHERE id = ?").run(
            now,
            poll.id
          )
        }
      }
    })

    const updatedPoll = getPollBySlug(db, poll.slug)
    res.json({
      sessionToken: token,
      editCode: member.edit_code,
      state: buildPollStatePayload(db, updatedPoll, member.id, token),
    })
  })

  // Fallback transparent draw ONLY when 0 members are eligible to vote due to authorship restriction
  router.post('/polls/:slug/tiebreak/resolve-draw', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) return res.status(404).json({ error: 'Votación no encontrada.' })

    const round = getLatestTiebreakRound(db, poll.id)
    if (!round || round.status === 'completed') {
      return res.status(409).json({ error: 'No hay un desempate abierto para resolver.' })
    }

    const members = getPollMembers(db, poll.id)
    const songs = getPollSongs(db, poll.id)
    const tiedSongIds = JSON.parse(round.tied_song_ids)
    const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })
    const eligibleCount = eligibility.filter((e) => e.canVote).length

    if (eligibleCount > 0) {
      return res.status(400).json({
        error: 'Existen miembros elegibles para votar el desempate; debe resolverse mediante votación ciega.',
      })
    }

    const shuffled = [...tiedSongIds].sort(() => crypto.randomInt(-1, 2))
    const winners = shuffled.slice(0, round.slots_remaining)
    const now = new Date().toISOString()

    runInTransaction(db, () => {
      db.prepare(
        `UPDATE tiebreak_rounds
         SET status = 'completed', resolved_winner_ids = ?, resolution_method = 'draw', completed_at = ?
         WHERE id = ?`
      ).run(JSON.stringify(winners), now, round.id)

      db.prepare("UPDATE polls SET status = 'completed', completed_at = ? WHERE id = ?").run(
        now,
        poll.id
      )
    })

    const updatedPoll = getPollBySlug(db, poll.slug)
    res.json({ state: buildPollStatePayload(db, updatedPoll) })
  })

  // Results & Full Transparency Audit — STRICTLY LOCKED until status === 'completed'!
  router.get('/polls/:slug/results', (req, res) => {
    const poll = getPollBySlug(db, req.params.slug)
    if (!poll) {
      return res.status(404).json({ error: 'Votación no encontrada.' })
    }

    const members = getPollMembers(db, poll.id)
    const proposalsDone = members.filter((m) => m.proposals_submitted).length
    const votesDone = members.filter((m) => m.vote_submitted).length

    if (poll.status !== 'completed') {
      return res.status(423).json({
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
            .filter((m) => (poll.status === 'proposals' ? !m.proposals_submitted : !m.vote_submitted))
            .map((m) => m.name),
        },
        message:
          'Los resultados están bloqueados por privacidad hasta que todos los miembros completen la votación y se resuelva cualquier desempate.',
      })
    }

    const songs = getPollSongs(db, poll.id)
    const mainBallots = db.prepare('SELECT * FROM ballots WHERE poll_id = ?').all(poll.id)
    const tiebreakRounds = db
      .prepare('SELECT * FROM tiebreak_rounds WHERE poll_id = ? ORDER BY round_number ASC')
      .all(poll.id)
    const tiebreakBallots = db
      .prepare('SELECT * FROM tiebreak_ballots WHERE poll_id = ?')
      .all(poll.id)

    const audit = buildFinalAudit({
      poll,
      members,
      songs,
      mainBallots,
      tiebreakRounds,
      tiebreakBallots,
    })

    res.json({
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
    })
  })

  return router
}
