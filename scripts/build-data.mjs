// Genera los JSON estáticos de public/data a partir de la plantilla real de GQJ
// (scripts/source/roster_gorilas_quijotes.json) y de los datos de liga / torneos.
// Uso: npm run data
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..');
const OUT = path.join(ROOT, 'public', 'data');
const SCHEMA_VERSION = 1;

const POS = {
  1: 'Pilier Izquierdo', 2: 'Talonador', 3: 'Pilier Derecho', 4: 'Segunda Línea', 5: 'Segunda Línea',
  6: 'Flanker Abierto', 7: 'Flanker Ciego', 8: 'Número 8', 9: 'Medio Melé', 10: 'Apertura',
  11: 'Ala Izquierdo', 12: 'Primer Centro', 13: 'Segundo Centro', 14: 'Ala Derecho', 15: 'Zaguero',
};
const POS_NUM = Object.fromEntries(Object.entries(POS).map(([n, p]) => [p, Number(n)]));
POS_NUM['Segunda Línea'] = 4;

// ---------- RNG determinista ----------
function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashStr(s) { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; }
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ---------- Parseo de rasgos estéticos (texto libre -> estructura) ----------
const norm = (s) => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/mrron/g, 'marron').trim();

function parseSkin(t) {
  const s = norm(t);
  if (!s) return 'light';
  if (s.includes('oscuro')) return 'dark';
  if (s.startsWith('blanco algo moreno')) return 'light-medium';
  if (s.includes('algo moreno')) return 'medium';
  if (s.includes('moren')) return 'tan';
  if (s.includes('claro') || s.includes('algo blanca')) return 'fair';
  return 'light';
}
function parseHairColor(s) {
  if (s.includes('gris')) return 'gray';
  if (s.includes('rubio')) return 'blond';
  if (s.includes('canas')) return 'salt-pepper';
  if (s.includes('marron claro')) return 'light-brown';
  if (s.includes('marron oscur')) return 'dark-brown';
  if (s.includes('marron')) return 'brown';
  if (s.includes('negro')) return 'black';
  return 'dark-brown';
}
function parseHair(t) {
  const s = norm(t);
  const color = parseHairColor(s);
  if (s.includes('calvo')) return { style: s.includes('sombra') ? 'buzz' : 'bald', color: s.includes('sombra') ? 'black' : 'none' };
  if (s.includes('mullet')) return { style: 'mullet', color };
  if (s.includes('algo largo')) return { style: 'medium-long', color };
  if (s.includes('largo')) return { style: 'long', color };
  if (s.includes('rizado')) return { style: 'curly', color };
  if (s.includes('libro abierto')) return { style: 'curtains', color };
  if (s.includes('flequillo')) return { style: 'fringe', color };
  if (s.includes('entradas')) return { style: 'receding', color };
  return { style: 'short', color };
}
function parseFacial(t, hairColor) {
  const s = norm(t);
  let color = parseHairColor(s);
  if (!/(gris|rubio|canas|marron|negro)/.test(s)) color = hairColor === 'none' ? 'black' : hairColor;
  if (!s || s.startsWith('sin')) return { style: 'none', color };
  if (s.includes('sombra')) return { style: 'stubble', color };
  if (s.includes('larga')) return { style: 'long-beard', color };
  if (s.includes('barba y bigote')) return { style: 'full-beard', color };
  if (s.includes('perilla') && s.includes('bigote')) return { style: 'goatee-moustache', color };
  if (s.includes('perilla')) return { style: 'goatee', color };
  if (s.includes('bigote')) return { style: 'moustache', color };
  if (s.includes('poco poblada')) return { style: 'light-beard', color };
  if (s.includes('poblada')) return { style: 'full-beard', color };
  if (s.includes('barba') || s.includes('barga')) return { style: 'beard', color };
  return { style: 'none', color };
}

// ---------- Plantilla real Gorilas Quijotes ----------
function buildGQJ() {
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'source', 'roster_gorilas_quijotes.json'), 'utf8'));
  const seen = new Set();
  return src.map((p) => {
    let id = p.id;
    if (p.nickname === 'Pollo') id = 'gqj-53'; // id duplicado en origen (gqj-40) -> registro histórico Pollo
    if (seen.has(id)) id = id + '-b';
    seen.add(id);
    const preferred = p.preferredPositions;
    const playable = [...new Set((p.playablePositions || []).map((n) => POS[Number(n)] || n))].filter((x) => !preferred.includes(x));
    const hair = parseHair(p.appearance.hair);
    const ap = {
      height: p.appearance.height,
      build: p.appearance.build,
      skinTone: parseSkin(p.appearance.skinTone),
      hair,
      facialHair: parseFacial(p.appearance.facialHair, hair.color),
      eyes: 'dark',
    };
    const notes = { skinTone: p.appearance.skinTone, hair: p.appearance.hair, facialHair: p.appearance.facialHair };
    const traits = [];
    const bio = (p.bio || '').replace(/\s*\|\s*Extra histórico \(Extra\)/, '').trim();
    let specialRole = '';
    if (/casco blanco/i.test(bio)) ap.headgear = { color: '#F5F5F5', chance: 0.5 };
    if (/casco rojo/i.test(bio)) ap.headgear = { color: '#D32F2F', chance: 0.5 };
    if (/tee .*rosa/i.test(bio)) ap.teeColor = '#FF2EC4';
    if (/ojos azules/i.test(bio)) ap.eyes = 'blue';
    if (/bajito y pequeño/i.test(bio)) { ap.height = 'short'; ap.build = 'slim'; }
    // Kiko: pelo y barba marrón grisáceo (menos gris de lo que dice la ficha)
    if (p.nickname === 'Kiko') { ap.hair.color = 'gray-brown'; ap.facialHair.color = 'gray-brown'; }
    // Nurse es de complexión delgada (corrección del club sobre la ficha)
    if (p.nickname === 'Nurse') ap.build = 'slim';
    if (/linier/i.test(bio)) traits.push('linesman');
    if (/se queja/i.test(bio)) { traits.push('complainer'); specialRole = 'Histórico (Extra)'; }
    if (/más alto|mas alto/i.test(bio)) specialRole = 'Gigante del touch';
    if (p.nickname === 'Fimo' || p.nickname === 'Liset' || (p.name.startsWith('Liset'))) specialRole ||= 'Pateador';
    return {
      id, teamId: 'GQJ', dorsal: p.dorsal, name: p.name, nickname: p.nickname || '',
      position: p.position, preferredPositions: preferred, playablePositions: playable,
      line: p.line, attributes: fillGQJ(p), appearance: ap, appearanceNotes: notes,
      specialRole, bio, traits,
    };
  });
}

// ---------- Generador de plantillas rivales (ficticias) ----------
const NAMES = {
  es: {
    first: ['Álvaro', 'Diego', 'Javier', 'Pablo', 'Sergio', 'Daniel', 'Adrián', 'Hugo', 'Mario', 'Rubén', 'Iván', 'Marcos', 'Jorge', 'Raúl', 'Víctor', 'Nacho', 'Óscar', 'Luis', 'Carlos', 'Andrés', 'Miguel', 'Íñigo', 'Gonzalo', 'Tomás', 'Bruno', 'Alberto', 'Fernando', 'Manu', 'Héctor', 'Samuel'],
    last: ['García', 'Martín', 'López', 'Sánchez', 'Gómez', 'Ruiz', 'Díaz', 'Moreno', 'Muñoz', 'Álvarez', 'Romero', 'Navarro', 'Torres', 'Domínguez', 'Gil', 'Vázquez', 'Serrano', 'Ramos', 'Blanco', 'Molina', 'Castro', 'Ortega', 'Delgado', 'Rubio', 'Marín', 'Iglesias', 'Medina', 'Garrido', 'Cortés', 'Santos'],
  },
  en: { first: ['Tom', 'Harry', 'Jack', 'Ollie', 'George', 'Sam', 'Ben', 'Joe', 'Will', 'Charlie', 'Freddie', 'Alfie', 'Max', 'Henry', 'Luke'], last: ['Smith', 'Turner', 'Walker', 'Hughes', 'Clarke', 'Wright', 'Baker', 'Hill', 'Cooper', 'Ward', 'Fletcher', 'Marsh', 'Lowe', 'Hart', 'Pike'] },
  sc: { first: ['Callum', 'Fraser', 'Ewan', 'Rory', 'Angus', 'Finlay', 'Hamish', 'Duncan', 'Blair', 'Craig', 'Euan', 'Lachlan'], last: ['MacLeod', 'Campbell', 'Stewart', 'Murray', 'Fraser', 'Reid', 'Kerr', 'Douglas', 'Gray', 'Ross', 'Munro', 'Baird'] },
  fr: { first: ['Antoine', 'Louis', 'Hugo', 'Mathis', 'Théo', 'Julien', 'Romain', 'Baptiste', 'Clément', 'Maxime', 'Thibault', 'Gaël'], last: ['Martin', 'Bernard', 'Dubois', 'Laurent', 'Moreau', 'Lefèvre', 'Roux', 'Fournier', 'Girard', 'Bonnet', 'Lambert', 'Fabre'] },
  ie: { first: ['Conor', 'Seán', 'Cian', 'Darragh', 'Oisín', 'Ronan', 'Eoin', 'Niall', 'Pádraig', 'Fionn', 'Cathal', 'Donal'], last: ['Murphy', 'Kelly', 'Byrne', 'Ryan', "O'Brien", 'Walsh', 'Doyle', 'McCarthy', 'Gallagher', 'Doherty', 'Kennedy', 'Lynch'] },
  wa: { first: ['Rhys', 'Gareth', 'Dafydd', 'Owain', 'Iestyn', 'Gethin', 'Huw', 'Aled', 'Emyr', 'Tomos', 'Cai', 'Ieuan'], last: ['Jones', 'Davies', 'Williams', 'Evans', 'Thomas', 'Roberts', 'Hughes', 'Lewis', 'Morgan', 'Griffiths', 'Price', 'Pugh'] },
  it: { first: ['Marco', 'Luca', 'Giovanni', 'Matteo', 'Andrea', 'Lorenzo', 'Federico', 'Alessandro', 'Tommaso', 'Riccardo', 'Paolo', 'Simone'], last: ['Rossi', 'Russo', 'Ferrari', 'Esposito', 'Bianchi', 'Romano', 'Colombo', 'Ricci', 'Marino', 'Greco', 'Bruno', 'Gallo'] },
};
const SKINS = ['fair', 'light', 'light', 'light', 'light-medium', 'medium', 'tan', 'dark'];
const HAIRS = ['short', 'short', 'fringe', 'buzz', 'bald', 'curly', 'long', 'mullet', 'receding', 'curtains'];
const HCOL = ['black', 'black', 'dark-brown', 'brown', 'brown', 'light-brown', 'blond', 'gray'];
const FACIAL = ['none', 'none', 'none', 'stubble', 'beard', 'full-beard', 'goatee', 'moustache'];
const ATTRS = ['speed', 'passing', 'tackling', 'stamina', 'kicking', 'catching', 'scrum', 'lineout', 'strength'];
const GROUP = (n) => (n <= 3 ? 'FRONT' : n <= 5 ? 'LOCK' : n <= 8 ? 'LOOSE' : n <= 10 ? 'HALF' : n <= 13 && n >= 12 ? 'CENTRE' : 'BACK3');

