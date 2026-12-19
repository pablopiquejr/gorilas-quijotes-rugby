import React from 'react';
import ReactDOM from 'react-dom/client';
import '@fontsource/silkscreen/400.css';
import '@fontsource/silkscreen/700.css';
import '@fontsource/vt323/400.css';
import './styles.css';
import App from './App';
import { registerSW } from 'virtual:pwa-register';
import { requestPersistence } from './save/storage';

registerSW({ immediate: true });
requestPersistence();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
