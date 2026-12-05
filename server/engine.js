/**
 * Pure domain logic for Compás band song proposal & blind ranked-choice voting.
 */

export function normalizeText(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

export function validatePollConfig(input) {
  const errors = []
  const title = String(input?.title || '').trim()
  const description = String(input?.description || '').trim().slice(0, 400)

  if (title.length < 2 || title.length > 100) {
    errors.push('El nombre de la votación debe tener entre 2 y 100 caracteres.')
  }

  const rawMembers = Array.isArray(input?.members) ? input.members : []
  const members = rawMembers.map((m) => String(m || '').trim()).filter(Boolean)

  if (members.length < 2 || members.length > 25) {
    errors.push('La votación debe tener entre 2 y 25 miembros.')
  }

  const seenNames = new Set()
  for (const name of members) {
    if (name.length > 48) {
      errors.push(`El nombre "${name}" es demasiado largo (máximo 48 caracteres).`)
    }
    const key = normalizeText(name)
    if (seenNames.has(key)) {
      errors.push(`El nombre de miembro "${name}" está repetido. Cada miembro debe tener un identificador único.`)
    }
    seenNames.add(key)
  }

  const N = members.length
  const proposalsPerMember = Number(input?.proposalsPerMember)
  const winnersCount = Number(input?.winnersCount)

  if (!Number.isInteger(proposalsPerMember) || proposalsPerMember < 1 || proposalsPerMember > 10) {
    errors.push('El número de propuestas por miembro debe ser un entero entre 1 y 10.')
  }

  const totalSongs = N * proposalsPerMember
  const maxRankable = Math.max(0, (N - 1) * proposalsPerMember)
  const rankCount =
    input?.rankCount === undefined || input?.rankCount === null || input?.rankCount === ''
      ? maxRankable
      : Number(input.rankCount)

  if (!Number.isInteger(rankCount) || rankCount < 1 || rankCount > maxRankable) {
    errors.push(
      `El número de canciones a rankear debe estar entre 1 y ${maxRankable} (como cada miembro no puede votar sus ${proposalsPerMember} propuestas propias, tiene ${maxRankable} canciones elegibles).`
    )
  }

  if (!Number.isInteger(winnersCount) || winnersCount < 1 || winnersCount >= totalSongs) {
    errors.push(
      `El número de canciones seleccionadas debe estar entre 1 y ${Math.max(1, totalSongs - 1)} (sobre un total de ${totalSongs} propuestas).`
    )
  }

  return {
    valid: errors.length === 0,
    errors,
    data: {
      title,
      description,
      members,
      memberCount: N,
      proposalsPerMember,
      rankCount,
      winnersCount,
      totalSongs,
      maxRankable,
    },
  }
}

export function validateProposals({ proposals, expectedCount, existingOtherSongs = [] }) {
  const errors = []
  if (!Array.isArray(proposals) || proposals.length !== expectedCount) {
    return {
      valid: false,
      errors: [`Debes añadir exactamente ${expectedCount} canciones propuestas.`],
      cleaned: [],
    }
  }

  const otherKeys = new Set(
    existingOtherSongs.map((s) => `${normalizeText(s.title)}::${normalizeText(s.artist)}`)
  )
  const otherTitles = new Set(existingOtherSongs.map((s) => normalizeText(s.title)))

  const localKeys = new Set()
  const cleaned = []

  proposals.forEach((item, idx) => {
    const title = String(item?.title || '').trim()
    const artist = String(item?.artist || '').trim()
    const note = String(item?.note || '').trim().slice(0, 240)

    if (title.length < 1 || title.length > 120) {
      errors.push(`La propuesta #${idx + 1} debe incluir un título de canción (máx. 120 caracteres).`)
      return
    }
    if (artist.length > 100) {
      errors.push(`El artista de la propuesta #${idx + 1} es demasiado largo (máx. 100 caracteres).`)
      return
    }

    const normTitle = normalizeText(title)
    const key = `${normTitle}::${normalizeText(artist)}`

    if (localKeys.has(key) || localKeys.has(`${normTitle}::`)) {
      errors.push(`Has repetido la canción "${title}" en tus propuestas.`)
      return
    }
    localKeys.add(key)
    localKeys.add(`${normTitle}::`)

    if (otherKeys.has(key) || (artist === '' && otherTitles.has(normTitle))) {
      errors.push(`La canción "${title}"${artist ? ` de ${artist}` : ''} ya fue propuesta por otro miembro de la banda.`)
      return
    }

    cleaned.push({ title, artist, note })
  })

  return {
    valid: errors.length === 0,
    errors,
    cleaned,
  }
}

export function validateMainBallot({ memberId, rankedSongIds, songs, rankCount }) {
  const errors = []
  if (!Array.isArray(rankedSongIds) || rankedSongIds.length !== rankCount) {
    errors.push(`Debes ordenar exactamente ${rankCount} canciones de mayor a menor preferencia.`)
    return { valid: false, errors, entries: [] }
  }

  const songMap = new Map(songs.map((s) => [s.id, s]))
  const seen = new Set()
  const entries = []

  for (let i = 0; i < rankedSongIds.length; i++) {
    const songId = rankedSongIds[i]
    const song = songMap.get(songId)
    if (!song) {
      errors.push(`La canción en la posición #${i + 1} no pertenece a esta votación.`)
      continue
    }
    if (seen.has(songId)) {
      errors.push(`La canción "${song.title}" aparece repetida en tu ranking.`)
      continue
    }
    if (song.proposed_by_member_id === memberId) {
      errors.push(`No puedes votar ni rankear tu propia propuesta ("${song.title}").`)
      continue
    }
    seen.add(songId)
    const rankPosition = i + 1
    const points = rankCount - i
    entries.push({ songId, rankPosition, points })
  }

  return {
    valid: errors.length === 0,
    errors,
    entries,
  }
}

/**
 * Computes Round 1 scores and complete member-by-member breakdown.
 */
export function computeMainRoundScores({ songs, members, ballots, rankCount }) {
  const memberById = new Map(members.map((m) => [m.id, m]))
  const ballotMap = new Map()
  for (const b of ballots) {
    ballotMap.set(`${b.member_id}::${b.song_id}`, b)
  }

  const scoredSongs = songs.map((song) => {
    const author = memberById.get(song.proposed_by_member_id)
    let totalPoints = 0
    let votesReceived = 0
    let firstPlaceVotes = 0
    const breakdown = []

    for (const member of members) {
      const isOwn = song.proposed_by_member_id === member.id
      if (isOwn) {
        breakdown.push({
          memberId: member.id,
          memberName: member.name,
          isOwn: true,
          rank: null,
          points: 0,
        })
      } else {
        const ballot = ballotMap.get(`${member.id}::${song.id}`)
        const pts = ballot ? ballot.points : 0
        const rank = ballot ? ballot.rank_position : null
        totalPoints += pts
        if (ballot) {
          votesReceived += 1
          if (rank === 1) firstPlaceVotes += 1
        }
        breakdown.push({
          memberId: member.id,
          memberName: member.name,
          isOwn: false,
          rank,
          points: pts,
        })
      }
    }

    return {
      songId: song.id,
      title: song.title,
      artist: song.artist,
      note: song.note,
      proposedByMemberId: song.proposed_by_member_id,
      proposedByName: author ? author.name : '',
      totalPoints,
      votesReceived,
      firstPlaceVotes,
      maxPossiblePoints: (members.length - 1) * rankCount,
      breakdown,
    }
  })

  // Sort deterministically by totalPoints DESC, then title ASC for display stability
  scoredSongs.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints
    return a.title.localeCompare(b.title, 'es')
  })

  return scoredSongs
}