/**
 * Gorilas: los valores que puso el club (JugadoresRetroRugby.csv -> gqj_stats_csv.json) NO se tocan.
 * Solo se rellenan las casillas vacías, con la forma de la plantilla del puesto, de modo que la
 * media del jugador quede en torno a 7 (suma 63). Las casillas rellenadas van de 2 a 8: los 9-10
 * quedan reservados a lo que indicó el club.
 */
const GIVEN = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'source', 'gqj_stats_csv.json'), 'utf8'));
function fillGQJ(p) {
  const key = p.nickname === 'Pollo' ? 'Pollo' : p.id;
  const given = GIVEN[key];
  if (!given) throw new Error('Sin estadísticas en el CSV para ' + key);
  const T = TEMPLATE[GROUP_OF_NAME(p.position)];
  const LO = 2, HI = 8, TARGET = 63;
  const out = {};
  const blanks = [];
  let sum = 0;
  for (const a of ATTRS) {
    if (given[a] == null) blanks.push(a);
    else { out[a] = given[a]; sum += given[a]; }
  }
  if (!blanks.length) return out;
  const R = clamp(TARGET - sum, blanks.length * LO, blanks.length * HI);
  const val = (a, k) => clamp(T[a] + k, LO, HI);
  let lo = -12, hi = 12;
  for (let i = 0; i < 60; i++) {
    const k = (lo + hi) / 2;
    if (blanks.reduce((t, a) => t + val(a, k), 0) < R) lo = k; else hi = k;
  }
  const k = (lo + hi) / 2;
  const raw = Object.fromEntries(blanks.map((a) => [a, val(a, k)]));
  for (const a of blanks) out[a] = Math.floor(raw[a]);
  let rest = R - blanks.reduce((t, a) => t + out[a], 0);
  const order = [...blanks].sort((x, y) => (raw[y] - Math.floor(raw[y])) - (raw[x] - Math.floor(raw[x])));
  for (let i = 0; rest > 0 && i < order.length * 2; i++) {
    const a = order[i % order.length];
    if (out[a] < HI) { out[a]++; rest--; }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Modelo de estadísticas por puesto (media general 6,5-7; los 8-9 son puntos fuertes reales)
// orden: speed, passing, tackling, stamina, kicking, catching, scrum, lineout, strength
const TEMPLATE = {
  FRONT:  { speed: 4.5, passing: 5.5, tackling: 7.5, stamina: 7,   kicking: 3.5, catching: 6,   scrum: 9,   lineout: 8,   strength: 9 },
  LOCK:   { speed: 5.5, passing: 6,   tackling: 7.5, stamina: 7,   kicking: 4,   catching: 7,   scrum: 8,   lineout: 9,   strength: 8.5 },
  LOOSE:  { speed: 7,   passing: 6.5, tackling: 8.3, stamina: 7.8, kicking: 4.5, catching: 7,   scrum: 7,   lineout: 7,   strength: 7.5 },
  HALF:   { speed: 7.5, passing: 8.5, tackling: 6,   stamina: 8,   kicking: 8,   catching: 8,   scrum: 4,   lineout: 4,   strength: 5 },
  CENTRE: { speed: 8,   passing: 7.5, tackling: 7.5, stamina: 7.5, kicking: 7,   catching: 7.5, scrum: 4,   lineout: 4,   strength: 6.5 },
  BACK3:  { speed: 8.5, passing: 7,   tackling: 6,   stamina: 7.5, kicking: 7.5, catching: 8,   scrum: 3.5, lineout: 4,   strength: 5.5 },
};
const GROUP_OF_NAME = (pos) => {
  const s = pos.toLowerCase();
  if (/pilier|talonador/.test(s)) return 'FRONT';
  if (/segunda/.test(s)) return 'LOCK';
  if (/flanker|número 8|numero 8|tercera/.test(s)) return 'LOOSE';
  if (/medio|apertura/.test(s)) return 'HALF';
  if (/centro/.test(s)) return 'CENTRE';
  return 'BACK3';
};
/**
 * Estadísticas finales = plantilla del puesto + rasgos propios (desviación respecto a su media),
 * desplazadas para que la media del jugador sea targetMean (6,5..7).
 */
function shapeAttrs(group, dev, targetMean, maxOf = null) {
  const T = TEMPLATE[group];
  const raw = {};
  for (const a of ATTRS) raw[a] = T[a] + (dev[a] || 0);
  const mean = ATTRS.reduce((t, a) => t + raw[a], 0) / ATTRS.length;
  // tope: nada sube más de 1 punto sobre su puesto salvo que sea un punto fuerte propio
  const cap = (a) => Math.min(10, maxOf ? maxOf[a] : Math.round(T[a] + 1 + Math.max(0, dev[a] || 0)));
  const out = {};
  for (const a of ATTRS) out[a] = clamp(Math.round(raw[a] + targetMean - mean), 1, cap(a));
  // ajusta para que la media quede en [6.5, 7.0]: sube primero lo que está por debajo de su puesto
  for (let guard = 0; guard < 30; guard++) {
    const m = ATTRS.reduce((t, a) => t + out[a], 0) / ATTRS.length;
    if (m > 7.0) { const a = ATTRS.filter((k) => out[k] > 1).sort((x, y) => (out[y] - T[y]) - (out[x] - T[x]))[0]; out[a]--; }
    else if (m < 6.5) {
      const a = ATTRS.filter((k) => out[k] < cap(k)).sort((x, y) => (out[x] - T[x]) - (out[y] - T[y]))[0];
      if (!a) break;
      out[a]++;
    } else break;
  }
  return out;
}
const PLAYABLE = {
  1: [3, 2], 2: [1, 3], 3: [1], 4: [5, 6], 5: [4, 7], 6: [7, 8], 7: [6, 8], 8: [6, 7], 9: [10], 10: [12, 15, 9],
  11: [14, 15], 12: [13, 10], 13: [12, 11], 14: [11, 15], 15: [14, 11, 10],
};

// Subida de nivel de los rivales: la semilla usa el nivel original para conservar los nombres.
const LEVEL_BUMP = { ALC: 1, CAU: 1.5, CIS: 2, SIL: 2, CAN: 2, VAL: 2, MAD: 2, OSO: 2.5 };
function genRoster(team, lang, level) {
  const rnd = mulberry32(hashStr(team.teamId + ':' + level));
  level = Math.min(10, level + (LEVEL_BUMP[team.teamId] || 0));
  const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
  const names = NAMES[lang];
  const used = new Set();
  const nums = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 1, 2, 3, 4, 6, 9, 10, 12, 14];
  return nums.map((n, i) => {
    let nm;
    do { nm = `${pick(names.first)} ${pick(names.last)}`; } while (used.has(nm));
    used.add(nm);
    const g = GROUP(n);
    // media del jugador según nivel del equipo (nivel 10 ≈ 7,0; nivel 4 ≈ 6,5) con algo de variación
    const target = clamp(6.2 + level * 0.08 + (rnd() * 0.3 - 0.15), 6.5, 7.0);
    const dev = {};
    for (const a of ATTRS) dev[a] = (rnd() * 2 - 1) * 0.9;
    if (rnd() < 0.3) dev[pick(ATTRS)] += 1.6; // un punto fuerte de vez en cuando
    const attributes = shapeAttrs(g, dev, target);
    const fwd = n <= 8;
    const height = g === 'LOCK' ? 'tall' : g === 'FRONT' ? pick(['short', 'medium']) : g === 'HALF' ? pick(['short', 'medium']) : pick(['medium', 'medium', 'tall']);
    const build = g === 'FRONT' || g === 'LOCK' ? 'heavy' : g === 'LOOSE' ? pick(['heavy', 'slim']) : pick(['slim', 'slim', 'heavy']);
    const hairColor = pick(HCOL);
    const style = pick(HAIRS);
    return {
      id: `${team.teamId.toLowerCase()}-${String(i + 1).padStart(2, '0')}`,
      teamId: team.teamId, dorsal: i < 15 ? n : 16 + (i - 15), name: nm, nickname: '',
      position: POS[n], preferredPositions: [POS[n]], playablePositions: PLAYABLE[n].map((k) => POS[k]),
      line: fwd ? 'FORWARD' : 'BACK', attributes,
      appearance: {
        height, build, skinTone: pick(SKINS),
        hair: { style, color: style === 'bald' ? 'none' : hairColor },
        facialHair: { style: pick(FACIAL), color: hairColor === 'none' ? 'black' : hairColor }, eyes: 'dark',
      },
      specialRole: '', bio: '', traits: [],
    };
  });
}

// ---------- Equipos y calendario: Liga Regional (3ª Regional - Grupo A) ----------
const LEAGUE_TEAMS = [
  { teamId: 'GQJ', name: 'Gorilas Quijotes', leagueName: 'Quijote - Gorilas', shortName: 'Gorilas', city: 'Yuncos', stadium: 'Ceferino Toribio de Yuncos',
    colors: { primary: '#FFFFFF', secondary: '#FF4FA3', shorts: '#FFFFFF', awayPrimary: '#1E7F43', awaySecondary: '#D9F99D', awayShorts: '#FFFFFF' }, isPlayerControlled: true, aiLevel: null, logo: 'GQJ.png' },
  { teamId: 'ALC', name: 'Rugby Alcalá Rojo', leagueName: 'Rugby Alcalá Rojo', shortName: 'Alcalá', city: 'Alcalá de Henares', stadium: 'Campo de Rugby de Alcalá',
    colors: { primary: '#C8102E', secondary: '#FFFFFF', shorts: '#FFFFFF', awayPrimary: '#FFFFFF', awaySecondary: '#C8102E', awayShorts: '#C8102E' }, isPlayerControlled: false, aiLevel: 9, logo: 'ALC.png' },
  { teamId: 'CAU', name: 'CAU Madrid', leagueName: 'CAU Madrid', shortName: 'CAU', city: 'Madrid', stadium: 'Campo del CAU Madrid',
    colors: { primary: '#1E5B32', secondary: '#F2C94C', shorts: '#FFFFFF', awayPrimary: '#F2C94C', awaySecondary: '#1E5B32', awayShorts: '#1E5B32' }, isPlayerControlled: false, aiLevel: 8, logo: 'CAU.png' },
  { teamId: 'CIS', name: 'Complutense Cisneros Sixto', leagueName: 'Complutense Cisneros Sixto', shortName: 'Cisneros', city: 'Madrid', stadium: 'Campo Central Complutense',
    colors: { primary: '#1B2A4A', secondary: '#E2B23A', shorts: '#1B2A4A', awayPrimary: '#E2B23A', awaySecondary: '#1B2A4A', awayShorts: '#FFFFFF' }, isPlayerControlled: false, aiLevel: 6, logo: 'CIS.png' },
  { teamId: 'SIL', name: 'Silicius Alcobendas C', leagueName: 'Silicius Alcobendas C', shortName: 'Alcobendas', city: 'Alcobendas', stadium: 'Campo de Rugby de Alcobendas',
    colors: { primary: '#7A1F2B', secondary: '#FFFFFF', shorts: '#FFFFFF', awayPrimary: '#FFFFFF', awaySecondary: '#7A1F2B', awayShorts: '#7A1F2B' }, isPlayerControlled: false, aiLevel: 6, logo: 'SIL.png' },
  { teamId: 'CAN', name: 'Real Canoe N.C.', leagueName: 'Real Canoe N.C.', shortName: 'Canoe', city: 'Madrid', stadium: 'Campo del Real Canoe',
    colors: { primary: '#12306B', secondary: '#FFFFFF', shorts: '#FFFFFF', awayPrimary: '#FFFFFF', awaySecondary: '#12306B', awayShorts: '#12306B' }, isPlayerControlled: false, aiLevel: 6, logo: 'CAN.png' },
  { teamId: 'VAL', name: 'Ahorramas Vallecas R.U. Rojo', leagueName: 'Ahorramas Vallecas R.U. Rojo', shortName: 'Vallecas', city: 'Madrid', stadium: 'Campo de Vallecas',
    colors: { primary: '#D7262E', secondary: '#111111', shorts: '#111111', awayPrimary: '#111111', awaySecondary: '#D7262E', awayShorts: '#111111' }, isPlayerControlled: false, aiLevel: 5, logo: 'VAL.png' },
  { teamId: 'MAD', name: 'MAD Boadilla - Rugby Alcorcón', leagueName: 'MAD Boadilla - Rugby Alcorcón', shortName: 'MAD', city: 'Boadilla del Monte', stadium: 'Campo de Boadilla',
    colors: { primary: '#111111', secondary: '#2E8B3D', shorts: '#111111', awayPrimary: '#2E8B3D', awaySecondary: '#111111', awayShorts: '#FFFFFF' }, isPlayerControlled: false, aiLevel: 4, logo: 'MAD.png' },
  { teamId: 'OSO', name: 'Osos del Pardo B', leagueName: 'Osos del Pardo B', shortName: 'Osos B', city: 'El Pardo', stadium: 'Campo de El Pardo',
    colors: { primary: '#F07D1A', secondary: '#1F3C88', shorts: '#1F3C88', awayPrimary: '#1F3C88', awaySecondary: '#F07D1A', awayShorts: '#FFFFFF' }, isPlayerControlled: false, aiLevel: 2, logo: 'OSO.png' },
];
const C = (p, s, sh = s) => ({ primary: p, secondary: s, shorts: sh, awayPrimary: s, awaySecondary: p, awayShorts: p });
/**
 * Nivel de la IA a partir de una clasificación real: puntos y diferencia de tantos por partido.
 * Misma vara que los niveles del Grupo A (Alcalá ≈ 10, Vallecas ≈ 7, Osos B ≈ 4).
 */
const levelFromTable = (J, PTS, TF, TC) => Math.round(clamp(5.6 + 0.9 * (PTS / J) + 0.025 * ((TF - TC) / J), 4, 10) * 10) / 10;
/**
 * Escala por división (campaña con ascensos y descensos): cada clasificación da 4..10 dentro de su
 * división, y las superiores se comprimen hacia arriba para que la 2ª sea más dura que la 3ª y la 1ª
 * más que la 2ª. 3ª: 4..10 (sin cambios); 2ª: 5..10; 1ª: 6..10.
 */
const DIV_FLOOR = { 3: 4, 2: 5, 1: 6 };
const divLevel = (L, div) => Math.round((DIV_FLOOR[div] + ((L - 4) * (10 - DIV_FLOOR[div])) / 6) * 10) / 10;
/** Equipos con su clasificación real: [id, nombre, corto, ciudad, colores, J, G, E, P, TF, TC, EF, EC, BO, BD, PTS]. */
function tableTeams(rows, group, stadiumOf = (t) => `Campo de ${t.shortName}`) {
  return rows.map(([teamId, name, shortName, city, colors, J, G, E, P, TF, TC, EF, EC, BO, BD, PTS]) => {
    const t = { teamId, name, leagueName: name, shortName, city, stadium: '', colors, isPlayerControlled: false, aiLevel: levelFromTable(J, PTS, TF, TC), logo: `${teamId}.png`, group };
    t.stadium = stadiumOf(t);
    return { team: t, row: { teamId, group, J, G, E, P, TF, TC, EF, EC, BO, BD, PTS } };
  });
}
// Grupo B de 3ª Regional (clasificación real a 20/12/2026, rugbymadrid.com). Se simulan en segundo plano
// y se cruzan con el Grupo A en la 2ª fase (ascenso / permanencia). Escudos: capturas de rugbymadrid.com.
const GROUP_B_ROWS = tableTeams([
  ['POZ', 'CRC Pozuelo', 'Pozuelo', 'Pozuelo de Alarcón', C('#1F3F9C', '#F2D21B'), 6, 6, 0, 0, 386, 26, 62, 4, 6, 0, 30],
  ['TOR', 'Torrelodones - Arquitectura', 'Torrelodones', 'Torrelodones', C('#F7E000', '#111111'), 6, 4, 0, 2, 268, 191, 44, 30, 5, 1, 22],
  ['BAR', 'Barbarians Geo', 'Barbarians', 'Madrid', C('#111111', '#E83E8C'), 5, 4, 0, 1, 297, 53, 47, 9, 4, 0, 20],
  ['GUA', 'Rugby Guadalajara', 'Guadalajara', 'Guadalajara', C('#111111', '#FFFFFF'), 5, 4, 0, 1, 175, 104, 27, 17, 4, 0, 20],
  ['SOT', 'Soto Caminos', 'Soto Caminos', 'Madrid', C('#C8102E', '#F2B705'), 6, 2, 0, 4, 161, 199, 27, 34, 3, 1, 12],
  ['HOV', 'XV Hortaleza Verde', 'Hortaleza V.', 'Madrid', C('#5B2A86', '#2E9E5B'), 6, 1, 0, 5, 96, 226, 17, 36, 2, 1, 7],
  ['TIT', 'Madrid Titanes CR', 'Titanes', 'Madrid', C('#F5F5F5', '#111111'), 6, 1, 0, 5, 84, 315, 14, 51, 1, 0, 5],
  ['IVI', 'Industriales Villalba', 'Industriales', 'Collado Villalba', C('#1E7F3C', '#F2D21B'), 6, 1, 0, 5, 53, 406, 9, 66, 1, 0, 5],
], 'B');
const GROUP_B = GROUP_B_ROWS.map((x) => x.team);

// Calendario oficial 2026/2027 (MatchReady) — la campaña arranca sin resultados.
const F = (home, away, date, time) => ({ home, away, date, time });
const LEAGUE_ROUNDS = [
  [F('CIS', 'CAU', '2026-10-03', '16:00'), F('GQJ', 'SIL', '2026-10-03', '16:00'), F('MAD', 'VAL', '2026-10-03', '16:00'), F('CAN', 'ALC', '2026-10-03', '17:30')],
  [F('CAU', 'OSO', '2026-10-18', '12:00'), F('SIL', 'CIS', '2026-10-17', '18:00'), F('VAL', 'GQJ', '2026-10-18', '16:30'), F('ALC', 'MAD', '2026-10-18', '12:00')],
  [F('CAU', 'SIL', '2026-10-24', '12:00'), F('CIS', 'VAL', '2026-10-24', '18:30'), F('GQJ', 'ALC', '2026-10-24', '13:00'), F('OSO', 'CAN', '2026-10-25', '10:30')],
  [F('SIL', 'OSO', '2026-11-08', '10:00'), F('VAL', 'CAU', '2026-11-08', '11:00'), F('ALC', 'CIS', '2026-11-07', '15:00'), F('CAN', 'MAD', '2026-11-08', '11:00')],
  [F('OSO', 'ALC', '2026-11-21', '18:00'), F('CAN', 'SIL', '2026-11-22', '13:30'), F('MAD', 'CAU', '2026-11-22', '15:00'), F('GQJ', 'CIS', '2026-11-22', '12:00')],
  [F('VAL', 'OSO', '2026-11-29', '16:00'), F('ALC', 'SIL', '2026-11-28', '18:15'), F('CAN', 'CIS', '2026-11-28', '12:00'), F('MAD', 'GQJ', '2026-11-28', '15:00')],
  [F('VAL', 'ALC', '2026-12-13', '15:00'), F('CAU', 'CAN', '2026-12-13', '12:00'), F('CIS', 'MAD', '2026-12-12', '17:30'), F('OSO', 'GQJ', '2026-12-12', '18:30')],
  [F('SIL', 'VAL', '2026-12-20', '10:00'), F('CAU', 'ALC', '2026-12-20', '12:00'), F('GQJ', 'CAN', '2027-01-24', null), F('OSO', 'MAD', '2026-12-20', '12:00')],
  [F('VAL', 'CAN', '2027-01-17', null), F('SIL', 'MAD', '2027-01-17', null), F('CAU', 'GQJ', '2027-01-17', null), F('CIS', 'OSO', '2027-01-17', null)],
];
const CALIBRATION = [
  ['GQJ', 6, 6, 0, 0, 283, 52, 45, 8, 5, 0, 29], ['ALC', 7, 5, 0, 2, 283, 110, 46, 14, 6, 2, 28], ['CAU', 6, 5, 0, 1, 256, 114, 41, 17, 5, 0, 25],
  ['CIS', 7, 3, 0, 4, 171, 202, 27, 32, 4, 1, 17], ['SIL', 6, 3, 0, 3, 143, 109, 20, 17, 2, 1, 15], ['CAN', 6, 3, 0, 3, 248, 141, 38, 20, 1, 1, 14],
  ['VAL', 6, 2, 0, 4, 158, 187, 24, 30, 2, 0, 10], ['MAD', 6, 1, 0, 5, 119, 197, 18, 32, 3, 1, 8], ['OSO', 6, 0, 0, 6, 29, 578, 5, 94, 0, 0, 0],
].map(([teamId, J, G, E, P, TF, TC, EF, EC, BO, BD, PTS]) => ({ teamId, J, G, E, P, TF, TC, EF, EC, BO, BD, PTS }));

function buildSchedule(rounds, teams, extra = {}, prefix = '') {
  const byId = Object.fromEntries(teams.map((t) => [t.teamId, t]));
  const out = [];
  rounds.forEach((r, i) => {
    const playing = new Set(r.flatMap((m) => [m.home, m.away]));
    r.forEach((m, j) => out.push({
      id: `${prefix}r${i + 1}-m${j + 1}`, round: i + 1, date: m.date, time: m.time, homeTeamId: m.home, awayTeamId: m.away,
      venue: byId[m.home].stadium, played: false, result: null, ...extra,
    }));
    for (const t of teams) if (!playing.has(t.teamId)) out.push({ id: `${prefix}r${i + 1}-bye-${t.teamId}`, round: i + 1, date: r[0].date, time: null, homeTeamId: t.teamId, awayTeamId: null, venue: null, played: false, result: null, bye: true, ...extra });
  });
  return out;
}

function roundRobin(ids, startDate, daysBetween) {
  const list = [...ids]; if (list.length % 2) list.push(null);
  const n = list.length, rounds = [];
  for (let r = 0; r < n - 1; r++) {
    const ms = [];
    for (let i = 0; i < n / 2; i++) {
      const a = list[i], b = list[n - 1 - i];
      if (a && b) ms.push(r % 2 === 0 ? [a, b] : [b, a]);
    }
    rounds.push(ms);
    list.splice(1, 0, list.pop());
  }
  const d0 = new Date(startDate + 'T12:00:00Z');
  return rounds.map((ms, i) => {
    const d = new Date(d0.getTime() + i * daysBetween * 86400000).toISOString().slice(0, 10);
    return ms.map(([h, a]) => F(h, a, d, '16:00'));
  });
}

function write(rel, data) {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify(data, null, 2) + '\n');
}
/** Un objeto por línea (plantillas grandes: pesan la mitad y se siguen pudiendo leer y comparar). */
function writeCompact(rel, arr) {
  const p = path.join(OUT, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, '[\n' + arr.map((x) => JSON.stringify(x)).join(',\n') + '\n]\n');
}

