import assert from 'node:assert/strict'
import test from 'node:test'
import { createLocalBackend } from '../src/localBackend.js'

function createMemoryStorage() {
  const store = new Map()
  return {
    getItem(key) {
      return store.has(key) ? store.get(key) : null
    },
    setItem(key, value) {
      store.set(key, String(value))
    },
  }
}

test('localBackend: full poll lifecycle with proposals, blind lock, tiebreak, and audit', async () => {
  const backend = createLocalBackend(createMemoryStorage())

  // Create poll with 3 members, 1 proposal each, rank 2, 1 winner
  const created = await backend.createPoll({
    title: 'Ensayo Local Móvil',
    description: 'Prueba offline en Android',
    members: ['Ana', 'Beto', 'Clara'],
    proposalsPerMember: 1,
    rankCount: 2,
    winnersCount: 1,
  })

  assert.ok(created.poll.slug)
  assert.equal(created.poll.status, 'proposals')
  assert.equal(created.members.length, 3)

  const slug = created.poll.slug
  const [m0, m1, m2] = created.members

  // Submit proposals for all 3 members
  const id0 = await backend.identify(slug, { memberId: m0.id })
  const p0 = await backend.submitProposals(slug, {
    memberId: m0.id,
    sessionToken: id0.sessionToken,
    proposals: [{ title: 'Tema A', artist: 'Banda A', note: '' }],
  })
  assert.equal(p0.state.poll.status, 'proposals')

  const id1 = await backend.identify(slug, { memberId: m1.id })
  await backend.submitProposals(slug, {
    memberId: m1.id,
    sessionToken: id1.sessionToken,
    proposals: [{ title: 'Tema B', artist: 'Banda B', note: '' }],
  })

  const id2 = await backend.identify(slug, { memberId: m2.id })
  const p2 = await backend.submitProposals(slug, {
    memberId: m2.id,
    sessionToken: id2.sessionToken,
    proposals: [{ title: 'Tema C', artist: 'Banda C', note: '' }],
  })
  assert.equal(p2.state.poll.status, 'voting')
  assert.equal(p2.state.songs.length, 3)

  // Results must stay locked before everyone votes
  const lockedRes = await backend.getResults(slug)
  assert.equal(lockedRes.locked, true)

  const songByTitle = new Map(p2.state.songs.map((s) => [s.title, s.id]))
  const sA = songByTitle.get('Tema A')
  const sB = songByTitle.get('Tema B')
  const sC = songByTitle.get('Tema C')

  // Reject self-voting
  await assert.rejects(
    () =>
      backend.submitVote(slug, {
        memberId: m0.id,
        sessionToken: id0.sessionToken,
        rankedSongIds: [sA, sB],
      }),
    /propia/i
  )

  // Create a tie between Tema A (3 pts) and Tema B (3 pts), Tema C (3 pts) -> or A=4?
  // Ana votes [B, C] (B:2, C:1)
  // Beto votes [A, C] (A:2, C:1)
  // Clara votes [A, B] (A:2, B:1) -> Totals: A=4, B=3, C=2 -> clean winner A!
  await backend.submitVote(slug, {
    memberId: m0.id,
    sessionToken: id0.sessionToken,
    rankedSongIds: [sB, sC],
  })
  await backend.submitVote(slug, {
    memberId: m1.id,
    sessionToken: id1.sessionToken,
    rankedSongIds: [sA, sC],
  })
  const finalVote = await backend.submitVote(slug, {
    memberId: m2.id,
    sessionToken: id2.sessionToken,
    rankedSongIds: [sA, sB],
  })

  assert.equal(finalVote.state.poll.status, 'completed')

  const results = await backend.getResults(slug)
  assert.equal(results.locked, false)
  assert.equal(results.audit.selectedSongs.length, 1)
  assert.equal(results.audit.selectedSongs[0].title, 'Tema A')

  const listed = await backend.listPolls()
  assert.equal(listed.polls.length, 1)
  assert.equal(listed.polls[0].slug, slug)
})

test('localBackend: demo scenarios create working polls including tiebreak-ready and completed-audit', async () => {
  const backend = createLocalBackend(createMemoryStorage())

  const demos = await backend.listDemos()
  assert.equal(demos.scenarios.length, 3)

  // Completed audit demo
  const completedDemo = await backend.createDemo('completed-audit')
  assert.ok(completedDemo.slug)
  const completedResults = await backend.getResults(completedDemo.slug)
  assert.equal(completedResults.locked, false)
  assert.equal(completedResults.audit.selectedSongs.length, 4)
  assert.equal(completedResults.audit.tiebreaks.length, 1)

  // Tiebreak-ready demo: Sofia submits suggested ranking -> triggers tiebreak_pending
  const tbDemo = await backend.createDemo('tiebreak-ready')
  const sofiaVote = await backend.submitVote(tbDemo.slug, {
    memberId: tbDemo.suggestedMemberId,
    rankedSongIds: tbDemo.suggestedSofiasTieRanking,
  })
  assert.equal(sofiaVote.state.poll.status, 'tiebreak_pending')
  assert.equal(sofiaVote.state.tiebreak.tiedSongs.length, 2)

  // Start tiebreak and have eligible voters resolve it
  const started = await backend.startTiebreak(tbDemo.slug, { memberId: tbDemo.suggestedMemberId })
  assert.equal(started.state.poll.status, 'tiebreak')

  const eligibleVoters = started.state.tiebreak.memberProgress.filter((m) => m.canVote)
  assert.equal(eligibleVoters.length, 3)

  const [song1, song2] = started.state.tiebreak.tiedSongs.map((s) => s.id)
  let lastState = null
  for (const voter of eligibleVoters) {
    const res = await backend.submitTiebreakVote(tbDemo.slug, {
      memberId: voter.memberId,
      rankedSongIds: [song1, song2],
    })
    lastState = res.state
  }
  assert.equal(lastState.poll.status, 'completed')

  const finalResults = await backend.getResults(tbDemo.slug)
  assert.equal(finalResults.locked, false)
  assert.equal(finalResults.audit.selectedSongs.length, 4)
})
