import { APK_URL, platform, useInstallPrompt } from './install';
import { sfx } from '../game/audio';

const BASE = import.meta.env.BASE_URL;

/** Icono de compartir de iPhone (cuadrado con flecha hacia arriba). */
const ShareIcon = () => (
  <svg width="16" height="18" viewBox="0 0 16 18" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true" style={{ verticalAlign: '-3px' }}>
    <path d="M4 7H2v9h12V7h-2M8 11V2M5 4.5 8 1.5l3 3" />
  </svg>
);

/** Aviso de descarga del menú: solo en el navegador (en la app instalada no sale). */
export function InstallPop({ onClose }: { onClose: () => void }) {
  const install = useInstallPrompt();
  const close = () => { sfx.click(); onClose(); };
  return (
    <div className="install-pop panel pinkb" role="dialog" aria-label="Descargar el juego">
      <img className="install-ico" src={`${BASE}icons/icon-192.png`} alt="" />
      <div className="col grow" style={{ gap: 4 }}>
        <h2>Descarga el juego</h2>
        {platform === 'ios' ? (
          <div className="small">
            En el iPhone se instala desde el navegador: pulsa <b className="pink">Compartir</b> <ShareIcon /> y luego <b className="pink">Añadir a pantalla de inicio</b>.
            Se abre a pantalla completa y funciona sin conexión.
          </div>
        ) : platform === 'android' ? (
          <div className="small">A pantalla completa y sin conexión. Android te pedirá permiso para instalar una app descargada del navegador: acéptalo.</div>
        ) : (
          <div className="small">Escanea el código para jugar en el móvil. En iPhone, abre la web en Safari y pulsa <b className="pink">Compartir</b> y <b className="pink">Añadir a pantalla de inicio</b>.</div>
        )}
        <div className="row wrap" style={{ gap: 6 }}>
          {platform !== 'ios' && (
            <a className="install-btn green" href={APK_URL} rel="noopener" onClick={() => { sfx.click(); onClose(); }}>⬇ {platform === 'android' ? 'Descargar para Android' : 'APK para Android'}</a>
          )}
          {install && <button className="sm" onClick={async () => { sfx.click(); await install(); onClose(); }}>{platform === 'pc' ? 'Instalar en este equipo' : 'Instalar sin APK'}</button>}
          <button className="dark sm" onClick={close}>{platform === 'ios' ? 'Entendido' : 'Ahora no'}</button>
        </div>
      </div>
      {platform === 'pc' && <img className="install-qr" src={`${BASE}icons/qr.png`} alt="Código QR del juego" />}
    </div>
  );
}
