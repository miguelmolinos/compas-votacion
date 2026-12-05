import assert from 'node:assert/strict'
import test from 'node:test'
import { createApp } from '../server/index.js'
import {
  computeMainRoundScores,
  detectCutLineTie,
  getTiebreakMemberEligibility,
  validateMainBallot,
  validatePollConfig,
} from '../server/engine.js'

test('validatePollConfig enforces authorship rank limit (N-1)*P', () => {
  const ok = validatePollConfig({
    title: 'Repertorio Ensayo',
    members: ['Laura', 'Carlos', 'Elena', 'David', 'Sofía'],
    proposalsPerMember: 2,
    rankCount: 8,
    winnersCount: 4,
  })
  assert.equal(ok.valid, true)
  assert.equal(ok.data.totalSongs, 10)
  assert.equal(ok.data.maxRankable, 8)

  const autoRank = validatePollConfig({
    title: 'Repertorio Ensayo',
    members: ['Laura', 'Carlos', 'Elena', 'David', 'Sofía'],
    proposalsPerMember: 2,
    winnersCount: 4,
  })
  assert.equal(autoRank.valid, true)
  assert.equal(autoRank.data.rankCount, 8)

  const invalidRank = validatePollConfig({
    title: 'Repertorio Ensayo',
    members: ['Laura', 'Carlos', 'Elena', 'David', 'Sofía'],
    proposalsPerMember: 2,
    rankCount: 9, // impossible since each member owns 2 of the 10 songs
    winnersCount: 4,
  })
  assert.equal(invalidRank.valid, false)
})

test('validateMainBallot strictly rejects voting for own songs', () => {
  const songs = [
    { id: 's1', title: 'Propia', proposed_by_member_id: 'm1' },
    { id: 's2', title: 'Ajena 1', proposed_by_member_id: 'm2' },
    { id: 's3', title: 'Ajena 2', proposed_by_member_id: 'm3' },
  ]

  const rejected = validateMainBallot({
    memberId: 'm1',
    rankedSongIds: ['s1', 's2'],
    songs,
    rankCount: 2,
  })
  assert.equal(rejected.valid, false)
  assert.match(rejected.errors[0], /propia propuesta/i)

  const accepted = validateMainBallot({
    memberId: 'm1',
    rankedSongIds: ['s2', 's3'],
    songs,
    rankCount: 2,
  })
  assert.equal(accepted.valid, true)
  assert.deepEqual(accepted.entries, [
    { songId: 's2', rankPosition: 1, points: 2 },
    { songId: 's3', rankPosition: 2, points: 1 },
  ])
})

test('cut-line tie detection and authorship exemption in tiebreak', () => {
  const members = [
    { id: 'm1', name: 'Laura' },
    { id: 'm2', name: 'Carlos' },
    { id: 'm3', name: 'Elena' },
    { id: 'm4', name: 'David' },
  ]
  const songs = [
    { id: 's1', title: 'A', artist: '', note: '', proposed_by_member_id: 'm1' },
    { id: 's2', title: 'B', artist: '', note: '', proposed_by_member_id: 'm2' },
    { id: 's3', title: 'C', artist: '', note: '', proposed_by_member_id: 'm3' },
    { id: 's4', title: 'D', artist: '', note: '', proposed_by_member_id: 'm4' },
  ]
  const ballots = [
    { member_id: 'm1', song_id: 's3', rank_position: 1, points: 3 },
    { member_id: 'm1', song_id: 's2', rank_position: 2, points: 2 },
    { member_id: 'm1', song_id: 's4', rank_position: 3, points: 1 },

    { member_id: 'm2', song_id: 's3', rank_position: 1, points: 3 },
    { member_id: 'm2', song_id: 's1', rank_position: 2, points: 2 },
    { member_id: 'm2', song_id: 's4', rank_position: 3, points: 1 },

    { member_id: 'm3', song_id: 's1', rank_position: 1, points: 3 },
    { member_id: 'm3', song_id: 's2', rank_position: 2, points: 2 },
    { member_id: 'm3', song_id: 's4', rank_position: 3, points: 1 },

    { member_id: 'm4', song_id: 's2', rank_position: 1, points: 3 },
    { member_id: 'm4', song_id: 's1', rank_position: 2, points: 2 },
    { member_id: 'm4', song_id: 's3', rank_position: 3, points: 1 },
  ]

  // s3: 3+3+1 = 7, s1: 2+3+2 = 7, s2: 2+2+3 = 7, s4: 3
  const scored = computeMainRoundScores({ songs, members, ballots, rankCount: 3 })
  const tie = detectCutLineTie({ scoredSongs: scored, winnersCount: 2 })
  assert.equal(tie.hasTie, true)
  assert.equal(tie.slotsRemaining, 2)
  assert.equal(tie.tiedSongIds.length, 3)

  // With 3 tied songs (m1, m2, m3 own one each), everyone has >= 2 eligible songs!
  const elig3 = getTiebreakMemberEligibility({ members, tiedSongIds: ['s1', 's2', 's3'], songs })
  assert.equal(elig3.every((e) => e.canVote), true)

  // With 2 tied songs (s1 owned by m1, s2 owned by m2), m1 and m2 are exempt; m3 and m4 vote!
  const elig2 = getTiebreakMemberEligibility({ members, tiedSongIds: ['s1', 's2'], songs })
  assert.equal(elig2.find((e) => e.memberId === 'm1').exempt, true)
  assert.equal(elig2.find((e) => e.memberId === 'm2').exempt, true)
  assert.equal(elig2.find((e) => e.memberId === 'm3').canVote, true)
  assert.equal(elig2.find((e) => e.memberId === 'm4').canVote, true)
})

