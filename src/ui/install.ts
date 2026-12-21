import { useSyncExternalStore } from 'react';

/**
 * Descarga e instalación del juego desde el navegador.
 * El navegador ofrece la instalación (beforeinstallprompt) una sola vez y puede hacerlo antes de que salga el menú,
 * así que se guarda aquí desde el arranque.
 */
interface BIPEvent extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: BIPEvent | null = null;
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());

const nav = navigator as unknown as { standalone?: boolean };
/** Ya es la app (APK o acceso directo). Se mira al arrancar: después, jugar a pantalla completa daría el mismo resultado. */
const isApp = !!(window as unknown as { Capacitor?: unknown }).Capacitor
  || window.matchMedia('(display-mode: standalone)').matches || window.matchMedia('(display-mode: fullscreen)').matches || !!nav.standalone;

export type Platform = 'android' | 'ios' | 'pc';
export const platform: Platform = /android/i.test(navigator.userAgent) ? 'android'
  // el iPad se presenta como un Mac, pero con pantalla táctil
  : /iphone|ipad|ipod/i.test(navigator.userAgent) || (/macintosh/i.test(navigator.userAgent) && navigator.maxTouchPoints > 1) ? 'ios' : 'pc';

/** Se está jugando en el navegador: hay algo que descargar. */
export const inBrowser = !isApp;
/** APK más reciente: lo publica GitHub Actions en la release «apk» con cada cambio (enlace fijo). */
export const APK_URL = `https://github.com/${__REPO__}/releases/download/apk/gorilas-quijotes-rugby.apk`;

export function watchInstall() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as BIPEvent; emit(); });
  window.addEventListener('appinstalled', () => { deferred = null; markPop(); emit(); });
}

/** Instalación que ofrece el navegador (null si este navegador no la tiene). */
export function useInstallPrompt() {
  const ev = useSyncExternalStore((f) => { subs.add(f); return () => { subs.delete(f); }; }, () => deferred);
  return ev && (async () => { await ev.prompt(); deferred = null; emit(); });
}

/** El aviso sale una vez por visita; al cerrarlo queda el botón «Descargar» del menú. */
const KEY = 'gqj_aviso_descarga';
export function popPending(): boolean {
  if (!inBrowser) return false;
  try { return sessionStorage.getItem(KEY) === null; } catch { return true; }
}
export function markPop() { try { sessionStorage.setItem(KEY, '1'); } catch { /* sin almacenamiento */ } }
