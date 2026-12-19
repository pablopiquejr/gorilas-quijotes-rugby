// Valida integridad de los packs (referencias cruzadas, atributos, calendario).
import fs from 'node:fs';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..', 'public', 'data');
const read = (p) => JSON.parse(fs.readFileSync(path.join(root, p), 'utf8'));
const ATTRS = ['speed', 'passing', 'tackling', 'stamina', 'kicking', 'catching', 'scrum', 'lineout', 'strength'];
let errors = 0;
const fail = (m) => { console.error('✗ ' + m); errors++; };

const index = read('index.json');
for (const entry of index.packs) {
  const meta = read(`${entry.path}/pack.json`);
  const teams = read(`${entry.path}/teams.json`);
  const roster = read(`${entry.path}/roster.json`);
  const schedule = read(`${entry.path}/schedule.json`);
  const teamIds = new Set(teams.map((t) => t.teamId));
  if (meta.id !== entry.id) fail(`${entry.id}: pack.json id distinto (${meta.id})`);
  const ids = new Set();
  for (const p of roster) {
    if (!teamIds.has(p.teamId)) fail(`Error de referencia cruzada: Jugador ${p.name} apunta a teamId inexistente: ${p.teamId}`);
    if (ids.has(p.id)) fail(`${entry.id}: id de jugador duplicado ${p.id}`);
    ids.add(p.id);
    for (const a of ATTRS) {
      const v = p.attributes?.[a];
      if (!Number.isInteger(v) || v < 1 || v > 10) fail(`${p.id}: atributo ${a} fuera de rango (${v})`);
    }
    if (!['short', 'medium', 'tall'].includes(p.appearance?.height) || !['slim', 'heavy'].includes(p.appearance?.build)) fail(`${p.id}: appearance inválida`);
  }
  for (const t of teams) {
    const n = roster.filter((p) => p.teamId === t.teamId).length;
    if (n < 15) fail(`${entry.id}/${t.teamId}: solo ${n} jugadores (mínimo 15)`);
  }
  for (const f of schedule) {
    if (!teamIds.has(f.homeTeamId)) fail(`${entry.id}/${f.id}: local inexistente ${f.homeTeamId}`);
    if (f.awayTeamId && !teamIds.has(f.awayTeamId)) fail(`${entry.id}/${f.id}: visitante inexistente ${f.awayTeamId}`);
  }
  console.log(`✓ ${entry.id}: ${teams.length} equipos, ${roster.length} jugadores, ${schedule.length} partidos`);
}
if (errors) { console.error(`${errors} errores`); process.exit(1); }
console.log('Validación de integridad JSON superada con éxito.');