test('end-to-end HTTP flow: blind privacy lock, tiebreak, and final audit', async () => {
  const { app, db } = createApp(':memory:')
  const server = app.listen(0)
  const port = server.address().port
  const base = `http://127.0.0.1:${port}`

  try {
    // 1. Create tiebreak-ready demo (4 of 5 votes cast)
    const demoRes = await fetch(`${base}/api/demos`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario: 'tiebreak-ready' }),
    })
    assert.equal(demoRes.status, 201)
    const demo = await demoRes.json()

    // 2. Results MUST be locked (423) while 5th member has not voted!
    const lockedRes = await fetch(`${base}/api/polls/${demo.slug}/results`)
    assert.equal(lockedRes.status, 423)
    const lockedBody = await lockedRes.json()
    assert.equal(lockedBody.locked, true)
    assert.equal(lockedBody.progress.votesDone, 4)

    // 3. Public poll payload MUST NOT expose scores or other members' ballots
    const stateRes = await fetch(`${base}/api/polls/${demo.slug}`)
    const state = await stateRes.json()
    assert.equal(state.poll.status, 'voting')
    assert.equal(state.progress.resultsUnlocked, false)
    assert.equal(state.songs.every((s) => s.proposedByMemberId === undefined), true)

    // 4. Cast 5th vote (Sofía) with engineered ranking -> triggers cut-line tie!
    const voteRes = await fetch(`${base}/api/polls/${demo.slug}/vote`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        memberId: demo.suggestedMemberId,
        rankedSongIds: demo.suggestedSofiasTieRanking,
      }),
    })
    assert.equal(voteRes.status, 200)
    const afterVote = await voteRes.json()
    assert.equal(afterVote.state.poll.status, 'tiebreak_pending')
    assert.equal(afterVote.state.tiebreak.tiedSongs.length, 2)
    assert.equal(afterVote.state.tiebreak.slotsRemaining, 1)

    // Results STILL locked during tiebreak!
    const stillLocked = await fetch(`${base}/api/polls/${demo.slug}/results`)
    assert.equal(stillLocked.status, 423)

    // 5. Launch tiebreak
    const startTb = await fetch(`${base}/api/polls/${demo.slug}/tiebreak/start`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
    })
    assert.equal(startTb.status, 200)
    const tbState = (await startTb.json()).state
    assert.equal(tbState.poll.status, 'tiebreak')
    assert.equal(tbState.tiebreak.eligibleVotersCount, 3) // Laura & Sofía exempt!

    // 6. Cast all 3 eligible tiebreak votes
    const [songA, songB] = tbState.tiebreak.tiedSongs.map((s) => s.id)
    const eligibleVoters = tbState.tiebreak.memberProgress.filter((m) => m.canVote)
    assert.equal(eligibleVoters.length, 3)

    for (let i = 0; i < eligibleVoters.length; i++) {
      const voter = eligibleVoters[i]
      const ranking = i === 1 ? [songB, songA] : [songA, songB]
      const r = await fetch(`${base}/api/polls/${demo.slug}/tiebreak/vote`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ memberId: voter.memberId, rankedSongIds: ranking }),
      })
      assert.equal(r.status, 200)
    }

    // 7. Results & full transparency audit MUST now be unlocked!
    const finalRes = await fetch(`${base}/api/polls/${demo.slug}/results`)
    assert.equal(finalRes.status, 200)
    const finalData = await finalRes.json()
    assert.equal(finalData.locked, false)
    assert.equal(finalData.audit.selectedSongs.length, 4)
    assert.equal(finalData.audit.tiebreaks.length, 1)
    assert.equal(finalData.audit.finalRanking.length, 10)
    // Verify sum of all points across all 10 songs = 5 voters * (8+7+6+5+4+3+2+1 = 36) = 180
    const sumPoints = finalData.audit.finalRanking.reduce((acc, s) => acc + s.totalPoints, 0)
    assert.equal(sumPoints, 180)
  } finally {
    server.close()
    db.close()
  }
})