/**
 * Aspecto real de internacionales conocidos, mirado en sus fotos (Wikimedia Commons: «Jon Zabala 2024», «Joel Merkler 2025»,
 * «Samuel Ezeala») y con su altura (1,92, 1,94 y 1,87 m). El resto sale al azar.
 */
const REAL_LOOKS = {
  'Jon Zabala': { height: 'tall', build: 'heavy', skinTone: 'light', hair: { style: 'buzz', color: 'dark-brown' }, facialHair: { style: 'full-beard', color: 'dark-brown' }, eyes: 'dark' },
  'Joel Merkler': { height: 'tall', build: 'heavy', skinTone: 'fair', hair: { style: 'bald', color: 'none' }, facialHair: { style: 'full-beard', color: 'blond' }, eyes: 'dark' },
  'Samuel Ezeala': { height: 'tall', build: 'slim', skinTone: 'dark', hair: { style: 'short', color: 'black' }, facialHair: { style: 'none', color: 'black' }, eyes: 'dark' },
};

// ===== Selección Española: el partido especial del final de la campaña (viene a Yuncos) =====
// Jugadores reales: convocatoria de la World Rugby Nations Cup 2026 (Wikipedia). El escudo es propio
// (bandas roja y gualda con un balón), no el de la Federación.
const ESP_TEAM = {
  teamId: 'ESP', name: 'Selección Española', leagueName: 'Selección Española', shortName: 'España', city: 'Madrid', stadium: 'Estadio Nacional Complutense',
  colors: { primary: '#C8102E', secondary: '#F1BF00', shorts: '#1B2A5E', awayPrimary: '#FFFFFF', awaySecondary: '#C8102E', awayShorts: '#1B2A5E' },
  isPlayerControlled: false, aiLevel: 9.5, logo: 'ESP.png', guest: true,
};
// [dorsal, nombre, puesto (1-15)]: XV y banquillo
// Samuel Ezeala (internacional desde noviembre de 2025) no estaba en esa convocatoria: se suma como 25.
const ESP_SQUAD = [
  [1, 'Thierry Futeu', 1], [2, 'Santiago Ovejero', 2], [3, 'Joel Merkler', 3], [4, 'Matthew Foulds', 4], [5, 'Ignacio Piñeiro', 5],
  [6, 'Manex Ariceta', 6], [7, 'Vicente Boronat', 7], [8, 'Raphael Nieto', 8], [9, 'Estanislao Bay', 9], [10, 'Gonzalo López-Bontempo', 10],
  [11, 'Martiniano Cian', 11], [12, 'Álvar Gimeno', 12], [13, 'Yago Fernández', 13], [14, 'Gauthier Minguillon', 14], [15, 'JW Bell', 15],
  [16, 'Hugo Pirlet', 1], [17, 'Álvaro García', 2], [18, 'Jon Zabala', 3], [19, 'Pablo Guirao', 4], [20, 'Álex Saleta', 6],
  [21, 'Kerman Aurrekoetxea', 9], [22, 'Bautista Güemes', 10], [23, 'Iñaki Mateu', 12], [24, 'Alejandro Laforga', 14],
  [25, 'Samuel Ezeala', 14],
];
/** Internacionales: misma forma por puesto, pero sin el tope de 6,5-7 de los clubes (media en torno a targetMean). */
function shapeAttrsPro(group, dev, targetMean) {
  const T = TEMPLATE[group];
  const raw = {};
  for (const a of ATTRS) raw[a] = T[a] + (dev[a] || 0);
  const mean = ATTRS.reduce((t, a) => t + raw[a], 0) / ATTRS.length;
  const out = {};
  for (const a of ATTRS) out[a] = clamp(Math.round(raw[a] + targetMean - mean), 1, 10);
  return out;
}
function namedRoster(team, squad, targetMean) {
  return squad.map(([dorsal, name, n], i) => {
    const rnd = mulberry32(hashStr(team.teamId + ':' + name));
    const pick = (arr) => arr[Math.floor(rnd() * arr.length)];
    const g = GROUP(n);
    const dev = {};
    for (const a of ATTRS) dev[a] = (rnd() * 2 - 1) * 0.8;
    if (rnd() < 0.35) dev[pick(ATTRS)] += 1.2;
    const attributes = shapeAttrsPro(g, dev, targetMean + (rnd() * 0.4 - 0.2));
    const height = g === 'LOCK' ? 'tall' : g === 'FRONT' ? pick(['short', 'medium']) : g === 'HALF' ? pick(['short', 'medium']) : pick(['medium', 'medium', 'tall']);
    const build = g === 'FRONT' || g === 'LOCK' ? 'heavy' : g === 'LOOSE' ? pick(['heavy', 'slim']) : pick(['slim', 'slim', 'heavy']);
    const style = pick(['short', 'short', 'fringe', 'buzz', 'curly', 'long', 'receding']);
    const hairColor = pick(['black', 'black', 'dark-brown', 'dark-brown', 'brown', 'light-brown', 'blond']);
    return {
      id: `${team.teamId.toLowerCase()}-${String(i + 1).padStart(2, '0')}`,
      teamId: team.teamId, dorsal, name, nickname: '',
      position: POS[n], preferredPositions: [POS[n]], playablePositions: PLAYABLE[n].map((k) => POS[k]),
      line: n <= 8 ? 'FORWARD' : 'BACK', attributes,
      appearance: REAL_LOOKS[name] ?? {
        height, build, skinTone: pick(['fair', 'light', 'light', 'light-medium', 'light-medium', 'medium', 'tan']),
        hair: { style, color: hairColor },
        facialHair: { style: pick(['none', 'none', 'stubble', 'beard', 'light-beard']), color: hairColor }, eyes: 'dark',
      },
      specialRole: '', bio: '', traits: [],
    };
  });
}
const espRoster = namedRoster(ESP_TEAM, ESP_SQUAD, 8.3);

