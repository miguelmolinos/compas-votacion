import { Check, Copy, ExternalLink, Mail, MessageCircle, Share2, Smartphone } from 'lucide-react'
import { useState } from 'react'
import { getPublicWebOrigin, isLocalOfflineMode } from '../api.js'
import { isNativeApp, shareNative } from '../native.js'

export default function ShareBar({
  slug,
  pollTitle,
  mode = 'participate', // 'participate' | 'results'
  onOpenResults,
}) {
  const [copied, setCopied] = useState(false)
  const localMode = isLocalOfflineMode()

  const origin = getPublicWebOrigin()
  const path = mode === 'results' ? `/r/${slug}` : `/v/${slug}`
  const fullUrl = `${origin}${path}`

  const shareText =
    mode === 'results'
      ? `Resultados y auditoría final de "${pollTitle}" en Compás: ${fullUrl}`
      : `¡Toca votar el repertorio! Entra aquí para proponer y votar en "${pollTitle}" (sin registro): ${fullUrl}`

  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`
  const mailUrl = `mailto:?subject=${encodeURIComponent(`Compás · ${pollTitle}`)}&body=${encodeURIComponent(shareText)}`

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(fullUrl)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    } catch {
      const el = document.createElement('textarea')
      el.value = fullUrl
      document.body.appendChild(el)
      el.select()
      document.execCommand('copy')
      document.body.removeChild(el)
      setCopied(true)
      setTimeout(() => setCopied(false), 2200)
    }
  }

  async function handleNativeShare() {
    await shareNative({
      title: `Compás · ${pollTitle}`,
      text: shareText,
      url: fullUrl,
    })
  }

  const canNativeShare =
    isNativeApp() || (typeof navigator !== 'undefined' && typeof navigator.share === 'function')

  if (localMode) {
    return (
      <div className="share-box" role="region" aria-label="Modo local en dispositivo">
        <div style={{ display: 'flex', alignItems: 'flex-start', gap: '0.6rem', minWidth: 0, flex: 1 }}>
          <Smartphone size={17} style={{ flexShrink: 0, color: 'var(--accent)', marginTop: 2 }} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '0.2rem' }}>
            <span style={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--ink-primary)' }}>
              Modo local en este teléfono (sin servidor externo)
            </span>
            <span style={{ fontSize: '0.78rem', color: 'var(--ink-secondary)' }}>
              Esta votación se guarda en tu dispositivo: puedes probar todo el flujo o pasar el móvil en el ensayo. Para compartir enlaces con otros teléfonos, configura el servidor HTTPS en <code>VITE_API_BASE_URL</code>.
            </span>
          </div>
        </div>

        {mode === 'participate' && onOpenResults && (
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={onOpenResults}
              title="Abrir vista de resultados"
            >
              <ExternalLink size={14} />
              Ver resultados
            </button>
          </div>
        )}
      </div>
    )
  }

  return (
    <div className="share-box" role="region" aria-label="Enlace compartible">
      <div style={{ display: 'flex', flexDirection: 'column', gap: '0.25rem', minWidth: 0, flex: 1 }}>
        <span style={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--ink-secondary)' }}>
          {mode === 'results'
            ? 'Enlace final de resultados y transparencia'
            : 'Enlace único de participación (sin registro)'}
        </span>
        <div className="share-url-display" title={fullUrl}>
          {fullUrl}
        </div>
      </div>

      <div className="row-wrap">
        <button
          id={`copy-link-${mode}-btn`}
          type="button"
          className={`btn btn-sm ${copied ? 'btn-success' : 'btn-dark'}`}
          onClick={handleCopy}
        >
          {copied ? <Check size={15} /> : <Copy size={15} />}
          {copied ? 'Copiado' : 'Copiar enlace'}
        </button>

        <a
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn btn-secondary btn-sm"
        >
          <MessageCircle size={15} />
          WhatsApp
        </a>

        <a href={mailUrl} className="btn btn-secondary btn-sm">
          <Mail size={15} />
          Correo
        </a>

        {canNativeShare && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleNativeShare}
          >
            <Share2 size={15} />
            Compartir
          </button>
        )}

        {mode === 'participate' && onOpenResults && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onOpenResults}
            title="Abrir vista de resultados"
          >
            <ExternalLink size={14} />
            Enlace resultados
          </button>
        )}
      </div>
    </div>
  )
}
