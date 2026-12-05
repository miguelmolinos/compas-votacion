import assert from 'node:assert/strict'
import test from 'node:test'
import { createFirestoreBackend } from '../src/firestoreBackend.js'

function createInMemoryFirestoreAdapter() {
  const docs = new Map()
  return {
    async listRecentPolls(maxCount = 20) {
      return [...docs.values()]
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .slice(0, maxCount)
        .map((d) => JSON.parse(JSON.stringify(d)))
    },
    async getPollDoc(slug) {
      const found = docs.get(slug)
      return found ? JSON.parse(JSON.stringify(found)) : null
    },
    async createPollDoc(slug, pollDoc) {
      docs.set(slug, JSON.parse(JSON.stringify(pollDoc)))
      return pollDoc
    },
    async mutatePollDoc(slug, updater) {
      const current = docs.get(slug)
      if (!current) {
        const err = new Error('Votación no encontrada.')
        err.status = 404
        throw err
      }
      const res = updater(JSON.parse(JSON.stringify(current)))
      if (res.write !== false) {
        docs.set(slug, JSON.parse(JSON.stringify(res.nextDoc)))
      }
      return res.response
    },
    _rawDocs: docs,
  }
}

test('firestoreBackend: enforces 18-key schema and full voting + tiebreak + audit lifecycle', async () => {
  const adapter = createInMemoryFirestoreAdapter()
  const backend = createFirestoreBackend(adapter)

  const created = await backend.createPoll({
    title: 'Repertorio Firestore',
    description: 'Sincronizado en la nube',
    members: ['Ana', 'Beto', 'Clara'],
    proposalsPerMember: 1,
    rankCount: 2,
    winnersCount: 1,
  })

  const slug = created.poll.slug
  const rawDoc = adapter._rawDocs.get(slug)
  assert.ok(rawDoc)

  const expectedKeys = [
    'ballots',
    'completed_at',
    'created_at',
    'description',
    'id',
    'is_demo',
    'member_count',
    'members',
    'proposals_per_member',
    'rank_count',
    'slug',
    'songs',
    'status',
    'tiebreak_ballots',
    'tiebreak_rounds',
    'tiebreak_submissions',
    'title',
    'winners_count',
  ]
  assert.deepEqual(Object.keys(rawDoc).sort(), expectedKeys)

  const [m0, m1, m2] = created.members
  const id0 = await backend.identify(slug, { memberId: m0.id })
  const id1 = await backend.identify(slug, { memberId: m1.id })
  const id2 = await backend.identify(slug, { memberId: m2.id })

  await backend.submitProposals(slug, {
    memberId: m0.id,
    sessionToken: id0.sessionToken,
    proposals: [{ title: 'Song 1', artist: 'Artist 1', note: '' }],
  })
  await backend.submitProposals(slug, {
    memberId: m1.id,
    sessionToken: id1.sessionToken,
    proposals: [{ title: 'Song 2', artist: 'Artist 2', note: '' }],
  })
  const readyState = await backend.submitProposals(slug, {
    memberId: m2.id,
    sessionToken: id2.sessionToken,
    proposals: [{ title: 'Song 3', artist: 'Artist 3', note: '' }],
  })
  assert.equal(readyState.state.poll.status, 'voting')

  const locked = await backend.getResults(slug)
  assert.equal(locked.locked, true)

  const songByTitle = new Map(readyState.state.songs.map((s) => [s.title, s.id]))
  const s1 = songByTitle.get('Song 1')
  const s2 = songByTitle.get('Song 2')
  const s3 = songByTitle.get('Song 3')

  // Vote so Song 1 wins cleanly (4 pts vs 3 pts vs 2 pts)
  await backend.submitVote(slug, {
    memberId: m0.id,
    sessionToken: id0.sessionToken,
    rankedSongIds: [s2, s3],
  })
  await backend.submitVote(slug, {
    memberId: m1.id,
    sessionToken: id1.sessionToken,
    rankedSongIds: [s1, s3],
  })
  const finalState = await backend.submitVote(slug, {
    memberId: m2.id,
    sessionToken: id2.sessionToken,
    rankedSongIds: [s1, s2],
  })
  assert.equal(finalState.state.poll.status, 'completed')

  const auditRes = await backend.getResults(slug)
  assert.equal(auditRes.locked, false)
  assert.equal(auditRes.audit.selectedSongs[0].title, 'Song 1')

  // Demo tiebreak scenario works too
  const tbDemo = await backend.createDemo('tiebreak-ready')
  const sofiaVote = await backend.submitVote(tbDemo.slug, {
    memberId: tbDemo.suggestedMemberId,
    rankedSongIds: tbDemo.suggestedSofiasTieRanking,
  })
  assert.equal(sofiaVote.state.poll.status, 'tiebreak_pending')
})
