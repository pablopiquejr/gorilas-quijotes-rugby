# Gorilas Quijotes · Rugby Retro

Juego de rugby XV en pixel art para móvil, en horizontal. Funciona en el navegador como PWA, como APK de Android y en iPhone mediante un acceso directo en la pantalla de inicio.

## Desarrollo

```bash
npm install
npm run dev        # servidor local
npm run data       # regenera public/data desde scripts/build-data.mjs
npm run validate   # valida los packs JSON
npm run build      # valida, comprueba tipos y compila en dist/
npm run preview    # sirve dist/ en local
```

## Datos

- `public/data/index.json`: lista de packs con su versión.
- `public/data/packs/<packId>/pack.json` y `roster.json`: equipos, calendario, plantillas.
- Packs incluidos: `madrid-gorilas` (3ª Regional Grupo A 2026/27), `six-nations` (jugadores ficticios) y `custom` (editable desde el juego).
- La plantilla de los Gorilas sale de `scripts/source/roster_gorilas_quijotes.json`. Después de editarla, ejecuta `npm run data`.
- Las clasificaciones reales solo sirven para ajustar el nivel de la IA. La campaña empieza siempre desde cero.

## Partidas guardadas

Las partidas se guardan en el dispositivo (localStorage, `gqj_save_<pack>_season_<n>`). Para pasarlas a otro móvil hay dos opciones en **Ajustes**:
- exportar o importar un archivo `.json`;
- copiar o pegar un código de texto.

Si más adelante se quiere guardar en la nube entre dispositivos, hará falta un backend (por ejemplo Supabase o Firebase).

## Publicación

- **Web/PWA**: `.github/workflows/deploy.yml` publica en GitHub Pages con cada push a `main`. Hay que activar Pages con la fuente "GitHub Actions".
- **APK Android**: `.github/workflows/android.yml` se lanza a mano o con un tag `v*`. El APK queda como artefacto del workflow. En local: `npm run build && npx cap add android && npx cap sync && npx cap open android`.
- **iPhone**: abre la web en Safari, pulsa Compartir y luego "Añadir a pantalla de inicio".

Cada build lleva el hash del commit, que se añade como `?v=` a los JSON para evitar que el navegador sirva datos antiguos. El menú muestra la etiqueta "Data Sync".
