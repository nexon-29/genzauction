import './hooks/usePWAInstall';
import {createRoot} from 'react-dom/client';
import {registerSW} from 'virtual:pwa-register';
import App from './App.tsx';
import {ErrorBoundary} from './components/ErrorBoundary.tsx';
import './index.css';

// Register the PWA Service Worker safely in top-level browser windows (PC, Android, iOS)
if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
  let isEmbeddedIframe = false;
  try {
    isEmbeddedIframe = window.self !== window.top;
  } catch {
    isEmbeddedIframe = true;
  }

  if (!isEmbeddedIframe) {
    if (import.meta.env.DEV) {
      navigator.serviceWorker
        .register('/dev-sw.js?dev-sw', {scope: '/', type: 'classic'})
        .catch(() => {
          // Gracefully ignore environments where serviceWorker registration is restricted
        });
    } else {
      try {
        registerSW({
          immediate: true,
          onRegisterError() {
            // Gracefully ignore restricted sandbox/preview SW registration blocks
          },
        });
      } catch {
        // Ignore environments where serviceWorker registration is restricted
      }
    }
  }
}

createRoot(document.getElementById('root')!).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);
