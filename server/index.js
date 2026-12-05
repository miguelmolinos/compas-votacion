import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import express from 'express'
import { getDb } from './db.js'
import { createApiRouter } from './routes.js'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT_DIR = path.resolve(__dirname, '..')
const DIST_DIR = path.join(ROOT_DIR, 'dist')

export function createApp(customDbPath) {
  const db = getDb(customDbPath)
  const app = express()

  app.disable('x-powered-by')
  app.use(express.json({ limit: '1mb' }))

  // CORS support for native Android/iOS Capacitor apps and cross-origin frontends
  const allowedOriginsEnv = (process.env.ALLOWED_ORIGINS || '*').trim()
  const allowedOriginList =
    allowedOriginsEnv === '*'
      ? null
      : allowedOriginsEnv.split(',').map((o) => o.trim()).filter(Boolean)

  app.use((req, res, next) => {
    const origin = req.headers.origin
    if (origin) {
      const isCapacitorOrigin =
        origin === 'capacitor://localhost' ||
        origin === 'ionic://localhost' ||
        origin === 'https://localhost' ||
        origin === 'http://localhost' ||
        origin.startsWith('http://localhost:') ||
        origin.startsWith('http://127.0.0.1:')

      if (!allowedOriginList || isCapacitorOrigin || allowedOriginList.includes(origin)) {
        res.setHeader('Access-Control-Allow-Origin', origin)
        res.setHeader('Vary', 'Origin')
      }
      res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS')
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, x-member-id, x-session-token'
      )
      if (req.method === 'OPTIONS') {
        return res.sendStatus(204)
      }
    }
    next()
  })

  app.use('/api', createApiRouter(db))

  // Serve built SPA in production or whenever dist/ exists
  if (fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
    app.use(express.static(DIST_DIR))
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api')) {
        return res.sendFile(path.join(DIST_DIR, 'index.html'))
      }
      next()
    })
  }

  // Unified JSON error handler
  app.use((err, _req, res, _next) => {
    console.error('[Compás API Error]', err)
    res.status(500).json({ error: 'Error interno del servidor. Inténtalo de nuevo.' })
  })

  return { app, db }
}

const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (isDirectRun) {
  const PORT = Number(process.env.PORT || 3000)
  const HOST = process.env.HOST || '0.0.0.0'
  const { app } = createApp()

  app.listen(PORT, HOST, () => {
    console.log(`Compás escuchando en http://${HOST}:${PORT}`)
  })
}
