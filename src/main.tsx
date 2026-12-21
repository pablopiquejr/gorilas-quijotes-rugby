import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@fontsource/vt323/400.css';
import './styles.css';
import App from './App';
import { registerSW } from 'virtual:pwa-register';
import { requestPersistence } from './save/storage';
import { watchInstall } from './ui/install';

watchInstall();

// Actualización automática: busca versión nueva cada minuto y al volver a la app.
// Se aplica al pasar por el menú (App escucha 'gqj-update').
const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    (window as unknown as { __gqjApplyUpdate?: () => void }).__gqjApplyUpdate = () => updateSW(true);
    window.dispatchEvent(new Event('gqj-update'));
  },
  onRegisteredSW(_url, r) {
    if (!r) return;
    const check = () => { if (navigator.onLine) r.update().catch(() => {}); };
    setInterval(check, 60_000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  },
});
requestPersistence();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