// ===== Pack: madrid-gorilas =====
const gqj = buildGQJ();
const leagueRoster = [...gqj];
for (const t of LEAGUE_TEAMS) if (t.teamId !== 'GQJ') leagueRoster.push(...genRoster(t, 'es', t.aiLevel));
for (const t of GROUP_B) leagueRoster.push(...genRoster(t, 'es', t.aiLevel));
leagueRoster.push(...espRoster);
LEAGUE_TEAMS.forEach((t) => { t.group = 'A'; });
const bumpLevel = (t) => { if (t.aiLevel != null) t.aiLevel = Math.min(10, t.aiLevel + (LEVEL_BUMP[t.teamId] || 0)); };
LEAGUE_TEAMS.forEach(bumpLevel);
write('packs/madrid-gorilas/pack.json', {
  schemaVersion: SCHEMA_VERSION, id: 'madrid-gorilas', name: 'Liga Regional - Gorilas Quijotes', season: '2026/2027',
  competition: 'Liga Autonómica - 3ª Regional - Grupo A', mode: 'campaign', controlledTeamId: 'GQJ',
  description: 'Temporada oficial con Gorilas Quijotes y clubes regionales. La competición arranca desde cero; las clasificaciones reales (Grupo A a 19/12/2026 y Grupo B a 20/12/2026) solo calibran el nivel de cada rival.',
  calibration: { date: '2026-12-20', table: [...CALIBRATION.map((r) => ({ ...r, group: 'A' })), ...GROUP_B_ROWS.map((x) => x.row)] },
  // 1ª fase: Grupos A y B a una vuelta. 2ª fase: los 4 primeros de cada grupo -> Grupo Ascenso; el resto -> Grupo Permanencia.
  format: { type: 'madrid-3r', promoteTop: 4, ascend: 2, phase2Start: '2027-02-07', phase2Days: 7 },
});
write('packs/madrid-gorilas/teams.json', [...LEAGUE_TEAMS, ...GROUP_B, ESP_TEAM]);
write('packs/madrid-gorilas/roster.json', leagueRoster);

/**
 * Una vuelta para 8 equipos (método del círculo) cuya última jornada es `last` (local primero).
 * Devuelve las jornadas en orden; la última es exactamente `last`.
 */
function roundsEndingWith(last) {
  const F0 = last[0][0];
  const circle = [last[0][1], last[1][0], last[2][0], last[3][0], last[3][1], last[2][1], last[1][1]];
  const n = circle.length;
  const rounds = [];
  for (let r = 1; r < n; r++) {
    const ms = [r % 2 ? [circle[r], F0] : [F0, circle[r]]];
    for (let i = 1; i <= 3; i++) {
      const a = circle[(r + i) % n], b = circle[(r - i + n) % n];
      ms.push((r + i) % 2 ? [a, b] : [b, a]);
    }
    rounds.push(ms);
  }
  rounds.push(last);
  return rounds;
}
// Grupo B: 7 jornadas. La 7ª es la de la captura (próxima jornada real); Barbarians - Guadalajara,
// los dos con un partido menos, queda aplazado al 24/1. Fechas: las del Grupo A (la 7ª, con su 9ª jornada).
const B_LAST = [['IVI', 'GUA'], ['BAR', 'TOR'], ['POZ', 'HOV'], ['SOT', 'TIT']];
const B_ROUND_NO = [1, 2, 3, 4, 5, 6, 9];
const bVenue = Object.fromEntries(GROUP_B.map((t) => [t.teamId, t.stadium]));
const bFixtures = [];
roundsEndingWith(B_LAST).forEach((ms, i) => ms.forEach(([home, away], j) => {
  const postponed = (home === 'BAR' && away === 'GUA') || (home === 'GUA' && away === 'BAR');
  const round = postponed ? 9 : B_ROUND_NO[i];
  const date = postponed ? '2027-01-24' : LEAGUE_ROUNDS[round - 1][0].date;
  bFixtures.push({ id: `b-r${i + 1}-m${j + 1}`, round, date, time: '16:00', homeTeamId: home, awayTeamId: away, venue: bVenue[home], played: false, result: null, stage: 'P1', group: 'B' });
}));
write('packs/madrid-gorilas/schedule.json', [
  ...buildSchedule(LEAGUE_ROUNDS, LEAGUE_TEAMS, { stage: 'P1', group: 'A' }),
  ...bFixtures,
]);