/**
 * Checks whether there is a score tie straddling the K-winners cut line.
 */
export function detectCutLineTie({ scoredSongs, winnersCount }) {
  if (winnersCount >= scoredSongs.length || winnersCount <= 0) {
    return {
      hasTie: false,
      cutoffScore: null,
      lockedInSongIds: scoredSongs.slice(0, winnersCount).map((s) => s.songId),
      tiedSongIds: [],
      slotsRemaining: 0,
    }
  }

  const lastInScore = scoredSongs[winnersCount - 1].totalPoints
  const firstOutScore = scoredSongs[winnersCount].totalPoints

  if (lastInScore !== firstOutScore) {
    return {
      hasTie: false,
      cutoffScore: lastInScore,
      lockedInSongIds: scoredSongs.slice(0, winnersCount).map((s) => s.songId),
      tiedSongIds: [],
      slotsRemaining: 0,
    }
  }

  const cutoffScore = lastInScore
  const lockedInSongIds = scoredSongs
    .filter((s) => s.totalPoints > cutoffScore)
    .map((s) => s.songId)
  const tiedSongIds = scoredSongs
    .filter((s) => s.totalPoints === cutoffScore)
    .map((s) => s.songId)
  const slotsRemaining = winnersCount - lockedInSongIds.length

  return {
    hasTie: true,
    cutoffScore,
    lockedInSongIds,
    tiedSongIds,
    slotsRemaining,
  }
}

/**
 * Determines which members can vote in a tiebreak round under the authorship rule.
 * A member cannot vote for their own song; if they have fewer than 2 eligible songs left,
 * they cannot express a preference between two non-own songs and are automatically exempt.
 */
