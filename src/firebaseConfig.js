const env = import.meta.env || {}

// Public Firebase Web SDK configuration for Compás (project: compas-votacion-80081).
// Can be overridden via VITE_FIREBASE_* environment variables if targeting another project.
export const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY || 'AIzaSyBjaKMbp0jv2NFKs0Nlm-XkhILEWZ0MAjU',
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN || 'compas-votacion-80081.firebaseapp.com',
  projectId: env.VITE_FIREBASE_PROJECT_ID || 'compas-votacion-80081',
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET || 'compas-votacion-80081.firebasestorage.app',
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID || '981528633457',
  appId: env.VITE_FIREBASE_APP_ID || '1:981528633457:web:059c97c98c2add25a13bd0',
}

export function isFirebaseConfigured() {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId)
}
