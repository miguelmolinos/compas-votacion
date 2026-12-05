import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

const DEFAULT_DB_DIR = path.resolve(process.cwd(), 'data')
const DEFAULT_DB_PATH = path.join(DEFAULT_DB_DIR, 'compas.sqlite')

let dbInstance = null

export function getDb(customPath) {
  if (dbInstance && !customPath) return dbInstance

  const dbPath = customPath || process.env.COMPAS_DB_PATH || DEFAULT_DB_PATH
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }

  const db = new DatabaseSync(dbPath)
  db.exec('PRAGMA journal_mode = WAL;')
  db.exec('PRAGMA foreign_keys = ON;')
  initSchema(db)

  if (!customPath) {
    dbInstance = db
  }
  return db
}

export function closeDb() {
  if (dbInstance) {
    dbInstance.close()
    dbInstance = null
  }
}

function initSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS polls (
      id TEXT PRIMARY KEY,
      slug TEXT UNIQUE NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      member_count INTEGER NOT NULL,
      proposals_per_member INTEGER NOT NULL,
      rank_count INTEGER NOT NULL,
      winners_count INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'proposals',
      is_demo INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS members (
      id TEXT PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      display_order INTEGER NOT NULL,
      edit_code TEXT NOT NULL,
      session_token TEXT,
      proposals_submitted INTEGER NOT NULL DEFAULT 0,
      proposals_submitted_at TEXT,
      vote_submitted INTEGER NOT NULL DEFAULT 0,
      vote_submitted_at TEXT
    );

    CREATE TABLE IF NOT EXISTS songs (
      id TEXT PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      proposed_by_member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      artist TEXT NOT NULL DEFAULT '',
      note TEXT NOT NULL DEFAULT '',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS ballots (
      id TEXT PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      rank_position INTEGER NOT NULL,
      points INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(poll_id, member_id, song_id),
      UNIQUE(poll_id, member_id, rank_position)
    );

    CREATE TABLE IF NOT EXISTS tiebreak_rounds (
      id TEXT PRIMARY KEY,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      slots_remaining INTEGER NOT NULL,
      cutoff_score INTEGER NOT NULL,
      locked_in_song_ids TEXT NOT NULL,
      tied_song_ids TEXT NOT NULL,
      resolved_winner_ids TEXT,
      resolution_method TEXT DEFAULT 'vote',
      created_at TEXT NOT NULL,
      started_at TEXT,
      completed_at TEXT,
      UNIQUE(poll_id, round_number)
    );

    CREATE TABLE IF NOT EXISTS tiebreak_ballots (
      id TEXT PRIMARY KEY,
      tiebreak_round_id TEXT NOT NULL REFERENCES tiebreak_rounds(id) ON DELETE CASCADE,
      poll_id TEXT NOT NULL REFERENCES polls(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      song_id TEXT NOT NULL REFERENCES songs(id) ON DELETE CASCADE,
      rank_position INTEGER NOT NULL,
      points INTEGER NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(tiebreak_round_id, member_id, song_id),
      UNIQUE(tiebreak_round_id, member_id, rank_position)
    );

    CREATE TABLE IF NOT EXISTS tiebreak_submissions (
      tiebreak_round_id TEXT NOT NULL REFERENCES tiebreak_rounds(id) ON DELETE CASCADE,
      member_id TEXT NOT NULL REFERENCES members(id) ON DELETE CASCADE,
      status TEXT NOT NULL,
      submitted_at TEXT NOT NULL,
      PRIMARY KEY(tiebreak_round_id, member_id)
    );

    CREATE INDEX IF NOT EXISTS idx_members_poll ON members(poll_id);
    CREATE INDEX IF NOT EXISTS idx_songs_poll ON songs(poll_id);
    CREATE INDEX IF NOT EXISTS idx_ballots_poll ON ballots(poll_id);
    CREATE INDEX IF NOT EXISTS idx_tiebreak_rounds_poll ON tiebreak_rounds(poll_id);
    CREATE INDEX IF NOT EXISTS idx_tiebreak_ballots_round ON tiebreak_ballots(tiebreak_round_id);
  `)
}

export function generateId(prefix = '') {
  const rand = crypto.randomBytes(8).toString('hex')
  return prefix ? `${prefix}_${rand}` : rand
}

export function generateSlug(title) {
  const base = String(title || 'votacion')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32) || 'votacion'
  const suffix = crypto.randomBytes(2).toString('hex')
  return `${base}-${suffix}`
}

export function generateEditCode() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let code = ''
  const bytes = crypto.randomBytes(4)
  for (let i = 0; i < 4; i++) {
    code += alphabet[bytes[i] % alphabet.length]
  }
  return code
}

export function generateSessionToken() {
  return crypto.randomBytes(16).toString('hex')
}

export function runInTransaction(db, fn) {
  db.exec('BEGIN IMMEDIATE;')
  try {
    const result = fn()
    db.exec('COMMIT;')
    return result
  } catch (err) {
    db.exec('ROLLBACK;')
    throw err
  }
}