export function getTiebreakMemberEligibility({ members, tiedSongIds, songs }) {
  const tiedSet = new Set(tiedSongIds)
  const tiedSongs = songs.filter((s) => tiedSet.has(s.id))

  return members.map((member) => {
    const eligibleSongs = tiedSongs.filter((s) => s.proposed_by_member_id !== member.id)
    const ownTiedSongs = tiedSongs.filter((s) => s.proposed_by_member_id === member.id)
    const canVote = eligibleSongs.length >= 2

    let exemptReason = null
    if (!canVote) {
      if (ownTiedSongs.length > 0 && eligibleSongs.length === 1) {
        exemptReason =
          'Una de las 2 canciones empatadas es tuya; al no poder votarte ni comparar al menos dos candidatas ajenas, quedas exento automáticamente para mantener la equidad.'
      } else if (eligibleSongs.length === 0) {
        exemptReason =
          'Todas las canciones empatadas en esta ronda son propuestas tuyas; quedas exento automáticamente.'
      }
    }

    return {
      memberId: member.id,
      memberName: member.name,
      canVote,
      exempt: !canVote,
      exemptReason,
      eligibleSongIds: eligibleSongs.map((s) => s.id),
      ownTiedSongIds: ownTiedSongs.map((s) => s.id),
    }
  })
}

export function validateTiebreakBallot({ memberId, rankedSongIds, tiedSongIds, songs }) {
  const errors = []
  const tiedSet = new Set(tiedSongIds)
  const eligibleSongs = songs.filter(
    (s) => tiedSet.has(s.id) && s.proposed_by_member_id !== memberId
  )

  if (eligibleSongs.length < 2) {
    return {
      valid: false,
      errors: ['Estás exento de votar en esta ronda de desempate por restricción de autoría.'],
      entries: [],
    }
  }

  if (!Array.isArray(rankedSongIds) || rankedSongIds.length !== eligibleSongs.length) {
    return {
      valid: false,
      errors: [
        `Debes ordenar tus ${eligibleSongs.length} canciones elegibles del desempate de mayor a menor preferencia.`,
      ],
      entries: [],
    }
  }

  const eligibleMap = new Map(eligibleSongs.map((s) => [s.id, s]))
  const seen = new Set()
  const entries = []

  for (let i = 0; i < rankedSongIds.length; i++) {
    const songId = rankedSongIds[i]
    if (!eligibleMap.has(songId)) {
      errors.push(`La canción en la posición #${i + 1} no es elegible para tu voto de desempate.`)
      continue
    }
    if (seen.has(songId)) {
      errors.push('Hay una canción repetida en tu papeleta de desempate.')
      continue
    }
    seen.add(songId)
    entries.push({
      songId,
      rankPosition: i + 1,
      points: eligibleSongs.length - i,
    })
  }

  return {
    valid: errors.length === 0,
    errors,
    entries,
  }
}

export function computeTiebreakScores({ tiedSongIds, songs, members, ballots, eligibility }) {
  const tiedSet = new Set(tiedSongIds)
  const tiedSongs = songs.filter((s) => tiedSet.has(s.id))
  const memberById = new Map(members.map((m) => [m.id, m]))
  const eligibilityById = new Map(eligibility.map((e) => [e.memberId, e]))
  const ballotMap = new Map()
  for (const b of ballots) {
    ballotMap.set(`${b.member_id}::${b.song_id}`, b)
  }

  const scored = tiedSongs.map((song) => {
    const author = memberById.get(song.proposed_by_member_id)
    let totalPoints = 0
    let firstPlaceVotes = 0
    const breakdown = []

    for (const member of members) {
      const isOwn = song.proposed_by_member_id === member.id
      const elig = eligibilityById.get(member.id)
      if (isOwn) {
        breakdown.push({
          memberId: member.id,
          memberName: member.name,
          isOwn: true,
          exempt: elig?.exempt ?? false,
          rank: null,
          points: 0,
        })
      } else if (elig?.exempt) {
        breakdown.push({
          memberId: member.id,
          memberName: member.name,
          isOwn: false,
          exempt: true,
          rank: null,
          points: 0,
        })
      } else {
        const ballot = ballotMap.get(`${member.id}::${song.id}`)
        const pts = ballot ? ballot.points : 0
        const rank = ballot ? ballot.rank_position : null
        totalPoints += pts
        if (rank === 1) firstPlaceVotes += 1
        breakdown.push({
          memberId: member.id,
          memberName: member.name,
          isOwn: false,
          exempt: false,
          rank,
          points: pts,
        })
      }
    }

    return {
      songId: song.id,
      title: song.title,
      artist: song.artist,
      proposedByMemberId: song.proposed_by_member_id,
      proposedByName: author ? author.name : '',
      totalPoints,
      firstPlaceVotes,
      breakdown,
    }
  })

  scored.sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints
    return a.title.localeCompare(b.title, 'es')
  })

  return scored
}