// ===== Pack: 2ª División de Madrid (Grupos A y B, clasificaciones reales a 20/12/2026) =====
const DIV2_A = tableTeams([
  ['CCI', 'Complutense Cisneros Cinco', 'Cisneros Cinco', 'Madrid', C('#1B2A4A', '#E2B23A'), 8, 7, 0, 1, 379, 186, 62, 30, 8, 1, 37],
  ['CRA', 'Club Rugby Alcalá', 'CR Alcalá', 'Alcalá de Henares', C('#C8102E', '#FFFFFF'), 8, 6, 0, 2, 364, 196, 55, 29, 6, 0, 30],
  ['IIR', 'Ingenieros Industriales Las Rozas', 'Las Rozas', 'Las Rozas', C('#1D4F91', '#F2C230'), 8, 5, 0, 3, 312, 278, 50, 43, 6, 2, 28],
  ['SIT', 'San Isidro Tres Olivos', 'San Isidro', 'Madrid', C('#4A90C2', '#8B1E3F'), 7, 4, 0, 3, 223, 172, 36, 27, 5, 2, 23],
  ['TAS', 'Tasman Rugby Boadilla', 'Tasman', 'Boadilla del Monte', C('#0B6E4F', '#FFFFFF'), 7, 4, 1, 2, 193, 171, 30, 28, 5, 0, 23],
  ['AER', 'Aeronáuticos Barrio del Pilar', 'Aeronáuticos', 'Madrid', C('#111111', '#FFFFFF'), 7, 3, 1, 3, 151, 192, 25, 31, 4, 2, 20],
  ['GET', 'Getafe Club de Rugby', 'Getafe', 'Getafe', C('#A3262A', '#E8B923'), 7, 4, 0, 3, 183, 169, 26, 27, 3, 0, 19],
  ['HOR', 'XV Hortaleza Rojo', 'Hortaleza R.', 'Madrid', C('#5B2A86', '#D7262E'), 8, 3, 0, 5, 214, 226, 34, 36, 4, 3, 19],
  ['RUN', 'Rugby Unión Norte', 'Unión Norte', 'Madrid', C('#FFFFFF', '#C8102E'), 7, 3, 0, 4, 196, 179, 30, 29, 4, 2, 18],
  ['OPB', 'Olímpico de Pozuelo B', 'Olímpico B', 'Pozuelo de Alarcón', C('#1F4E9C', '#FFFFFF'), 7, 2, 0, 5, 168, 229, 28, 33, 3, 0, 11],
  ['TOL', 'PDM Rugby Toledo', 'Toledo', 'Toledo', C('#7B1E1E', '#FFFFFF'), 7, 1, 0, 6, 103, 320, 16, 50, 3, 0, 7],
  ['OSP', 'Osos del Pardo', 'Osos', 'El Pardo', C('#F07D1A', '#1F3C88'), 7, 1, 0, 6, 124, 292, 20, 49, 2, 0, 6],
], 'A');
const DIV2_B = tableTeams([
  ['MAJ', 'C.R. Majadahonda', 'Majadahonda', 'Majadahonda', C('#1B2A6B', '#C8102E'), 8, 7, 0, 1, 301, 193, 45, 28, 8, 0, 36],
  ['ARQ', 'Arquitectura B', 'Arquitectura B', 'Madrid', C('#FFFFFF', '#D32F2F'), 8, 6, 1, 1, 224, 133, 38, 21, 6, 0, 32],
  ['ALR', 'Rugby Alcorcón', 'Alcorcón', 'Alcorcón', C('#1D3F8F', '#FFFFFF'), 8, 5, 0, 3, 246, 189, 35, 28, 6, 2, 28],
  ['GEO', 'Geológicas RFUC', 'Geológicas', 'Madrid', C('#111111', '#C9A227'), 8, 5, 0, 3, 228, 216, 34, 32, 7, 1, 28],
  ['FIL', 'FILO Rugby Club', 'FILO', 'Madrid', C('#F2D21B', '#111111'), 8, 4, 0, 4, 163, 154, 24, 21, 3, 2, 21],
  ['JAB', 'Jabatos Móstoles R.C.', 'Jabatos', 'Móstoles', C('#FFFFFF', '#111111'), 8, 4, 0, 4, 158, 138, 21, 18, 2, 2, 20],
  ['RIV', 'CAR Rivas', 'Rivas', 'Rivas-Vaciamadrid', C('#2B2B2B', '#BDBDBD'), 8, 3, 0, 5, 217, 207, 33, 30, 3, 3, 18],
  ['DWA', 'Villalba Dwarfs', 'Dwarfs', 'Collado Villalba', C('#2E7D32', '#FDD835'), 8, 3, 0, 5, 206, 235, 27, 35, 3, 2, 17],
  ['AVR', 'Ahorramas Vallecas Rugby Unión', 'Vallecas RU', 'Madrid', C('#D7262E', '#111111'), 8, 3, 0, 5, 188, 213, 28, 29, 3, 1, 16],
  ['VET', 'C.R. Veterinaria', 'Veterinaria', 'Madrid', C('#1B5E20', '#FFFFFF'), 8, 3, 0, 5, 169, 241, 28, 38, 4, 0, 16],
  ['SEG', 'BigMat Tabanera Lobos Segovia', 'Lobos Segovia', 'Segovia', C('#C62828', '#FFFFFF'), 7, 2, 0, 5, 112, 234, 13, 36, 2, 2, 12],
  ['CPV', 'Complutense Cisneros Palito-V', 'Palito-V', 'Madrid', C('#1B2A4A', '#E2B23A'), 7, 1, 1, 5, 137, 196, 20, 30, 3, 3, 12],
], 'B');
const DIV2 = [...DIV2_A, ...DIV2_B];
const div2Teams = DIV2.map((x) => x.team);
// 1ª fase a una vuelta (11 jornadas, con parón de Navidad); fechas de domingo
const DIV2_DATES = ['2026-10-04', '2026-10-18', '2026-10-25', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-13', '2027-01-10', '2027-01-17', '2027-01-24'];
const div2Venue = Object.fromEntries(div2Teams.map((t) => [t.teamId, t.stadium]));
const div2Fixtures = [];
for (const [g, rows] of [['A', DIV2_A], ['B', DIV2_B]]) {
  roundRobin(rows.map((x) => x.team.teamId), '2026-10-04', 7).forEach((ms, i) => ms.forEach((m, j) => div2Fixtures.push({
    id: `${g.toLowerCase()}-r${i + 1}-m${j + 1}`, round: i + 1, date: DIV2_DATES[i], time: '12:00', homeTeamId: m.home, awayTeamId: m.away,
    venue: div2Venue[m.home], played: false, result: null, stage: 'P1', group: g,
  })));
}
write('packs/madrid-2div/pack.json', {
  schemaVersion: SCHEMA_VERSION, id: 'madrid-2div', name: 'Liga Regional - 2ª División', season: '2026/2027',
  competition: 'Liga Autonómica - 2ª División - Grupos A y B', mode: 'tournament', controlledTeamId: null,
  description: 'Los clubes de 2ª División de Madrid con sus escudos. Elige tu equipo. La competición arranca desde cero; la clasificación real (20/12/2026) calibra el nivel de cada rival.',
  calibration: { date: '2026-12-20', table: DIV2.map((x) => x.row) },
  // 1ª fase: Grupos A y B a una vuelta. 2ª fase: los 6 primeros de cada grupo -> Grupo Ascenso; el resto -> Grupo Permanencia.
  format: { type: 'madrid-3r', promoteTop: 6, ascend: 2, phase2Start: '2027-02-07', phase2Days: 7 },
});
// la semilla de los nombres usa el nivel de su tabla (así no cambian); después, la escala de 2ª División
const div2Roster = div2Teams.flatMap((t) => genRoster(t, 'es', t.aiLevel));
div2Teams.forEach((t) => { t.aiLevel = divLevel(t.aiLevel, 2); });
write('packs/madrid-2div/teams.json', div2Teams);
write('packs/madrid-2div/roster.json', div2Roster);
write('packs/madrid-2div/schedule.json', div2Fixtures);

// ===== Pack: 1ª División de Madrid (grupo único de 9, clasificación real a 20/12/2026) =====
// Liga a doble vuelta. Escudos: captura de rugbymadrid.com.
const DIV1 = tableTeams([
  ['AQU', 'Arquitectura', 'Arquitectura', 'Madrid', C('#FFFFFF', '#D32F2F'), 8, 7, 0, 1, 307, 103, 49, 11, 7, 1, 36],
  ['OLP', 'Olímpico de Pozuelo Rugby', 'Olímpico', 'Pozuelo de Alarcón', C('#1F4E9C', '#FFFFFF'), 7, 7, 0, 0, 250, 143, 36, 20, 7, 0, 35],
  ['LIC', 'Liceo Francés', 'Liceo Francés', 'Madrid', C('#1A3A8C', '#E53935', '#FFFFFF'), 8, 5, 1, 2, 204, 142, 29, 21, 4, 0, 26],
  ['SIF', 'San Isidro Fuencarral', 'San Isidro F.', 'Madrid', C('#4A90C2', '#8B1E3F'), 8, 4, 0, 4, 188, 179, 27, 25, 5, 3, 24],
  ['TRC', 'Torrelodones RC', 'Torrelodones RC', 'Torrelodones', C('#F7E000', '#111111'), 8, 2, 1, 5, 170, 206, 24, 31, 4, 2, 16],
  ['CCT', 'Complutense Cisneros Theta', 'Cisneros Theta', 'Madrid', C('#1B2A4A', '#E2B23A'), 8, 2, 0, 6, 184, 242, 28, 39, 5, 2, 15],
  ['SAN', 'Sanse Scrum', 'Sanse Scrum', 'San Sebastián de los Reyes', C('#FFFFFF', '#C8102E'), 8, 3, 0, 5, 144, 258, 23, 36, 2, 0, 14],
  ['MBR', 'Madrid Barbarians RFC', 'Barbarians RFC', 'Madrid', C('#111111', '#E83E8C'), 8, 2, 1, 5, 121, 237, 17, 36, 2, 1, 13],
  ['HON', 'XV Hortaleza Negro', 'Hortaleza N.', 'Madrid', C('#111111', '#5B2A86'), 7, 1, 1, 5, 122, 180, 13, 27, 2, 2, 10],
]);
const div1Teams = DIV1.map((x) => { const { group, ...t } = x.team; return t; });
const div1Roster = div1Teams.flatMap((t) => genRoster(t, 'es', t.aiLevel));
div1Teams.forEach((t) => { t.aiLevel = divLevel(t.aiLevel, 1); });
// domingos; la 1ª vuelta acaba antes de Navidad (como la real) y la 2ª va de enero a marzo
const DIV1_DATES = ['2026-10-04', '2026-10-18', '2026-10-25', '2026-11-08', '2026-11-15', '2026-11-22', '2026-11-29', '2026-12-13', '2026-12-20',
  '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31', '2027-02-14', '2027-02-21', '2027-02-28', '2027-03-07', '2027-03-14'];
const div1Venue = Object.fromEntries(div1Teams.map((t) => [t.teamId, t.stadium]));
const div1Fixtures = [];
{
  const firstLeg = roundRobin(div1Teams.map((t) => t.teamId), '2026-10-04', 7).map((ms) => ms.map((m) => [m.home, m.away]));
  const legs = [...firstLeg, ...firstLeg.map((ms) => ms.map(([h, a]) => [a, h]))];
  legs.forEach((ms, i) => {
    const playing = new Set(ms.flat());
    ms.forEach(([home, away], j) => div1Fixtures.push({
      id: `r${i + 1}-m${j + 1}`, round: i + 1, date: DIV1_DATES[i], time: '12:00', homeTeamId: home, awayTeamId: away, venue: div1Venue[home], played: false, result: null,
    }));
    for (const t of div1Teams) if (!playing.has(t.teamId)) div1Fixtures.push({ id: `r${i + 1}-bye-${t.teamId}`, round: i + 1, date: DIV1_DATES[i], time: null, homeTeamId: t.teamId, awayTeamId: null, venue: null, played: false, result: null, bye: true });
  });
}
write('packs/madrid-1div/pack.json', {
  schemaVersion: SCHEMA_VERSION, id: 'madrid-1div', name: 'Liga Regional - 1ª División', season: '2026/2027',
  competition: 'Liga Autonómica - 1ª División', mode: 'tournament', controlledTeamId: null,
  description: 'Los 9 clubes de 1ª División de Madrid, con sus escudos. Liga a doble vuelta. Elige tu equipo. La clasificación real (20/12/2026) calibra el nivel de cada rival.',
  calibration: { date: '2026-12-20', table: DIV1.map((x) => { const { group, ...r } = x.row; return r; }) },
});
write('packs/madrid-1div/teams.json', div1Teams);
write('packs/madrid-1div/roster.json', div1Roster);
write('packs/madrid-1div/schedule.json', div1Fixtures);

// ===== Selecciones: plantillas reales y cinco competiciones internacionales =====
// Plantillas: scripts/source/national_squads.json ([nombre, puesto] en el orden de Wikipedia; las
// convocatorias de finales de 2026 salvo las que se indican en cada equipo).
// Nivel de la IA: puntos del ranking masculino de World Rugby (30/11/2026; los de abajo, aproximados
// por su puesto) en la escala del juego, de 5 a 9,8. Las estadísticas de los jugadores van en otra
// escala, por encima siempre de los clubes amateur: media 7,3 (la más floja) .. 9,4 (las mejores).
const SQUADS = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'source', 'national_squads.json'), 'utf8'));
const natLevel = (pts) => Math.round(clamp(5 + (pts - 52) * (4.8 / 42), 5, 9.8) * 10) / 10;
const natAttrMean = (level) => 7.2 + (level - 5) * 0.5;
/** Aspecto: tonos de piel y pelo más frecuentes en cada plantilla (al azar por jugador, no son retratos). */
const LOOKS = {
  eng: { skin: ['fair', 'fair', 'light', 'light', 'light-medium', 'tan', 'dark'], hair: ['dark-brown', 'brown', 'brown', 'light-brown', 'blond', 'red', 'black'] },
  celt: { skin: ['fair', 'fair', 'light', 'light', 'light', 'light-medium'], hair: ['dark-brown', 'brown', 'light-brown', 'blond', 'red', 'red', 'black'] },
  latin: { skin: ['light', 'light', 'light-medium', 'light-medium', 'medium', 'fair'], hair: ['black', 'black', 'dark-brown', 'dark-brown', 'brown', 'light-brown'] },
  fra: { skin: ['fair', 'light', 'light', 'light-medium', 'medium', 'tan', 'dark'], hair: ['black', 'dark-brown', 'dark-brown', 'brown', 'light-brown', 'blond'] },
  pac: { skin: ['tan', 'tan', 'medium', 'dark', 'dark'], hair: ['black', 'black', 'black', 'dark-brown'] },
  anz: { skin: ['fair', 'light', 'light-medium', 'tan', 'tan', 'medium', 'dark'], hair: ['black', 'black', 'dark-brown', 'brown', 'blond'] },
  rsa: { skin: ['fair', 'light', 'light', 'light-medium', 'tan', 'medium', 'dark', 'dark'], hair: ['black', 'dark-brown', 'brown', 'light-brown', 'blond'] },
  jpn: { skin: ['light', 'light-medium', 'light-medium', 'light-medium', 'tan', 'medium'], hair: ['black', 'black', 'black', 'dark-brown'] },
  hkg: { skin: ['fair', 'light', 'light-medium', 'light-medium', 'tan'], hair: ['black', 'black', 'dark-brown', 'brown', 'blond'] },
  ame: { skin: ['fair', 'light', 'light', 'light-medium', 'tan', 'medium', 'dark'], hair: ['black', 'dark-brown', 'brown', 'light-brown', 'blond'] },
  cen: { skin: ['fair', 'fair', 'light', 'light', 'light-medium', 'tan'], hair: ['dark-brown', 'brown', 'brown', 'light-brown', 'blond', 'blond'] },
  zim: { skin: ['dark', 'dark', 'dark', 'medium', 'fair', 'light'], hair: ['black', 'black', 'black', 'brown'] },
};
const K = (primary, secondary, shorts, awayPrimary, awaySecondary, awayShorts) => ({ primary, secondary, shorts, awayPrimary, awaySecondary, awayShorts });
// [id, nombre, ciudad, estadio, puntos del ranking, aspecto, colores]
const NATIONS = [
  ['FRA', 'Francia', 'París', 'Stade de France', 90.6, 'fra', K('#1C2E7A', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#1C2E7A', '#E1000F')],
  ['IRL', 'Irlanda', 'Dublín', 'Aviva Stadium', 90.4, 'celt', K('#169B62', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#169B62', '#169B62')],
  ['NZL', 'Nueva Zelanda', 'Auckland', 'Eden Park', 90.2, 'anz', K('#111111', '#FFFFFF', '#111111', '#FFFFFF', '#111111', '#111111')],
  ['RSA', 'Sudáfrica', 'Johannesburgo', 'Ellis Park', 89.9, 'rsa', K('#006A4E', '#FFB81C', '#FFFFFF', '#FFFFFF', '#006A4E', '#006A4E')],
  ['ENG', 'Inglaterra', 'Londres', 'Twickenham', 87.0, 'eng', K('#FFFFFF', '#C8102E', '#FFFFFF', '#2B2F6B', '#C8102E', '#2B2F6B')],
  ['SCO', 'Escocia', 'Edimburgo', 'Murrayfield', 83.9, 'celt', K('#0B2265', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#0B2265', '#0B2265')],
  ['ARG', 'Argentina', 'Buenos Aires', 'Estadio José Amalfitani', 83.0, 'latin', K('#75AADB', '#FFFFFF', '#1B2A5E', '#1B2A5E', '#75AADB', '#1B2A5E')],
  ['AUS', 'Australia', 'Sídney', 'Stadium Australia', 82.5, 'anz', K('#FFCD00', '#00843D', '#00843D', '#00843D', '#FFCD00', '#FFCD00')],
  ['FIJ', 'Fiyi', 'Suva', 'HFC Bank Stadium', 79.8, 'pac', K('#FFFFFF', '#111111', '#FFFFFF', '#111111', '#FFFFFF', '#111111')],
  ['WAL', 'Gales', 'Cardiff', 'Principality Stadium', 79.6, 'celt', K('#C8102E', '#FFFFFF', '#FFFFFF', '#111111', '#C8102E', '#111111')],
  ['ITA', 'Italia', 'Roma', 'Stadio Olimpico', 78.0, 'latin', K('#0066B3', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#0066B3', '#0066B3')],
  ['GEO', 'Georgia', 'Tiflis', 'Estadio Mikheil Meskhi', 75.0, 'latin', K('#B00020', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#B00020', '#B00020')],
  ['JPN', 'Japón', 'Tokio', 'Estadio Nacional de Japón', 74.0, 'jpn', K('#D7000F', '#FFFFFF', '#1B2A5E', '#1B2A5E', '#D7000F', '#1B2A5E')],
  ['USA', 'Estados Unidos', 'Los Ángeles', 'Dignity Health Sports Park', 70.0, 'ame', K('#1B2A5E', '#C8102E', '#FFFFFF', '#FFFFFF', '#1B2A5E', '#1B2A5E')],
  ['SAM', 'Samoa', 'Apia', 'Apia Park', 69.5, 'pac', K('#002B7F', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#002B7F', '#002B7F')],
  ['POR', 'Portugal', 'Lisboa', 'Estádio Nacional do Jamor', 69.0, 'latin', K('#B5121B', '#006600', '#006600', '#FFFFFF', '#B5121B', '#006600')],
  ['CHI', 'Chile', 'Santiago', 'Estadio Santa Laura', 68.0, 'latin', K('#D52B1E', '#FFFFFF', '#0039A6', '#FFFFFF', '#0039A6', '#0039A6')],
  ['ESP', 'España', 'Madrid', 'Estadio Nacional Complutense', 67.5, 'latin', K('#C8102E', '#F1BF00', '#1B2A5E', '#FFFFFF', '#C8102E', '#1B2A5E')],
  ['TGA', 'Tonga', 'Nukualofa', 'Teufaiva Sport Stadium', 67.0, 'pac', K('#C10000', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#C10000', '#C10000')],
  ['URU', 'Uruguay', 'Montevideo', 'Estadio Charrúa', 66.0, 'latin', K('#75AADB', '#FFFFFF', '#111111', '#FFFFFF', '#75AADB', '#111111')],
  ['BEL', 'Bélgica', 'Bruselas', 'Stade Roi Baudouin', 65.0, 'cen', K('#111111', '#FDDA24', '#111111', '#C8102E', '#111111', '#111111')],
  ['CAN', 'Canadá', 'Langford', 'Starlight Stadium', 64.0, 'ame', K('#D80621', '#FFFFFF', '#111111', '#FFFFFF', '#D80621', '#111111')],
  ['HKG', 'Hong Kong', 'Hong Kong', 'Kai Tak Stadium', 62.0, 'hkg', K('#DE2910', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#DE2910', '#DE2910')],
  ['ZIM', 'Zimbabue', 'Harare', 'Harare Sports Club', 60.0, 'zim', K('#007A33', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#007A33', '#007A33')],
  ['ROU', 'Rumanía', 'Bucarest', 'Arcul de Triumf', 58.0, 'latin', K('#FCD116', '#002B7F', '#002B7F', '#002B7F', '#FCD116', '#002B7F')],
  ['SUI', 'Suiza', 'Ginebra', 'Stade de Genève', 57.0, 'cen', K('#D52B1E', '#FFFFFF', '#FFFFFF', '#FFFFFF', '#D52B1E', '#D52B1E')],
  ['NED', 'Países Bajos', 'Ámsterdam', 'Nationaal Rugby Centrum', 57.0, 'cen', K('#FF6F00', '#FFFFFF', '#111111', '#FFFFFF', '#FF6F00', '#FFFFFF')],
  ['GER', 'Alemania', 'Heidelberg', 'Fritz-Grunebaum-Sportpark', 55.0, 'cen', K('#FFFFFF', '#111111', '#111111', '#111111', '#DD0000', '#111111')],
].map(([teamId, name, city, stadium, pts, look, colors]) => ({ teamId, name, city, stadium, pts, look, colors }));

/** Puestos genéricos de Wikipedia -> grupo de estadísticas y dorsales de titular. */
const GENERIC = {
  'Prop': { g: 'FRONT', slots: [1, 3] }, 'Hooker': { g: 'FRONT', slots: [2] }, 'Lock': { g: 'LOCK', slots: [4, 5] },
  'Back row': { g: 'LOOSE', slots: [6, 7, 8] }, 'Scrum-half': { g: 'HALF', slots: [9] }, 'Fly-half': { g: 'HALF', slots: [10] },
  'Centre': { g: 'CENTRE', slots: [12, 13] }, 'Wing': { g: 'BACK3', slots: [11, 14] }, 'Fullback': { g: 'BACK3', slots: [15] },
};
const SYNONYM = { 'Loose forward': 'Back row', 'Half-back': 'Scrum-half', 'First five-eighth': 'Fly-half' };
const BENCH_ORDER = ['Hooker', 'Prop', 'Prop', 'Lock', 'Back row', 'Scrum-half', 'Fly-half', 'Centre'];

/** Plantilla real de una selección: los mejores de cada puesto llevan del 1 al 15; luego el banquillo. */
function nationRoster(nat) {
  const sq = SQUADS[nat.teamId];
  if (!sq) throw new Error(`Falta la plantilla de ${nat.teamId}`);
  const mean = natAttrMean(natLevel(nat.pts));
  const look = LOOKS[nat.look];
  const ps = sq.players.map(([name, generic]) => {
    const kind = SYNONYM[generic] || generic;
    const def = GENERIC[kind];
    if (!def) throw new Error(`${nat.teamId}: puesto desconocido "${generic}"`);
    const rnd = mulberry32(hashStr(nat.teamId + ':' + name));
    const dev = {};
    for (const a of ATTRS) dev[a] = (rnd() * 2 - 1) * 0.8;
    if (rnd() < 0.35) dev[ATTRS[Math.floor(rnd() * ATTRS.length)]] += 1.2;
    const attributes = shapeAttrsPro(def.g, dev, mean + (rnd() * 0.5 - 0.25));
    const avg = ATTRS.reduce((t, a) => t + attributes[a], 0) / ATTRS.length;
    return { name, kind, rnd, attributes, avg, n: 0, dorsal: 0 };
  });
  // sin zaguero en la convocatoria: el tercer ala juega de 15
  if (!ps.some((p) => p.kind === 'Fullback')) {
    const wings = ps.filter((p) => p.kind === 'Wing').sort((a, b) => b.avg - a.avg);
    if (wings.length >= 3) wings[2].kind = 'Fullback';
  }
  const bench = [];
  for (const kind of Object.keys(GENERIC)) {
    const slots = GENERIC[kind].slots;
    ps.filter((p) => p.kind === kind).sort((a, b) => b.avg - a.avg).forEach((p, i) => {
      p.n = slots[i % slots.length];
      if (i < slots.length) p.dorsal = slots[i]; else bench.push(p);
    });
  }
  for (let n = 1; n <= 15; n++) if (!ps.some((p) => p.dorsal === n)) console.warn(`  ${nat.teamId}: no hay titular para el ${n}`);
  let d = 16;
  for (const k of BENCH_ORDER) { const i = bench.findIndex((p) => p.kind === k); if (i >= 0) { bench[i].dorsal = d++; bench.splice(i, 1); } }
  for (const p of bench) p.dorsal = d++;
  return ps.sort((a, b) => a.dorsal - b.dorsal).map((p, i) => {
    const pick = (arr) => arr[Math.floor(p.rnd() * arr.length)];
    const n = p.n, g = GROUP(n);
    const height = g === 'LOCK' ? 'tall' : g === 'FRONT' ? pick(['short', 'medium']) : g === 'HALF' ? pick(['short', 'medium']) : pick(['medium', 'medium', 'tall']);
    const build = g === 'FRONT' || g === 'LOCK' ? 'heavy' : g === 'LOOSE' ? pick(['heavy', 'slim']) : pick(['slim', 'slim', 'heavy']);
    const style = pick(nat.look === 'pac' ? ['short', 'buzz', 'curly', 'curly', 'long', 'bald'] : ['short', 'short', 'fringe', 'buzz', 'curly', 'long', 'receding', 'bald']);
    const hairColor = pick(look.hair);
    return {
      id: `${nat.teamId.toLowerCase()}-${String(i + 1).padStart(2, '0')}`,
      teamId: nat.teamId, dorsal: p.dorsal, name: p.name, nickname: '',
      position: POS[n], preferredPositions: [POS[n]], playablePositions: PLAYABLE[n].map((k) => POS[k]),
      line: n <= 8 ? 'FORWARD' : 'BACK', attributes: p.attributes,
      appearance: REAL_LOOKS[p.name] ?? {
        height, build, skinTone: pick(look.skin),
        hair: { style, color: style === 'bald' ? 'none' : hairColor },
        facialHair: { style: pick(['none', 'none', 'stubble', 'beard', 'light-beard', 'full-beard']), color: hairColor }, eyes: 'dark',
      },
      specialRole: '', bio: '', traits: [],
    };
  });
}

const NAT = Object.fromEntries(NATIONS.map((n) => [n.teamId, n]));
const NAT_ROSTER = Object.fromEntries(NATIONS.map((n) => [n.teamId, nationRoster(n)]));
/** Equipo de una selección. levelRef: media de su plantilla tal cual, para corregir el nivel si se editan las estadísticas. */
function nationTeam(id) {
  const n = NAT[id];
  const roster = NAT_ROSTER[id];
  const levelRef = Math.round((roster.reduce((t, p) => t + ATTRS.reduce((s, a) => s + p.attributes[a], 0) / ATTRS.length, 0) / roster.length) * 1000) / 1000;
  return {
    teamId: id, name: n.name, leagueName: n.name, shortName: n.name, city: n.city, stadium: n.stadium, colors: n.colors,
    isPlayerControlled: false, aiLevel: natLevel(n.pts), logo: `flag-${id}.png`, nation: true, levelRef,
  };
}
const squadNote = (ids) => ids.map((id) => SQUADS[id]).filter((s) => s.note).map((s) => s.note);
const addDaysIso = (iso0, d) => new Date(new Date(iso0 + 'T12:00:00Z').getTime() + d * 86400000).toISOString().slice(0, 10);

/**
 * Fase de grupos a una vuelta: cada grupo con el método del círculo; con número impar descansa uno.
 * dayOf(grupo) suma días a la fecha de la jornada (para repartir los partidos del fin de semana).
 */
function poolFixtures(pools, roundDates, venueOf, time = '16:00', dayOf = () => 0) {
  const out = [];
  let k = 0;
  for (const [g, ids] of Object.entries(pools)) {
    roundRobin(ids, '2000-01-01', 7).forEach((ms, r) => {
      const playing = new Set();
      ms.forEach((m, j) => {
        playing.add(m.home); playing.add(m.away);
        out.push({ id: `${g.toLowerCase()}-r${r + 1}-m${j + 1}`, round: r + 1, date: addDaysIso(roundDates[r], dayOf(g, j)), time, homeTeamId: m.home, awayTeamId: m.away, venue: venueOf(m.home, k++), played: false, result: null, stage: 'POOL', group: g });
      });
      for (const id of ids) if (!playing.has(id)) out.push({ id: `${g.toLowerCase()}-r${r + 1}-bye-${id}`, round: r + 1, date: roundDates[r], time: null, homeTeamId: id, awayTeamId: null, venue: null, played: false, result: null, bye: true, stage: 'POOL', group: g });
    });
  }
  return out;
}
/** Liga (a una o dos vueltas) con fechas dadas. */
function leagueFixtures(ids, dates, double, time = '16:00') {
  const first = roundRobin(ids, '2000-01-01', 7).map((ms) => ms.map((m) => [m.home, m.away]));
  const legs = double ? [...first, ...first.map((ms) => ms.map(([h, a]) => [a, h]))] : first;
  const out = [];
  legs.forEach((ms, i) => ms.forEach(([home, away], j) => out.push({
    id: `r${i + 1}-m${j + 1}`, round: i + 1, date: dates[i], time, homeTeamId: home, awayTeamId: away, venue: NAT[home].stadium, played: false, result: null,
  })));
  return out;
}
function writeNationPack(id, ids, meta, schedule) {
  const teams = ids.map(nationTeam);
  const roster = ids.flatMap((t) => NAT_ROSTER[t]);
  write(`packs/${id}/pack.json`, { schemaVersion: SCHEMA_VERSION, id, mode: 'tournament', controlledTeamId: null, ...meta });
  write(`packs/${id}/teams.json`, teams);
  writeCompact(`packs/${id}/roster.json`, roster);
  // ids propios de cada torneo (sn-r1-m1, rwc-a-r1-m1…): una temporada guardada con el Seis Naciones antiguo no se mezcla
  const pre = id.split('-').filter((w) => !/^\d+$/.test(w)).map((w) => w[0]).join('');
  write(`packs/${id}/schedule.json`, schedule.map((f) => ({ ...f, id: `${pre}-${f.id}` })));
  return roster.length;
}
const RANK_NOTE = 'El nivel de cada selección sale del ranking de World Rugby (30/11/2026).';

// --- Seis Naciones 2027 (calendario orientativo: cinco jornadas, con descansos como el real)
const SIX_IDS = ['ENG', 'FRA', 'IRL', 'SCO', 'WAL', 'ITA'];
const sixCount = writeNationPack('six-nations', SIX_IDS, {
  name: 'Seis Naciones', season: '2027', competition: 'Seis Naciones',
  description: `Inglaterra, Francia, Irlanda, Escocia, Gales e Italia con sus jugadores reales. Liga a una vuelta. ${RANK_NOTE}`,
}, leagueFixtures(SIX_IDS, ['2027-02-06', '2027-02-13', '2027-02-27', '2027-03-06', '2027-03-13'], false, '15:15'));

// --- The Rugby Championship 2027 (doble vuelta)
const RC_IDS = ['NZL', 'RSA', 'AUS', 'ARG'];
const rcCount = writeNationPack('rugby-championship', RC_IDS, {
  name: 'The Rugby Championship', season: '2027', competition: 'The Rugby Championship',
  description: `Nueva Zelanda, Sudáfrica, Australia y Argentina con sus jugadores reales. Liga a doble vuelta (6 jornadas). ${RANK_NOTE}`,
}, leagueFixtures(RC_IDS, ['2027-07-10', '2027-07-17', '2027-07-24', '2027-07-31', '2027-08-07', '2027-08-14'], true, '17:05'));

// --- Pacific Nations Cup (formato de 2025: dos grupos de tres, semifinales cruzadas y final)
const PNC_POOLS = { A: ['FIJ', 'SAM', 'TGA'], B: ['JPN', 'CAN', 'USA'] };
const pncIds = [...PNC_POOLS.A, ...PNC_POOLS.B];
const pncCount = writeNationPack('pacific-nations-cup', pncIds, {
  name: 'Pacific Nations Cup', season: '2027', competition: 'Pacific Nations Cup',
  description: `Fiyi, Samoa, Tonga, Japón, Canadá y Estados Unidos con sus jugadores reales. Dos grupos de tres; semifinales cruzadas (1º contra 2º), final y tercer puesto, como en la edición de 2025. ${RANK_NOTE}`,
  format: { type: 'cup', advance: 2, bronze: true, koTime: '18:00', ko: [
    { stage: 'SF', label: 'Semifinales', date: '2027-09-11' },
    { stage: 'F', label: 'Final', date: '2027-09-18' },
  ], bronzeDate: '2027-09-18' },
}, poolFixtures(PNC_POOLS, ['2027-08-21', '2027-08-28', '2027-09-04'], (h) => NAT[h].stadium, '17:00'));

// --- Rugby Europe Championship (grupos de la edición 2026; semifinales cruzadas, final y tercer puesto)
const REC_POOLS = { A: ['GEO', 'ESP', 'NED', 'SUI'], B: ['POR', 'ROU', 'BEL', 'GER'] };
const recIds = [...REC_POOLS.A, ...REC_POOLS.B];
const recCount = writeNationPack('rugby-europe-championship', recIds, {
  name: 'Rugby Europe Championship', season: '2027', competition: 'Rugby Europe Championship',
  description: `España y las otras siete mejores selecciones europeas fuera del Seis Naciones, con sus jugadores reales. Dos grupos de cuatro (los de 2026); semifinales cruzadas, final y tercer puesto. ${RANK_NOTE}`,
  notes: squadNote(recIds),
  format: { type: 'cup', advance: 2, bronze: true, koTime: '16:00', ko: [
    { stage: 'SF', label: 'Semifinales', date: '2027-03-06' },
    { stage: 'F', label: 'Final', date: '2027-03-14' },
  ], bronzeDate: '2027-03-13' },
}, poolFixtures(REC_POOLS, ['2027-02-06', '2027-02-13', '2027-02-20'], (h) => NAT[h].stadium, '16:00'));

// --- Mundial 2027 (Australia, 1/10 - 13/11): 6 grupos de 4; pasan los 2 primeros y los 4 mejores terceros
const RWC_POOLS = {
  A: ['AUS', 'NZL', 'CHI', 'HKG'], B: ['RSA', 'ITA', 'GEO', 'ROU'], C: ['ARG', 'FIJ', 'ESP', 'CAN'],
  D: ['IRL', 'SCO', 'URU', 'POR'], E: ['FRA', 'JPN', 'USA', 'SAM'], F: ['ENG', 'WAL', 'TGA', 'ZIM'],
};
const RWC_VENUES = ['Stadium Australia (Sídney)', 'Suncorp Stadium (Brisbane)', 'Perth Stadium', 'Melbourne Rectangular Stadium', 'Adelaide Oval',
  'Sydney Football Stadium', 'Newcastle International Sports Centre', 'North Queensland Stadium (Townsville)'];
const rwcIds = Object.values(RWC_POOLS).flat();
const RWC_DAY = { A: 0, B: 1, C: 1, D: 2, E: 0, F: 2 };
const rwcCount = writeNationPack('rugby-world-cup-2027', rwcIds, {
  name: 'Copa del Mundo de Rugby 2027', season: '2027', competition: 'Copa del Mundo 2027',
  description: `El Mundial de Australia: 24 selecciones con sus jugadores reales en los grupos del sorteo. Pasan los 2 primeros de cada grupo y los 4 mejores terceros; octavos, cuartos, semifinales, tercer puesto y final en Sídney. Fechas orientativas. ${RANK_NOTE}`,
  notes: squadNote(rwcIds),
  format: { type: 'cup', advance: 2, bestThirds: 4, bronze: true, koTime: '20:00', venues: RWC_VENUES, finalVenue: RWC_VENUES[0], ko: [
    { stage: 'R16', label: 'Octavos de final', date: '2027-10-22' },
    { stage: 'QF', label: 'Cuartos de final', date: '2027-10-29' },
    { stage: 'SF', label: 'Semifinales', date: '2027-11-05' },
    { stage: 'F', label: 'Final', date: '2027-11-13' },
  ], bronzeDate: '2027-11-12' },
}, poolFixtures(RWC_POOLS, ['2027-10-01', '2027-10-08', '2027-10-15'], (h, k) => RWC_VENUES[k % RWC_VENUES.length], '18:00', (g) => RWC_DAY[g]));

// ===== Pack: custom (plantilla editable) =====
const CUSTOM = [
  { teamId: 'AAA', name: 'Club Ejemplo A', shortName: 'Ejemplo A', city: 'Ciudad A', stadium: 'Estadio A', aiLevel: 6,
    colors: { primary: '#6A1B9A', secondary: '#FFD600', shorts: '#111111', awayPrimary: '#FFD600', awaySecondary: '#6A1B9A', awayShorts: '#FFFFFF' } },
  { teamId: 'BBB', name: 'Club Ejemplo B', shortName: 'Ejemplo B', city: 'Ciudad B', stadium: 'Estadio B', aiLevel: 5,
    colors: { primary: '#00897B', secondary: '#FFFFFF', shorts: '#FFFFFF', awayPrimary: '#FFFFFF', awaySecondary: '#00897B', awayShorts: '#00897B' } },
  { teamId: 'CCC', name: 'Club Ejemplo C', shortName: 'Ejemplo C', city: 'Ciudad C', stadium: 'Estadio C', aiLevel: 4,
    colors: { primary: '#E65100', secondary: '#111111', shorts: '#111111', awayPrimary: '#111111', awaySecondary: '#E65100', awayShorts: '#111111' } },
  { teamId: 'DDD', name: 'Club Ejemplo D', shortName: 'Ejemplo D', city: 'Ciudad D', stadium: 'Estadio D', aiLevel: 7,
    colors: { primary: '#37474F', secondary: '#4FC3F7', shorts: '#37474F', awayPrimary: '#4FC3F7', awaySecondary: '#37474F', awayShorts: '#FFFFFF' } },
].map((t) => ({ ...t, isPlayerControlled: false, logo: null }));
write('packs/custom/pack.json', {
  schemaVersion: SCHEMA_VERSION, id: 'custom', name: 'Liga Personalizada', season: '2027', competition: 'Liga personalizada', mode: 'tournament',
  controlledTeamId: null, editable: true, description: 'Liga editable desde el Editor de Equipos. Exporta tu liga a JSON compatible con custom/.',
});
write('packs/custom/teams.json', CUSTOM);
write('packs/custom/roster.json', CUSTOM.flatMap((t) => genRoster(t, 'es', t.aiLevel)));
write('packs/custom/schedule.json', buildSchedule(roundRobin(CUSTOM.map((t) => t.teamId), '2027-03-06', 7), CUSTOM));

// ===== Catálogo =====
write('index.json', {
  version: '1.0.0', schemaVersion: SCHEMA_VERSION, defaultPack: 'madrid-gorilas',
  packs: [
    { id: 'madrid-gorilas', name: 'Liga Regional - Gorilas Quijotes', description: 'Modo Campaña: Gorilas Quijotes desde 3ª Regional hasta 1ª División.', path: 'packs/madrid-gorilas', mode: 'campaign' },
    { id: 'madrid-1div', name: 'Liga Regional - 1ª División', description: 'Los 9 clubes de 1ª División de Madrid, con sus escudos. Liga a doble vuelta. Elige tu equipo.', path: 'packs/madrid-1div', mode: 'tournament' },
    { id: 'madrid-2div', name: 'Liga Regional - 2ª División', description: 'Los 24 clubes de 2ª División de Madrid (Grupos A y B), con sus escudos. Elige tu equipo.', path: 'packs/madrid-2div', mode: 'tournament' },
    { id: 'rugby-world-cup-2027', name: 'Copa del Mundo 2027', description: 'Selecciones: el Mundial de Australia con sus 24 equipos y jugadores reales. Grupos, octavos, cuartos, semis y final.', path: 'packs/rugby-world-cup-2027', mode: 'tournament', kind: 'nations' },
    { id: 'six-nations', name: 'Seis Naciones', description: 'Selecciones: Inglaterra, Francia, Irlanda, Escocia, Gales e Italia con sus jugadores reales.', path: 'packs/six-nations', mode: 'tournament', kind: 'nations' },
    { id: 'rugby-championship', name: 'The Rugby Championship', description: 'Selecciones: Nueva Zelanda, Sudáfrica, Australia y Argentina a doble vuelta, con sus jugadores reales.', path: 'packs/rugby-championship', mode: 'tournament', kind: 'nations' },
    { id: 'rugby-europe-championship', name: 'Rugby Europe Championship', description: 'Selecciones: España, Georgia, Portugal, Rumanía y las demás de Europa, con sus jugadores reales. Grupos, semis y final.', path: 'packs/rugby-europe-championship', mode: 'tournament', kind: 'nations' },
    { id: 'pacific-nations-cup', name: 'Pacific Nations Cup', description: 'Selecciones: Fiyi, Samoa, Tonga, Japón, Canadá y Estados Unidos, con sus jugadores reales. Grupos, semis y final.', path: 'packs/pacific-nations-cup', mode: 'tournament', kind: 'nations' },
    { id: 'custom', name: 'Liga Personalizada', description: 'Liga editable por el usuario (Editor de Equipos).', path: 'packs/custom', mode: 'tournament' },
  ],
});

// ===== Esquemas (JSON Schema simplificado) =====
write('schemas/pack-schema.json', { $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Pack', type: 'object', required: ['schemaVersion', 'id', 'name'],
  properties: { schemaVersion: { type: 'integer' }, id: { type: 'string' }, name: { type: 'string' }, mode: { enum: ['campaign', 'tournament'] }, controlledTeamId: { type: ['string', 'null'] } } });
write('schemas/roster-schema.json', { $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Roster', type: 'array', items: { type: 'object',
  required: ['id', 'teamId', 'dorsal', 'name', 'position', 'preferredPositions', 'playablePositions', 'line', 'attributes', 'appearance'],
  properties: { id: { type: 'string' }, teamId: { type: 'string' }, dorsal: { type: 'integer', minimum: 0, maximum: 99 }, name: { type: 'string' }, nickname: { type: 'string' },
    position: { type: 'string' }, preferredPositions: { type: 'array', items: { type: 'string' } }, playablePositions: { type: 'array', items: { type: 'string' } },
    line: { enum: ['FORWARD', 'BACK'] },
    attributes: { type: 'object', required: ATTRS, properties: Object.fromEntries(ATTRS.map((a) => [a, { type: 'integer', minimum: 1, maximum: 10 }])) },
    appearance: { type: 'object', required: ['height', 'build'], properties: { height: { enum: ['short', 'medium', 'tall'] }, build: { enum: ['slim', 'heavy'] } } } } } });
write('schemas/schedule-schema.json', { $schema: 'https://json-schema.org/draft/2020-12/schema', title: 'Schedule', type: 'array', items: { type: 'object',
  required: ['id', 'round', 'homeTeamId'], properties: { round: { type: 'integer' }, date: { type: 'string' }, homeTeamId: { type: 'string' }, awayTeamId: { type: ['string', 'null'] }, played: { type: 'boolean' } } } });

console.log(`Datos generados: GQJ ${gqj.length} jugadores, liga ${leagueRoster.length}, 2ª ${div2Roster.length}, 1ª ${div1Roster.length}, España ${espRoster.length}; selecciones: Mundial ${rwcCount}, 6N ${sixCount}, RC ${rcCount}, REC ${recCount}, PNC ${pncCount}.`);
