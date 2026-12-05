# Guía para publicar Compás en Google Play y App Store

El proyecto **Compás** ya está preparado con **Capacitor (`android/` e `ios/`)**, iconos de tienda (`resources/icon.png` de `1024×1024`), soporte de áreas seguras (*notch* / barra de gestos), enlaces profundos (`/v/:slug` y `/r/:slug`) y hoja nativa de compartir.

---

## Paso 1 · Desplegar el backend HTTPS (para sincronizar votos entre móviles)

Como cada integrante vota desde su propio teléfono, el servidor Express + SQLite necesita una URL pública HTTPS:

1. **Opción más rápida (Render con disco persistente)**:
   - El repositorio incluye [`render.yaml`](./render.yaml) y [`Dockerfile`](./Dockerfile).
   - Entra en [render.com](https://render.com) → **New → Blueprint** → selecciona tu repositorio `compas-votacion`.
   - Render desplegará el servidor automáticamente con disco persistente SQLite en `/var/data/compas.sqlite` y te dará una URL tipo `https://compas-votacion.onrender.com`.
2. **Configura las variables antes de compilar las apps nativas**:
   Crea un archivo `.env.production` (o defínelas en **Settings → Variables** de GitHub Actions):
   ```bash
   VITE_API_BASE_URL=https://compas-votacion.onrender.com
   VITE_PUBLIC_WEB_URL=https://compas-votacion.onrender.com
   ```

---

## Paso 2 · Publicar en Google Play (Android)

### A) Compilación automática en la nube (sin instalar Android Studio)
- El workflow [`.github/workflows/ci-and-mobile.yml`](./.github/workflows/ci-and-mobile.yml) compila automáticamente en cada *push* a `main` tanto el **APK de prueba** como el **Android App Bundle (`.aab`)** listo para Google Play (descargable en la pestaña **Actions → Artifacts** de GitHub).

### B) Compilación y firma local con Android Studio
1. Sincroniza el proyecto web con Android:
   ```bash
   npm run build
   npx cap sync android
   npx cap open android
   ```
2. En **Android Studio**:
   - Menú **Build → Generate Signed App Bundle / APK → Android App Bundle (`.aab`)**.
   - Crea tu `keystore` (guárdalo en lugar seguro, **nunca** lo subas a Git).
   - Sube el `.aab` firmado a **Google Play Console** (cuenta de desarrollador de Google Play, pago único de \$25).
   - ID de paquete configurado: `com.miguelmolinos.compas` (puedes cambiarlo en `capacitor.config.json` si prefieres otro dominio).

---

## Paso 3 · Publicar en App Store (iOS)

> Nota: Apple requiere un Mac con **Xcode** (o un servicio CI en macOS) y una cuenta de **Apple Developer Program** (\$99/año).

1. En un Mac con Xcode y CocoaPods instalados:
   ```bash
   npm ci
   npm run build
   npx cap sync ios
   npx cap open ios
   ```
2. En **Xcode**:
   - Selecciona el target **App → Signing & Capabilities**.
   - Elige tu **Team** de Apple Developer y comprueba el Bundle Identifier (`com.miguelmolinos.compas`).
   - Selecciona **Any iOS Device (arm64)** y pulsa **Product → Archive**.
   - Desde el **Organizer**, pulsa **Distribute App → App Store Connect** para enviarlo a **TestFlight** (pruebas con tu banda en iPhone) y después a revisión de la App Store.

---

## Paso 4 · Enlaces compartibles que abren la app instalada (opcional)

- El puente nativo [`src/native.js`](./src/native.js) ya escucha enlaces `/v/:slug` y `/r/:slug`.
- Para que al tocar un enlace de WhatsApp se abra directamente la app instalada:
  - **Android (App Links)**: aloja `/.well-known/assetlinks.json` en tu dominio HTTPS con el SHA-256 de tu clave de Google Play.
  - **iOS (Universal Links)**: aloja `/.well-known/apple-app-site-association` en tu dominio y añade `Associated Domains` (`applinks:tu-dominio.com`) en Xcode.