/**
 * Builds the complete, verifiable final ranking and transparency audit once completed.
 */
export function buildFinalAudit({
  poll,
  members,
  songs,
  mainBallots,
  tiebreakRounds,
  tiebreakBallots,
}) {
  const mainScored = computeMainRoundScores({
    songs,
    members,
    ballots: mainBallots,
    rankCount: poll.rank_count,
  })

  const ballotsByRound = new Map()
  for (const b of tiebreakBallots) {
    if (!ballotsByRound.has(b.tiebreak_round_id)) {
      ballotsByRound.set(b.tiebreak_round_id, [])
    }
    ballotsByRound.get(b.tiebreak_round_id).push(b)
  }

  const tiebreakAudits = []
  const tiebreakScoreBySong = new Map() // songId -> array of round scores
  const finalWinnerSet = new Set()

  if (tiebreakRounds.length === 0) {
    mainScored.slice(0, poll.winners_count).forEach((s) => finalWinnerSet.add(s.songId))
  } else {
    for (const round of tiebreakRounds) {
      const tiedSongIds = JSON.parse(round.tied_song_ids)
      const lockedInSongIds = JSON.parse(round.locked_in_song_ids)
      const resolvedWinnerIds = round.resolved_winner_ids
        ? JSON.parse(round.resolved_winner_ids)
        : []
      const eligibility = getTiebreakMemberEligibility({ members, tiedSongIds, songs })
      const roundBallots = ballotsByRound.get(round.id) || []
      const scoredTied = computeTiebreakScores({
        tiedSongIds,
        songs,
        members,
        ballots: roundBallots,
        eligibility,
      })

      for (const s of scoredTied) {
        if (!tiebreakScoreBySong.has(s.songId)) tiebreakScoreBySong.set(s.songId, [])
        tiebreakScoreBySong.get(s.songId).push({
          roundNumber: round.round_number,
          points: s.totalPoints,
        })
      }

      tiebreakAudits.push({
        id: round.id,
        roundNumber: round.round_number,
        status: round.status,
        slotsRemaining: round.slots_remaining,
        cutoffScore: round.cutoff_score,
        resolutionMethod: round.resolution_method || 'vote',
        lockedInSongIds,
        tiedSongIds,
        resolvedWinnerIds,
        eligibility,
        scoredSongs: scoredTied,
      })

      if (round.status === 'completed') {
        lockedInSongIds.forEach((id) => finalWinnerSet.add(id))
        resolvedWinnerIds.forEach((id) => finalWinnerSet.add(id))
      }
    }
  }

  // Final ordering:
  // 1) Main round points DESC
  // 2) Selected by tiebreak first (if tied in main round)
  // 3) Tiebreak round points DESC in order of rounds
  // 4) Title ASC
  const rankedSongs = [...mainScored].sort((a, b) => {
    if (b.totalPoints !== a.totalPoints) return b.totalPoints - a.totalPoints
    const aWon = finalWinnerSet.has(a.songId) ? 1 : 0
    const bWon = finalWinnerSet.has(b.songId) ? 1 : 0
    if (bWon !== aWon) return bWon - aWon

    const aTb = tiebreakScoreBySong.get(a.songId) || []
    const bTb = tiebreakScoreBySong.get(b.songId) || []
    const maxLen = Math.max(aTb.length, bTb.length)
    for (let i = 0; i < maxLen; i++) {
      const ap = aTb[i]?.points ?? -1
      const bp = bTb[i]?.points ?? -1
      if (bp !== ap) return bp - ap
    }
    return a.title.localeCompare(b.title, 'es')
  })

  const finalRanking = rankedSongs.map((song, index) => ({
    ...song,
    finalRank: index + 1,
    selected: finalWinnerSet.has(song.songId),
    decidedByTiebreak: tiebreakScoreBySong.has(song.songId),
    tiebreakScores: tiebreakScoreBySong.get(song.songId) || [],
  }))

  const proposalsByMember = members.map((member) => ({
    memberId: member.id,
    memberName: member.name,
    songs: songs
      .filter((s) => s.proposed_by_member_id === member.id)
      .map((s) => {
        const ranked = finalRanking.find((r) => r.songId === s.id)
        return {
          songId: s.id,
          title: s.title,
          artist: s.artist,
          note: s.note,
          finalRank: ranked?.finalRank ?? null,
          totalPoints: ranked?.totalPoints ?? 0,
          selected: ranked?.selected ?? false,
        }
      }),
  }))

  return {
    winnersCount: poll.winners_count,
    rankCount: poll.rank_count,
    proposalsPerMember: poll.proposals_per_member,
    memberCount: poll.member_count,
    selectedSongs: finalRanking.filter((s) => s.selected),
    finalRanking,
    proposalsByMember,
    tiebreaks: tiebreakAudits,
  }
}
