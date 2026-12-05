import { Capacitor } from '@capacitor/core'

export function isNativeApp() {
  return Capacitor.isNativePlatform()
}

export function getPlatform() {
  return Capacitor.getPlatform() // 'ios' | 'android' | 'web'
}

/**
 * Initializes native iOS/Android integrations (status bar, splash screen,
 * Android hardware back button, and Universal/App deep links).
 * Safely no-ops on regular web browsers.
 */
export async function initNativeBridge({ onDeepLinkRoute, onHardwareBack }) {
  if (!isNativeApp()) return () => {}

  const cleanups = []

  try {
    const [{ StatusBar, Style }, { SplashScreen }, { App }] = await Promise.all([
      import('@capacitor/status-bar'),
      import('@capacitor/splash-screen'),
      import('@capacitor/app'),
    ])

    await StatusBar.setStyle({ style: Style.Light }).catch(() => {})
    if (getPlatform() === 'android') {
      await StatusBar.setBackgroundColor({ color: '#F5F8FC' }).catch(() => {})
    }
    await SplashScreen.hide().catch(() => {})

    // Deep links: https://tu-dominio.com/v/slug, /r/slug, or #/v/slug -> navigate inside SPA
    const urlListener = await App.addListener('appUrlOpen', ({ url }) => {
      try {
        const parsed = new URL(url)
        const hashPath = parsed.hash ? parsed.hash.replace(/^#/, '') : ''
        if (hashPath.startsWith('/v/') || hashPath.startsWith('/r/')) {
          onDeepLinkRoute?.(hashPath)
        } else if (
          parsed.pathname &&
          (parsed.pathname.startsWith('/v/') || parsed.pathname.startsWith('/r/'))
        ) {
          onDeepLinkRoute?.(parsed.pathname)
        }
      } catch {
        // Ignore malformed deep link
      }
    })
    cleanups.push(() => urlListener.remove())

    // Android hardware back button navigates within the SPA before exiting
    const backListener = await App.addListener('backButton', ({ canGoBack }) => {
      const handled = onHardwareBack?.()
      if (!handled && canGoBack) {
        window.history.back()
      } else if (!handled) {
        App.exitApp()
      }
    })
    cleanups.push(() => backListener.remove())
  } catch {
    // Gracefully ignore if plugins aren't registered in current environment
  }

  return () => {
    cleanups.forEach((fn) => {
      try {
        fn()
      } catch {
        // Ignore cleanup errors
      }
    })
  }
}

/**
 * Native iOS/Android share sheet with graceful fallback to Web Share API.
 */
export async function shareNative({ title, text, url }) {
  if (isNativeApp()) {
    try {
      const { Share } = await import('@capacitor/share')
      await Share.share({
        title,
        text,
        url,
        dialogTitle: 'Compartir enlace de Compás',
      })
      return true
    } catch {
      return false
    }
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text, url })
      return true
    } catch {
      return false
    }
  }
  return false
}
