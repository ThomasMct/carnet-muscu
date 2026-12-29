'use strict';
/* Données (dans le téléphone, localStorage) :
   exos : { id: {name, type: 'muscu' | 'cardio', m?: catégorie choisie à la main} }
   plan : { jour (0 = dimanche): [ids] }
   logs : { 'AAAA-MM-JJ': { id: [[a, b], ...] } }  a/b = kg/reps ou minutes/km, '' si vide
   mood : { 'AAAA-MM-JJ': {f: ressenti, z: [zones], t: précision} }
   notes : { 'AAAA-MM-JJ': { id: texte } }  et exos[id].memo : à retenir à chaque fois
   day : { 'AAAA-MM-JJ': [ids] }  exercices choisis ce jour-là, dans l'ordre (rien n'est présélectionné)
   seen : lundi de la dernière semaine dont le résumé a été vu
   notif : { time, seance, streak, resume, creatine, creatineTime }  réglages des notifications
   goal : séances par semaine à atteindre pour garder le streak
   swap : { 'AAAA-MM-JJ': jour }  séance faite un autre jour que prévu */
const KEY = 'carnet-muscu';
const DAYS = [
  { s: 'Dim', t: 'Repos', c: '#a3adbc' },
  { s: 'Lun', t: 'Pecs, épaules, triceps', c: '#ff5a4d' },
  { s: 'Mar', t: 'Dos, biceps', c: '#4c93ff' },
  { s: 'Mer', t: 'Jambes, cardio', c: '#ffc928' },
  { s: 'Jeu', t: 'Repos', c: '#a3adbc' },
  { s: 'Ven', t: 'Upper', c: '#2fcf76' },
  { s: 'Sam', t: 'Jambes, cardio', c: '#f2efe6' },
];
const WEEK = [1, 2, 3, 4, 5, 6, 0];
const isRest = d => d === 0 || d === 4;

function defaults() {
  const M = 'muscu', C = 'cardio';
  const exos = {
    dc: ['Développé couché', M], di: ['Développé incliné haltères', M], ec: ['Écarté à la poulie', M],
    dm: ['Développé militaire', M], el: ['Élévations latérales', M], tp: ['Extension triceps poulie', M],
    tr: ['Tractions', M], tv: ['Tirage vertical', M], rb: ['Rowing barre', M], rp: ['Rowing poulie basse', M],
    cb: ['Curl barre', M], cm: ['Curl marteau', M],
    sq: ['Squat', M], pr: ['Presse à cuisses', M], le: ['Leg extension', M], lc: ['Leg curl', M],
    mo: ['Mollets', M], sr: ['Soulevé de terre roumain', M], fe: ['Fentes', M],
    ta: ['Tapis', C], ve: ['Vélo', C],
  };
  for (const id in exos) exos[id] = { name: exos[id][0], type: exos[id][1] };
  exos.tr.base = 'Poids du corps';
  return {
    exos, logs: {}, swap: {}, rest: 90,
    plan: {
      0: [], 4: [],
      1: ['dc', 'di', 'ec', 'dm', 'el', 'tp'],
      2: ['tr', 'tv', 'rb', 'rp', 'cb', 'cm'],
      3: ['sq', 'pr', 'le', 'lc', 'mo', 'ta'],
      5: ['dc', 'dm', 'el', 'tp', 'tv', 'rb', 'cb'],
      6: ['sr', 'pr', 'fe', 'lc', 'mo', 've'],
    },
  };
}

const $ = s => document.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return n > 0 ? n : 0; };
const fr = n => String(Math.round(n * 100) / 100).replace('.', ',');
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const toDate = s => new Date(s + 'T12:00');
const shift = (s, n) => { const d = toDate(s); d.setDate(d.getDate() + n); return iso(d); };
const today = () => iso(new Date());
const nice = s => toDate(s).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', year: s.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric' });

let db;
const raw = localStorage.getItem(KEY);
try { db = raw ? JSON.parse(raw) : defaults(); }
catch { localStorage.setItem(KEY + '-abime', raw); db = defaults(); }
const upgrade = d => { d.mood ??= {}; d.notes ??= {}; d.goal ??= 3; d.day ??= {}; d.notif = { ...NOTIF_PREFS, ...d.notif }; return d; };
upgrade(db);
let ui = { tab: 'seance', date: today() };
let lastToday = today();

let infosTimer;
function save() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); }
  catch { toast('Enregistrement impossible : mémoire pleine'); }
  clearTimeout(infosTimer); infosTimer = setTimeout(shareInfos, 400);
}

/* ---------- Calculs ---------- */
const cardio = id => db.exos[id].type === 'cardio';
// Muscu : une série compte dès qu'il y a des reps. Cardio : dès qu'il y a une durée.
const valid = (id, s) => num(cardio(id) ? s[0] : s[1]) > 0;
const setsOf = (id, date) => ((db.logs[date] || {})[id] || []).filter(s => valid(id, s));
const datesOf = id => Object.keys(db.logs).filter(d => setsOf(id, d).length).sort().reverse();
const lastBefore = (id, date) => datesOf(id).find(d => d < date);
const beats = (a, b) => !b || num(a[0]) > num(b[0]) || (num(a[0]) === num(b[0]) && num(a[1]) > num(b[1]));
const show = (id, s) => cardio(id)
  ? `${fr(num(s[0]))} min` + (num(s[1]) ? ` · ${fr(num(s[1]))} km` : '')
  : load(id, num(s[0])) + ` × ${fr(num(s[1]))}`;
// base : ce qu'on soulève déjà sans charge ajoutée ("Poids du corps", "Machine")
function load(id, kg) {
  const { base } = db.exos[id];
  if (!kg) return esc(base || 'Poids du corps');
  return (base ? esc(base) + ' +' : '') + `${fr(kg)} kg`;
}
function record(id, skipDate, skipIndex) {
  let best = null;
  for (const date of datesOf(id).reverse())
    (db.logs[date][id]).forEach((s, i) => {
      if (valid(id, s) && !(date === skipDate && i === skipIndex) && beats(s, best && best.s)) best = { s, date };
    });
  return best;
}
const dayFor = date => db.swap[date] ?? toDate(date).getDay();
const worked = date => Object.keys(db.logs[date] || {}).some(id => setsOf(id, date).length);

/* ---------- Streak : semaines d'affilée avec au moins db.goal séances ---------- */
const mondayOf = date => shift(date, -((toDate(date).getDay() + 6) % 7));
const sessionsIn = monday => WEEK.filter((_, i) => worked(shift(monday, i))).length;
// La semaine en cours ne casse jamais le streak : elle s'ajoute dès que l'objectif est atteint.
function streak() {
  const now = mondayOf(today()), done = sessionsIn(now), lit = done >= db.goal;
  const first = Object.keys(db.logs).filter(worked).sort()[0], weeks = [];
  let best = 0, run = 0;
  if (first) for (let m = mondayOf(first); m < now; m = shift(m, 7)) {
    const c = sessionsIn(m);
    run = c >= db.goal ? run + 1 : 0; best = Math.max(best, run);
    weeks.push({ m, c, ok: c >= db.goal });
  }
  const n = run + (lit ? 1 : 0);
  return { n, lit, done, left: Math.max(0, db.goal - done), best: Math.max(best, n), weeks: [...weeks, { m: now, c: done, ok: lit, now: true }] };
}
// Niveaux : [semaines d'affilée, nom, couleur]
const LEVELS = [[0, 'Éteinte', '#a9adb3'], [1, 'Étincelle', '#ffc928'], [4, 'Flamme', '#ff9430'], [8, 'Brasier', '#ff5a4d'], [16, 'Fournaise', '#4c93ff'], [26, 'Légende', '#a970ff']];
const levelOf = n => LEVELS.filter(l => n >= l[0]).length - 1;
const F_OUT = 'M12.500 1.800c.3 3.400 2.300 5 4 7.100 1.600 2 2.900 3.900 2.900 6.300a7.400 7.400 0 0 1-14.800 0c0-2.500 1.100-4.300 2.600-5.800.3 1.600 1 2.500 2 2.900-.5-4 .5-7.700 3.300-10.500z';
const F_IN = 'M12.200 12.300c.5 1.900 2.900 2.900 2.900 5.300a3.100 3.100 0 0 1-6.200 0c0-2.300 2.500-3.300 3.300-5.300z';
// La flamme grandit avec le niveau : petite, normale, triple, triple à braises, couronnée
function flame(lit, lv) {
  const side = '<path class="f-side" transform="translate(-3.400 8.300) scale(.64)" d="' + F_OUT + '"/><path class="f-side" transform="translate(27.400 8.300) scale(-.64 .64)" d="' + F_OUT + '"/>';
  const heart = `<path class="f-out" d="${F_OUT}"/><path class="f-in" d="${F_IN}"/>`;
  const art = lv < 2 ? `<g transform="translate(3.600 6.800) scale(.7)">${heart}</g>${lv ? '<path class="f-spark" d="M4 9v3M2.500 10.500h3M19.500 4v3M18 5.500h3"/>' : ''}`
    : lv === 2 ? heart : lv === 3 ? side + heart
    : lv === 4 ? side + heart + '<circle class="f-ember" cx="4.500" cy="5.500" r="1.200"/><circle class="f-ember" cx="19.800" cy="4" r="1.400"/><circle class="f-ember" cx="7.500" cy="1.500" r=".9"/>'
    : side + `<g transform="translate(1.900 4) scale(.84)">${heart}</g><path class="f-crown" d="M7 4.600 6.200-1.200l3.200 2.500L12-2.600l2.600 3.900 3.200-2.500L17 4.600z"/>`;
  return `<svg class="flame lv${lv} ${lit ? 'lit' : ''}" style="--fl:${LEVELS[lv][2]}" viewBox="0 0 24 24" aria-hidden="true">${art}</svg>`;
}
const weeksText = n => `${n > 1 ? 'semaines' : 'semaine'} d'affilée`;
const streakText = s => s.lit ? 'Semaine validée' : `Encore ${plural(s.left, 'séance')} ${s.n ? `pour passer à ${s.n + 1}` : 'pour lancer ton streak'}`;

function streakSheet() {
  const s = streak(), dlg = $('#dlg'), lv = levelOf(s.n), next = LEVELS[lv + 1], top = levelOf(s.best);
  const label = m => toDate(m).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  const from = LEVELS[lv][0], part = next ? (s.n - from) / (next[0] - from) : 1;
  dlg.style.setProperty('--day', LEVELS[lv][2]);
  dlg.innerHTML = `<header class="hero fire"><div class="row between"><p class="when">${lv ? `Niveau ${lv} sur 5` : 'Streak'}</p><button class="pill" data-act="close">Fermer</button></div>
      <div class="blaze">${flame(true, lv)}</div>
      <h2 tabindex="-1" autofocus>${LEVELS[lv][1]}</h2>
      <p class="count"><b class="fig">${s.n}</b> ${weeksText(s.n)}</p>
      <div class="gauge"><i style="transform:scaleX(${Math.max(.02, part)})"></i></div>
      <p>${next ? `Encore <b>${plural(next[0] - s.n, 'semaine')}</b> avant ${next[1]}` : 'Niveau maximum. Personne ne t\'arrête.'}</p></header>
    <div class="pad stack"><section class="panel stack"><h3>Cette semaine</h3>
        <div class="slots">${Array.from({ length: Math.max(db.goal, s.done) }, (_, i) => `<i class="${i < s.done ? 'on' : ''}"></i>`).join('')}</div><p><b>${streakText(s)}</b></p></section>
      <section class="stack"><h3>Les 5 niveaux</h3><ol class="levels">${LEVELS.slice(1).map(([min, name, color], i) => { const k = i + 1, got = k <= top;
    return `<li style="--day:${color}"><button class="${k === lv ? 'here' : ''}" data-act="level" data-n="${min}" ${got ? '' : 'disabled'}>${flame(got, k)}<span class="grow"><b>${name}</b><small>${plural(min, 'semaine')}${min > 1 ? ' d\'affilée' : ''}</small></span><em>${k === lv ? 'Ton niveau' : got ? 'Atteint' : `Encore ${min - s.n}`}</em></button></li>`; }).join('')}</ol>
        <p class="muted">Touche un niveau atteint pour revoir son animation. Ton record : ${plural(s.best, 'semaine')}.</p></section>
      <section class="stack"><h3>Séances par semaine</h3><ol class="weeks">${s.weeks.slice(-14).map(w => `<li class="${w.ok ? 'ok' : ''} ${w.now ? 'now' : ''}"><b>${w.c}</b><small>${w.now ? 'En cours' : label(w.m)}</small></li>`).join('')}</ol></section>
      <section class="panel stack"><h3>Objectif par semaine</h3><div class="chips goals">${[2, 3, 4, 5].map(g => `<button data-act="goal" data-g="${g}" aria-pressed="${g === db.goal}" aria-label="${g} séances">${g}</button>`).join('')}</div>
        <p class="muted">Les jours de repos ne comptent pas contre toi. Changer l'objectif recalcule ton streak et ton niveau.</p></section></div>`;
  if (!dlg.open) { dlg.showModal(); dlg.scrollTop = 0; }
}
// Première série de la séance qui atteint l'objectif : la flamme s'allume.
let weekOk = true;
function checkStreak(wait) {
  const s = streak(), before = weekOk;
  weekOk = s.lit;
  if (s.lit && !before) setTimeout(ignite, wait, s.n);
}
function ignite(n) {
  const el = document.createElement('div'), lv = levelOf(n), up = lv > levelOf(n - 1);
  if ($('#ignite')) $('#ignite').remove();
  el.id = 'ignite';
  el.className = `lv${lv} ${up ? 'up' : ''}`;
  el.style.setProperty('--fl', LEVELS[lv][2]);
  const embers = Array.from({ length: 6 + lv * 6 }, () => `<i style="left:${(Math.random() * 100).toFixed(1)}%;--s:${(4 + Math.random() * (3 + lv * 2)).toFixed(1)}px;--x:${(Math.random() * 80 - 40).toFixed(0)}px;animation-delay:${(Math.random() * 1.6).toFixed(2)}s"></i>`).join('');
  el.innerHTML = `<div class="halo"></div><div class="embers">${embers}</div>${up ? `<div class="morph"><span>${flame(true, lv - 1)}</span><span>${flame(true, lv)}</span></div>` : flame(true, lv)}
    ${up ? `<small>Niveau ${lv} sur 5</small><h2>${LEVELS[lv][1]}</h2>` : ''}<div class="roll" aria-hidden="true"><span>${n - 1}</span><span>${n}</span></div>
    <p role="status"><span class="sr">${up ? `Niveau ${LEVELS[lv][1]}. ` : ''}${n} </span>${weeksText(n)}</p>${up ? '' : '<small>Semaine validée</small>'}`;
  el.addEventListener('pointerdown', () => el.remove());
  el.addEventListener('animationend', e => { if (e.target === el && e.animationName === 'fade-out') el.remove(); });
  setTimeout(() => el.remove(), up ? 5200 : 3600);
  ($('#dlg').open ? $('#dlg') : document.body).append(el);
}

/* ---------- Chiffres d'une séance ---------- */
const bestOf = (id, date) => setsOf(id, date).reduce((b, s) => beats(s, b) ? s : b, null);
const loggedIds = date => Object.keys(db.logs[date] || {}).filter(id => setsOf(id, date).length);
const volume = date => loggedIds(date).filter(id => !cardio(id))
  .reduce((t, id) => t + setsOf(id, date).reduce((v, s) => v + num(s[0]) * num(s[1]), 0), 0);
const seriesOf = date => loggedIds(date).reduce((t, id) => t + setsOf(id, date).length, 0);
const big = n => Math.round(n).toLocaleString('fr-FR');
const plural = (n, w) => `${big(n)} ${w}${n > 1 ? 's' : ''}`;
/* ---------- Catégories : d'après l'icône, sauf choix à la main (exos[id].m) ---------- */
const MUSCLES = {
  pecs: ['Pecs', 1, 'couche coucheHalt supine inclineSmith inclineHalt chest fly pecPoulie pecBas pecHaut'],
  epaules: ['Épaules', 1, 'reverse militaire militaireHalt shoulder lateral lateralPoulie frontale frontalePoulie arriereEpaule'],
  triceps: ['Triceps', 1, 'triceps tricepsCorde tricepsUni tricepsHaut'],
  dos: ['Dos', 2, 'traction vertical row seatedRow diagonal rowBarre rowSmith'],
  biceps: ['Biceps', 2, 'curl curlPupitre curlBarrePoulie bicepsPoulie marteauPoulie marteau bicepsArriere bicepsBanc'],
  avantbras: ['Avant-bras', 2, 'avantPoulie avantPoignee avantBarre'],
  jambes: ['Jambes', 3, 'legExt legCurl pressDisques pressPlaques squat fente roumain mollets adduction abduction'],
  cardio: ['Cardio', 6, 'tapis velo cardio'],
  autres: ['Autres', 0, ''],
};
const guessMuscle = (name, type) => { const k = picKey(name, type); return Object.keys(MUSCLES).find(m => MUSCLES[m][2].split(' ').includes(k)) || 'autres'; };
const muscleOf = id => { const e = db.exos[id]; return e.type === 'cardio' ? 'cardio' : e.m || guessMuscle(e.name, e.type); };
const muscleColor = m => DAYS[MUSCLES[m][1]].c;
// [[catégorie, [ids]], ...] dans l'ordre d'arrivée
function byMuscle(ids) {
  const g = {};
  for (const id of ids) (g[muscleOf(id)] ??= []).push(id);
  return Object.entries(g);
}
// Aujourd'hui : ce que tu as ajouté, puis ce qui est noté. Avant : seulement ce qui a été fait.
function idsFor(date) {
  const chosen = date < today() ? [] : (db.day[date] || []).filter(id => db.exos[id]);
  return byMuscle([...new Set([...chosen, ...loggedIds(date)])]).flatMap(([, ids]) => ids);
}
const target = (id, date) => { const d = lastBefore(id, date); return Math.max(d ? setsOf(id, d).length : 0, cardio(id) ? 1 : 3); };
const complete = (id, date) => setsOf(id, date).length >= (date < today() || cardio(id) ? 1 : 3);
// Famille d'un exercice : la séance où il revient le plus souvent (le vendredi mélange tout, il compte en dernier)
function groupOf(id) {
  const n = {};
  for (const d of datesOf(id)) { const k = dayFor(d) === 6 ? 3 : dayFor(d); n[k] = (n[k] || 0) + (k === 5 ? .01 : 1); }
  const k = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return k ? +k : [1, 2, 3, 5].find(d => db.plan[d].includes(id)) || 3;
}
const colorOf = id => muscleColor(muscleOf(id));
// Gros chiffre + unité
function figure(id, s) {
  const a = fr(num(s[0])), b = fr(num(s[1]));
  if (cardio(id)) return `${a}<small> min${num(s[1]) ? ` · ${b} km` : ''}</small>`;
  if (!num(s[0])) return `${b}<small> reps</small>`;
  return `${db.exos[id].base ? '+' : ''}${a}<small> kg × ${b}</small>`;
}

const ICON = {
  seance: '<path d="M2 12h20M6 6v12M18 6v12M9.5 8.5v7M14.5 8.5v7"/>',
  histo: '<path d="M4 6h16v14H4zM4 10.5h16M8 3v4M16 3v4"/>',
  records: '<path d="M7 4h10v6a5 5 0 0 1-10 0zM7 6H3.5c0 3 1.3 4.5 3.8 4.8M17 6h3.5c0 3-1.3 4.5-3.8 4.8M12 15v5M8 20h8"/>',
};
const TABICON = {
  seance: '<rect x="2" y="8.8" width="2.8" height="6.4" rx="1.2"/><rect x="5.8" y="5" width="3.9" height="14" rx="1.5"/><rect x="9" y="10.8" width="6" height="2.4"/><rect x="14.3" y="5" width="3.9" height="14" rx="1.5"/><rect x="19.2" y="8.8" width="2.8" height="6.4" rx="1.2"/>',
  histo: '<rect x="6.6" y="2.5" width="2.4" height="5" rx="1.2"/><rect x="15" y="2.5" width="2.4" height="5" rx="1.2"/><path fill-rule="evenodd" d="M6.5 4.8h11a3.5 3.5 0 0 1 3.5 3.500v9a3.5 3.5 0 0 1-3.5 3.500h-11A3.5 3.5 0 0 1 3 17.300v-9a3.5 3.5 0 0 1 3.5-3.500zM5 9.200v1.300h14V9.200zM6.6 12.4h2.4v2.2h-2.4zM10.8 12.4h2.4v2.2h-2.4zM15 12.4h2.4v2.2h-2.4zM6.6 16.1h2.4v2.2h-2.4zM10.8 16.1h2.4v2.2h-2.4zM15 16.1h2.4v2.2h-2.4z"/>',
  records: '<path d="M6.8 3h10.400v7.300a5.2 5.2 0 0 1-10.4 0z"/><path fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" d="M6.5 5.500H3.300c0 3 1.3 5 3.9 5.300M17.5 5.500h3.200c0 3-1.3 5-3.9 5.3"/><rect x="10.8" y="14.5" width="2.4" height="4.5"/><rect x="7" y="18" width="10" height="3.2" rx="1.4"/>',
};
// Logo : une barre chargée dont la tige plie en M.
const LOGO = '<path class="l-bar" d="M12 50h16M72 50h16"/><rect class="l-out l-left" x="16.5" y="37" width="7.5" height="26" rx="2.8"/><rect class="l-out l-right" x="76" y="37" width="7.5" height="26" rx="2.8"/><rect class="l-in l-left" x="27" y="26" width="11" height="48" rx="3.5"/><rect class="l-in l-right" x="62" y="26" width="11" height="48" rx="3.5"/><path class="l-v" d="M34 32.5 50 57 66 32.5"/>';
const brand = () => `<div class="brand"><svg class="logo" viewBox="10 22 80 56" aria-hidden="true">${LOGO}</svg><b>Carnet Muscu</b>
  ${(s => `<button class="streak" data-act="streak" aria-label="Streak : ${s.n} ${weeksText(s.n)}, niveau ${LEVELS[levelOf(s.n)][1]}. ${streakText(s)}">${flame(s.lit, levelOf(s.n))}<span class="fig">${s.n}</span></button>`)(streak())}
  <button class="ghost" data-act="tab" data-tab="sauve" aria-label="Réglages et sauvegarde"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 8h8.500M18 8h2.500M3.5 16H6M12 16h8.5"/><circle cx="15" cy="8" r="2.8"/><circle cx="9" cy="16" r="2.8"/></svg></button></div>`;
const xpic = (id, move) => pic(db.exos[id].name, db.exos[id].type, move);
const icon = k => `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">${ICON[k]}</svg>`;

/* ---------- Ressenti, notes, conseil ---------- */
const MOODS = {
  forme: ['En forme', '<path class="eyes" d="M8.5 9.5v.5M15.5 9.5v.5"/><path class="mouth" d="M7.5 13.500a4.8 4.8 0 0 0 9 0z"/>'],
  normal: ['Normal', '<path class="eyes" d="M8.5 9.5v.5M15.5 9.5v.5"/><path class="mouth" d="M8.5 14.500c2 1.3 5 1.3 7 0"/>'],
  fatigue: ['Fatigué', '<path class="eyes" d="M7 10h3M14 10h3"/><path class="mouth" d="M9 15.500h6"/>'],
  courbatures: ['Courbatu', '<path class="eyes" d="M8.5 9.5v.5M15.5 9.5v.5"/><path class="mouth" d="M7.5 15.500l2.2-1.5 2.3 1.5 2.3-1.5 2.2 1.5"/>'],
  blesse: ['Blessé', '<path class="eyes" d="M7.5 8.500l2.5 2.500M10 8.5 7.5 11M14 8.500l2.5 2.500M16.5 8.5 14 11"/><path class="mouth" d="M8.5 16c2-1.5 5-1.5 7 0"/>'],
};
// Zone touchée -> familles d'exercices concernées (1 pecs/épaules/triceps, 2 dos/biceps, 3 jambes, 5 upper)
const ZONES = { 'Épaule': [1, 2, 5], 'Pecs': [1, 5], 'Dos': [1, 2, 3, 5], 'Bras': [1, 2, 5], 'Coude': [1, 2, 5], 'Poignet': [1, 2, 5], 'Hanche': [3], 'Cuisses': [3], 'Genou': [3], 'Mollet, cheville': [3] };
// Couleur et petit mot de chaque humeur
const FEEL = {
  forme: ['#2fcf76', "C'est le moment de pousser"],
  normal: ['#4c93ff', 'Régulier, ça paie toujours'],
  fatigue: ['#a970ff', 'Soigne le geste, pas la charge'],
  courbatures: ['#ff9430', 'Échauffe-toi bien avant'],
  blesse: ['#ff5a4d', 'Vas-y doucement, sans douleur'],
};
const face = f => `<svg class="face m-${f}" style="--mood:${FEEL[f][0]}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9.5"/>${MOODS[f][1]}</svg>`;
const moodText = m => [MOODS[m.f][0], ...(m.z || [])].join(', ') + (m.t ? ` : ${m.t}` : '');

function moodPanel(date) {
  const m = db.mood[date];
  if (m && !ui.mood) {
    const more = [(m.z || []).join(', '), m.t].filter(Boolean).join(' : ');
    return `<button class="mood set-mood fx-${m.f} ${ui.felt ? 'play' : ''}" style="--mood:${FEEL[m.f][0]}" data-act="mood-edit"><span class="fx" aria-hidden="true">${Array.from({ length: 7 }, (_, k) => `<i style="--i:${k}"></i>`).join('')}</span>
      <span class="orb">${face(m.f)}</span><span class="grow"><b>${MOODS[m.f][0]}</b><small>${esc(more || (date === today() ? FEEL[m.f][1] : 'Ton ressenti ce jour-là'))}</small></span>
      <span class="pen"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M4.500 19.500l1-4.500L16 4.500l3.500 3.500L9 18.500z"/></svg><span class="sr">Modifier</span></span></button>`;
  }
  const hurt = !m && Object.keys(db.mood).filter(d => d < date && d >= shift(date, -14) && db.mood[d].f === 'blesse').sort().pop();
  return `<section class="panel stack"><h2>${date === today() ? 'Comment tu te sens ?' : 'Comment tu te sentais ?'}</h2>
    ${hurt ? `<p class="muted">Le ${esc(nice(hurt))}, tu avais noté « ${esc(moodText(db.mood[hurt]))} ». Ça va mieux ?</p>` : ''}
    <div class="faces">${Object.keys(MOODS).map(f => `<button class="${ui.felt === f ? 'play' : ''}" style="--day:${FEEL[f][0]};--mood:${FEEL[f][0]}" data-act="mood" data-f="${f}" aria-pressed="${!!m && m.f === f}">${face(f)}<span>${MOODS[f][0]}</span></button>`).join('')}</div>
    ${m ? `${m.f === 'blesse' || m.f === 'courbatures' ? `<h3>Où ça ?</h3><div class="chips">${Object.keys(ZONES).map(z => `<button data-act="zone" data-z="${z}" aria-pressed="${(m.z || []).includes(z)}">${z}</button>`).join('')}</div>` : ''}
      <input data-note="mood" maxlength="140" value="${esc(m.t || '')}" placeholder="Précise si tu veux (mal dormi, reprise…)" aria-label="Préciser le ressenti">
      <div class="row"><button data-act="mood-clear">Effacer</button><button class="primary grow" data-act="mood-ok">Valider</button></div>` : ''}</section>`;
}

const noteOf = (id, date) => (db.notes[date] || {})[id] || '';
function notesBlock(id) {
  const memo = db.exos[id].memo || '', now = noteOf(id, ui.date);
  if (ui.note === id) return `<div class="notes stack"><label>Note du jour<input data-note="day" data-id="${esc(id)}" maxlength="200" value="${esc(now)}" placeholder="Douleur, dégressive, bonne sensation…"></label>
    <label>À retenir à chaque fois<input data-note="memo" data-id="${esc(id)}" maxlength="200" value="${esc(memo)}" placeholder="Siège cran 4, prise serrée…"></label>
    <button class="primary" data-act="note" data-id="${esc(id)}">Enregistrer</button></div>`;
  const d = Object.keys(db.notes).filter(x => x < ui.date && noteOf(id, x)).sort().pop();
  const lines = [memo && `<b>${esc(memo)}</b>`, now && esc(now), d && `<span class="muted">${esc(nice(d))} : ${esc(noteOf(id, d))}</span>`].filter(Boolean);
  return lines.length ? `<button class="notes said" data-act="note" data-id="${esc(id)}" aria-label="Modifier les notes">${lines.map(l => `<span>${l}</span>`).join('')}</button>` : '';
}

// Fatigue générale, ou douleur dans une zone que l'exercice sollicite
function strain(id) {
  const m = db.mood[ui.date];
  if (!m || m.f === 'forme' || m.f === 'normal') return null;
  if (m.f === 'fatigue' || !(m.z || []).length) return m.f;
  return m.z.some(z => ZONES[z] && ZONES[z].includes(groupOf(id))) ? m.f : null;
}
// Double progression : 8 à 12 reps. Toutes les séries lourdes à 12 -> on monte d'un cran.
// Les crans sont ceux que tu as déjà utilisés sur cette machine.
function advice(id) {
  const d = lastBefore(id, ui.date), state = strain(id);
  if (state === 'blesse') return { act: 'stop', t: 'Vas-y léger, ou passe', why: "Tu as signalé une douleur. Arrête l'exercice si elle revient." };
  if (!d) return { act: 'keep', t: cardio(id) ? 'Trouve ton rythme' : 'Trouve ta charge', why: cardio(id) ? 'Une allure que tu peux tenir en parlant.' : 'Prends un poids que tu tiens 10 à 12 reps propres.' };
  const sets = setsOf(id, d), away = Math.round((toDate(ui.date) - toDate(d)) / 864e5);
  if (cardio(id)) {
    const min = Math.max(...sets.map(s => num(s[0])));
    return state ? { act: 'keep', t: `Reste à ${fr(min)} min`, why: 'Pas la forme : garde un rythme facile.' } : { act: 'up', t: `Vise ${fr(min + 1)} min`, why: `${fr(min)} min la dernière fois.` };
  }
  const { base } = db.exos[id], W = Math.max(...sets.map(s => num(s[0]))), reps = sets.filter(s => num(s[0]) === W).map(s => num(s[1])), low = Math.min(...reps);
  const at = kg => kg ? `à ${base ? '+' : ''}${fr(kg)} kg` : base === 'Machine' ? 'à la machine à vide' : 'au poids du corps';
  const used = loadsOf(id, ui.date);
  const above = used.find(v => v > W * 1.02) || W + gapOf(used, W);
  const below = [...used].reverse().find(v => v < W * .98);
  if (away > 35 && below !== undefined) return { act: 'down', kg: below, reps: 10, t: `Reprends ${at(below)}`, why: `Pas fait depuis ${Math.round(away / 7)} semaines. Remonte la prochaine fois.` };
  if (state) return { act: 'keep', t: `Reste ${at(W)}`, why: state === 'fatigue' ? 'Tu es fatigué : soigne le geste, le record attendra.' : 'Zone courbaturée : échauffe-toi bien et ne force pas.' };
  if (low >= 12 && reps.length > 1) return { act: 'up', kg: above, reps: 8, t: `Monte ${at(above)}`, why: `${reps.length} séries à 12 reps ou plus ${at(W)}. Vise 8 reps.` };
  if (reps.length === 1 && low >= 8 && sets.length > 1) return { act: 'up', kg: W, reps: 8, t: `Fais 2 séries ${at(W)}`, why: `Une seule la dernière fois, avec ${fr(low)} reps.` };
  if (low < 6 && below !== undefined && Math.max(...reps) < 8) return { act: 'down', kg: below, reps: 10, t: `Consolide ${at(below)}`, why: `${fr(low)} reps ${at(W)}, c'est encore court. Vise 10 reps.` };
  const goal = low < 8 ? 8 : Math.min(12, low + 1);
  return { act: 'keep', t: `Reste ${at(W)}`, why: `Vise ${goal} reps à chaque série, tu étais descendu à ${fr(low)}.` };
}
// Charges déjà utilisées sur l'exercice, et écart habituel entre deux crans
const loadsOf = (id, until) => [...new Set(datesOf(id).filter(x => x < until).flatMap(x => setsOf(id, x).map(s => num(s[0]))))].sort((a, b) => a - b);
function gapOf(used, around) {
  const gaps = used.slice(1).map((v, i) => v - used[i]).filter((g, i) => g > used[i] * .02).sort((a, b) => a - b);
  return gaps[gaps.length >> 1] || (around < 10 ? 1 : 2.5);
}
// Un appui sur + ou - : le cran suivant de ta machine, sinon l'écart habituel
function stepValue(id, k, v, dir) {
  if (k === 1) return Math.max(0, v + dir * (cardio(id) ? .5 : 1));
  if (cardio(id)) return Math.max(0, v + dir);
  const used = loadsOf(id, '9999'), gap = gapOf(used, v), near = dir > 0 ? used.find(x => x > v + .01) : [...used].reverse().find(x => x < v - .01);
  return near !== undefined && (!v || Math.abs(near - v) <= gap * 2) ? near : Math.max(0, v + dir * gap);
}
const ARROW = { up: 'M12 19V5M6 11l6-6 6 6', keep: 'M5 9h14M5 15h14', down: 'M12 5v14M6 13l6 6 6-6', stop: 'M12 6v7M12 17.500v.5' };
function adviceBox(id) {
  if (ui.date !== today()) return '';
  const a = advice(id), on = (ui.use || {})[id];
  return `<div class="advice ${a.act}"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${ARROW[a.act]}"/></svg>
    <span class="grow"><b>${a.t}</b><span>${a.why}</span></span>${a.kg !== undefined ? `<button data-act="use" data-id="${esc(id)}" aria-pressed="${!!on}">${on ? 'Suivi' : 'Suivre'}</button>` : ''}</div>`;
}

/* ---------- Écrans ---------- */
function render() {
  document.documentElement.style.setProperty('--day', ui.tab === 'seance' ? DAYS[dayFor(ui.date)].c : '#f2efe6');
  document.querySelectorAll('#tabs button').forEach(b => {
    const on = b.dataset.tab === ui.tab;
    b.classList.toggle('on', on);
    on ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  });
  document.body.classList.toggle('focus', !!(ui.focus || ui.pick));
  if (ui.focus) $('#app').innerHTML = focusView(ui.focus);
  else if (ui.pick) $('#app').innerHTML = picker();
  else $('#app').innerHTML = (ui.tab === 'sauve' ? '' : brand()) + { seance, histo, records, sauve }[ui.tab]();
  const serie = $('.serie[aria-pressed=true]');
  if (serie) serie.parentNode.scrollLeft = serie.offsetLeft - serie.parentNode.offsetLeft - 100;
  ui.pop = ui.felt = ui.just = null;
  weekOk = streak().lit;
  movePill();
}

function weekStrip(monday) {
  const days = WEEK.map((_, i) => shift(monday, i));
  return `<header class="weekhead"><button class="ghost" data-act="date" data-date="${shift(ui.date, -7)}" aria-label="Semaine précédente">‹</button>
      <p><b>${days.includes(today()) ? 'Cette semaine' : `Semaine du ${toDate(monday).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' })}`}</b>
      <span class="muted">${days.includes(today()) ? streakText(streak()) : plural(sessionsIn(monday), 'séance')}</span></p>
      <button class="ghost" data-act="date" data-date="${shift(ui.date, 7)}" aria-label="Semaine suivante">›</button></header>
    <div class="week">${days.map(d => {
    const k = dayFor(d);
    const cls = [isRest(k) && 'rest', worked(d) && 'done', d === ui.date && 'sel', d === today() && 'today'].filter(Boolean).join(' ');
    return `<button class="${cls}" style="--day:${DAYS[k].c}" data-act="date" data-date="${d}" aria-label="${esc(nice(d))}, ${DAYS[k].t}${worked(d) ? ', faite' : ''}" aria-pressed="${d === ui.date}">
      <span>${DAYS[toDate(d).getDay()].s}</span><span class="plate">${toDate(d).getDate()}</span></button>`;
  }).join('')}</div>`;
}

// La barre se charge : une paire de disques par exercice terminé.
function barbell(ids, date) {
  const n = Math.max(ids.length, 1), full = ids.filter(id => complete(id, date)).length;
  const step = Math.min(17, 116 / n), w = step - 2.5;
  let plates = '';
  for (let i = 0; i < ids.length; i++) {
    const h = 78 - (n > 1 ? i / (n - 1) : 0) * 40, y = 42 - h / 2, x = 122 - (i + 1) * step + 2.5;
    const cls = i < full ? 'on' + (ui.pop && i === full - 1 ? ' pop' : '') : '';
    for (const px of [x, 340 - x - w]) plates += `<rect class="${cls}" x="${px.toFixed(1)}" y="${y.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${Math.min(3.5, w / 2).toFixed(1)}"/>`;
  }
  return `<svg viewBox="0 0 340 84" role="img" aria-label="${full} exercices terminés sur ${ids.length}"><path class="shaft" d="M0 42h340"/>
    <path class="collar" d="M126 30v24M214 30v24"/>${plates}</svg>`;
}
function barText(ids, date) {
  const n = ids.filter(id => complete(id, date)).length;
  return `<p class="bartext">${ids.length ? `<b>${plural(n, 'exercice')} ${n > 1 ? 'terminés' : 'terminé'} sur ${ids.length}</b> : chacun ajoute un disque de chaque côté.` : 'Ta barre est vide. Chaque exercice terminé ajoute un disque de chaque côté.'}</p>`;
}
function heroStats(date) {
  const recs = loggedIds(date).filter(id => record(id).date === date).length;
  return `<div><dt>Séries</dt><dd>${seriesOf(date)}</dd></div>
    <div><dt>Soulevé</dt><dd>${big(volume(date))}<small> kg</small></dd></div>
    <div><dt>Records</dt><dd>${recs}</dd></div>`;
}
function seance() {
  const { date } = ui, day = dayFor(date), ids = idsFor(date), future = date > today();
  const monday = mondayOf(date);
  const rest = isRest(day) && !ids.length;
  const todo = date === today() && ids.find(id => !complete(id, date)), empty = !ids.length;
  const plus = '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  let body = byMuscle(ids).map(([m, list]) => { const n = list.reduce((t, id) => t + setsOf(id, date).length, 0);
    return `<section class="cat"><h2>${MUSCLES[m][0]}<small>${n ? plural(n, 'série') : 'À faire'}</small></h2><ul class="exos">${list.map(exoRow).join('')}</ul></section>`; }).join('');
  if (rest) body = restDay(date) + (future ? '' : '<button class="wide" data-act="pick">Ajouter un exercice quand même</button>');
  else if (future) body = '<p class="lead">Tu choisiras tes exercices sur place.</p>';
  return `${weekStrip(monday)}
    <section class="hero ${rest ? 'calm' : ''}">
      <div class="row between"><p class="when">${esc(toDate(date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))}</p>
        <label class="pill">Changer<select id="swap" aria-label="Choisir une autre séance pour ce jour">${WEEK.map(k => `<option value="${k}" ${k === day ? 'selected' : ''}>${DAYS[k].s} : ${DAYS[k].t}</option>`).join('')}</select></label></div>
      <h1>${isRest(day) && !rest ? 'Séance libre' : DAYS[day].t}</h1>
      ${rest || future ? '' : `<div class="bar">${barbell(ids, date)}</div>${barText(ids, date)}<dl class="stats">${heroStats(date)}</dl>
        ${todo ? `<button class="start" data-act="focus" data-id="${esc(todo)}">${xpic(todo)}<span class="grow">${setsOf(todo, date).length ? 'Continuer' : 'Commencer'}<b>${esc(db.exos[todo].name)}</b></span><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg></button>` : ''}
        <button class="start add ${todo ? 'second' : ''}" data-act="pick">${plus}<b>${empty ? 'Ajouter mon premier exercice' : 'Ajouter un exercice'}</b></button>`}
    </section>
    <div class="pad stack">${date === today() && weekDue() ? weekCard(weekDue()) : ''}${rest || future ? '' : moodPanel(date)}${body}${!future && worked(date) ? `<button class="wide endbtn" data-act="finir">${date === today() ? 'Terminer la séance' : 'Revoir le bilan'}</button>` : ''}</div>`;
}

function weekCard(m) {
  const days = WEEK.map((_, i) => shift(m, i)).filter(worked);
  return `<button class="weekcard" data-act="semaine" data-m="${m}"><span class="discs" aria-hidden="true">${days.map((d, i) => `<i style="--day:${DAYS[dayFor(d)].c};--i:${i}"></i>`).join('')}</span>
    <span class="grow"><b>Ton résumé de la semaine</b><small>Du ${shortDay(m)} au ${shortDay(shift(m, 6))}, ${plural(days.length, 'séance')}</small></span><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5l11 7-11 7z"/></svg></button>`;
}
function restDay(date) {
  let next = shift(date, 1);
  while (isRest(dayFor(next))) next = shift(next, 1);
  const k = dayFor(next);
  return `<p class="lead">Le muscle se construit aujourd'hui. Mange, dors, et reviens plus fort.</p>
    <button class="next" style="--day:${DAYS[k].c}" data-act="date" data-date="${next}"><span>Prochaine séance, ${esc(nice(next))}</span><b>${DAYS[k].t}</b></button>`;
}

function hintUp(id) {
  if (ui.date !== today() || cardio(id)) return '';
  const a = advice(id);
  return a.act === 'up' ? ` <b class="up">↑ ${fr(a.kg)} kg</b>` : '';
}
function headInfo(id) {
  const d = lastBefore(id, ui.date), n = setsOf(id, ui.date).length, t = Math.max(target(id, ui.date), n);
  return {
    sub: n ? `Aujourd'hui ${show(id, bestOf(id, ui.date))}`.replace("Aujourd'hui", ui.date === today() ? "Aujourd'hui" : 'Ce jour-là') : d ? `Dernière fois ${show(id, bestOf(id, d))}${hintUp(id)}` : 'Première fois',
    pips: Array.from({ length: t }, (_, i) => `<i class="${i < n ? 'on' : ''}"></i>`).join(''),
  };
}
const before = (id, s) => cardio(id) ? `${fr(num(s[0]))} min` : `${num(s[0]) ? (db.exos[id].base ? '+' : '') + fr(num(s[0])) : 'PDC'} × ${fr(num(s[1]))}`;

function exoRow(id) {
  const h = headInfo(id), ok = complete(id, ui.date);
  return `<li><button class="exo ${ok ? 'ok' : ''}" data-act="focus" data-id="${esc(id)}"><span class="tile">${xpic(id)}${ok ? CHECK : ''}</span>
    <span class="grow"><b>${esc(db.exos[id].name)}</b><small class="sub">${h.sub}</small><span class="pips" aria-hidden="true">${h.pips}</span></span>
    <span class="sr">${ok ? 'terminé' : ''}</span></button></li>`;
}
const CHECK = '<svg class="done-mark" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.500 10 17.500 19.500 7"/></svg>';

/* ---------- Saisie : un exercice en plein écran ---------- */
const rawSets = id => (db.logs[ui.date] || {})[id] || [];
function slots(id) { if (ui.date < today() && rawSets(id).length) return rawSets(id).length; const d = lastBefore(id, ui.date); return Math.max(rawSets(id).length, d ? setsOf(id, d).length : 0, cardio(id) ? 1 : 3); }
function firstTodo(id) { const cur = rawSets(id), n = slots(id); for (let i = 0; i < n; i++) if (!cur[i] || !valid(id, cur[i])) return i; return null; }
function pickSet(i) {
  const s = i !== null && rawSets(ui.focus)[i];
  ui.set = i;
  ui.draft = i === null ? null : s && valid(ui.focus, s) ? [...s] : hintFor(ui.focus, i);
}
function openExo(id) { ui.focus = id; ui.note = null; pickSet(firstTodo(id)); }
const nextExo = id => { const ids = idsFor(ui.date), i = ids.indexOf(id), left = [...ids.slice(i + 1), ...ids.slice(0, Math.max(0, i))]; return left.find(x => !complete(x, ui.date)); };
const total = (id, date) => setsOf(id, date).reduce((t, s) => t + (cardio(id) ? num(s[0]) : num(s[0]) ? num(s[0]) * num(s[1]) : num(s[1])), 0);

function focusView(id) {
  const c = cardio(id), cur = rawSets(id), d = lastBefore(id, ui.date), last = d ? setsOf(id, d) : [], r = record(id), i = ui.set, next = nextExo(id);
  const n = Math.max(slots(id), i === null ? 0 : i + 1), editing = i !== null && !!cur[i] && valid(id, cur[i]), e = db.exos[id];
  const chips = Array.from({ length: n }, (_, k) => {
    const s = cur[k], ok = !!s && valid(id, s), pr = ok && r.s === s;
    return `<button class="serie ${ok ? 'ok' : ''} ${ui.just === k ? 'just' : ''}" data-act="set" data-i="${k}" aria-pressed="${k === i}" aria-label="Série ${k + 1}${ok ? ', faite' : ''}">
      <small>${pr ? '★ Record' : `Série ${k + 1}`}</small><b>${ok ? before(id, s) : last[k] ? before(id, last[k]) : '–'}</b></button>`;
  }).join('');
  const stepper = (k, label) => `<div class="step"><button data-act="step" data-k="${k}" data-d="-1" aria-label="Moins : ${label}">−</button>
      <label><span>${label}</span><input data-draft="${k}" inputmode="decimal" autocomplete="off" maxlength="6" value="${esc(ui.draft[k])}" placeholder="${k === 0 && !c ? (e.base === 'Machine' ? 'Vide' : 'PDC') : '0'}"></label>
      <button data-act="step" data-k="${k}" data-d="1" aria-label="Plus : ${label}">+</button></div>`;
  const diff = total(id, ui.date) - (d ? total(id, d) : 0), unit = c ? 'min' : num((bestOf(id, ui.date) || [0])[0]) ? 'kg' : 'reps';
  const doneBox = `<section class="finish"><span class="tile">${CHECK}</span><h2>Exercice terminé</h2><p>${plural(setsOf(id, ui.date).length, 'série')}, ${fr(Math.round(total(id, ui.date)))} ${unit} au total${d && diff ? `<br><b>${diff > 0 ? '+' : '−'}${fr(Math.abs(Math.round(diff)))} ${unit}</b> par rapport au ${esc(nice(d))}` : ''}</p></section>`;
  const go = next ? `<span>Suivant</span><b>${esc(db.exos[next].name)}</b>` : '';
  return `<header class="fbar"><button class="ghost" data-act="unfocus" aria-label="Retour à la séance"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button>
      <nav class="strip" aria-label="Exercices de la séance">${[...new Set([...idsFor(ui.date), id])].map(x => `<button class="tile ${complete(x, ui.date) ? 'ok' : ''}" data-act="focus" data-id="${esc(x)}" aria-label="${esc(db.exos[x].name)}${complete(x, ui.date) ? ', terminé' : ''}" ${x === id ? 'aria-current="true"' : ''}>${xpic(x)}${complete(x, ui.date) ? CHECK : ''}</button>`).join('')}<button class="tile more" data-act="pick" aria-label="Ajouter un exercice">+</button></nav></header>
    <div class="pad stack ftop"><section class="who"><span class="stage">${xpic(id, true)}</span>
        <div class="grow"><h1>${esc(e.name)}</h1><p>${d ? `Dernière fois <b>${show(id, bestOf(id, d))}</b>` : 'Première fois'}</p><p>${r ? `Record <b>${show(id, r.s)}</b>` : ''}</p></div></section>
      ${adviceBox(id)}
      <div class="series">${chips}<button class="serie plus" data-act="add-set" aria-label="Ajouter une série">+</button></div>
      ${i === null ? doneBox : `<section class="pad-in">${stepper(0, c ? 'Minutes' : 'Kg')}${stepper(1, c ? 'Km' : 'Reps')}</section>`}
      ${notesBlock(id)}
      <div class="row foot"><button data-act="note" data-id="${esc(id)}" aria-expanded="${ui.note === id}">Note</button><button data-act="detail" data-id="${esc(id)}">Progression</button>${editing ? `<button data-act="del-set">Effacer la série</button>` : ''}${!setsOf(id, ui.date).length && idsFor(ui.date).includes(id) ? '<button data-act="remove">Retirer</button>' : ''}</div>
      ${i === null ? '<div class="row"><button class="grow" data-act="unfocus">Voir ma séance</button><button class="grow" data-act="finir">Terminer</button></div>' : ''}
      ${i !== null && go ? `<button class="skip" data-act="focus" data-id="${esc(next)}">${go}</button>` : ''}</div>
    <div class="cta">${i !== null ? `<button data-act="valider">${CHECK}${editing ? 'Corriger' : 'Valider'} la série ${i + 1}</button>`
      : next ? `<button class="two" data-act="focus" data-id="${esc(next)}">${xpic(next)}<span class="grow">${go}</span></button>` : '<button data-act="pick">+ Ajouter un exercice</button>'}</div>`;
}
// Valeurs proposées : même série la dernière fois, ou la charge du jour si tu en as changé.
function hintFor(id, i) {
  const use = (ui.use || {})[id];
  if (use) return [use.kg ? fr(use.kg) : '', fr(use.reps)];
  const d = lastBefore(id, ui.date), last = d ? setsOf(id, d) : [], cur = (db.logs[ui.date] || {})[id] || [];
  const p = cur[i - 1], same = p && valid(id, p) && last[i] && last[i - 1] && num(p[0]) !== num(last[i - 1][0]);
  const h = same ? p : last[i] || (cur.slice(0, i).reverse().find(s => valid(id, s))) || last[last.length - 1] || ['', ''];
  return h.map(v => num(v) ? fr(num(v)) : '');
}

const plain = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
// Séances du même type, de la plus ancienne à la plus récente (les deux jours de jambes comptent ensemble)
const kindOf = d => dayFor(d) === 6 ? 3 : dayFor(d);
const alike = date => Object.keys(db.logs).filter(d => d < date && worked(d) && kindOf(d) === kindOf(date)).sort();
// Place habituelle dans la séance : 0 = en premier, 1 = en dernier, moyenne des 8 dernières fois. key : exercice ou catégorie.
function places(dates, key = id => id) {
  const seen = {};
  for (const d of [...dates].reverse()) {
    const ks = [...new Set(loggedIds(d).map(key))];
    ks.forEach((k, i) => { const l = seen[k] ??= []; if (l.length < 8) l.push(i / Math.max(1, ks.length - 1)); });
  }
  return Object.fromEntries(Object.entries(seen).map(([k, l]) => [k, l.reduce((t, x) => t + x, 0) / l.length]));
}
// Trie selon chaque série de places, de la plus importante à la moins importante. Absent d'une série : après les autres.
const inOrder = (list, ...ranks) => [...list].sort((a, b) => {
  for (const r of ranks) {
    if ((a in r) !== (b in r)) return a in r ? -1 : 1;
    if (a in r && r[a] !== r[b]) return r[a] - r[b];
  }
  return 0;
});
const allDates = () => Object.keys(db.logs).filter(worked).sort();
const byName = (a, b) => db.exos[a].name.localeCompare(db.exos[b].name, 'fr');
// Les plus faits aux 8 dernières séances du même type, dans l'ordre où tu les enchaînes
function habits(date) {
  const last = alike(date).slice(-8), n = {};
  last.forEach(d => loggedIds(d).forEach(id => { n[id] = (n[id] || 0) + 1; }));
  return inOrder(Object.keys(n).sort((a, b) => n[b] - n[a]).slice(0, 9), places(last));
}
function picker() {
  const { date } = ui, day = dayFor(date), mine = idsFor(date), often = habits(date), same = alike(date);
  const tile = id => { const d = lastBefore(id, date), on = mine.includes(id);
    return `<button class="choice ${on ? 'ok' : ''}" data-act="choose" data-id="${esc(id)}" data-n="${esc(plain(db.exos[id].name))}"><span class="tile">${xpic(id)}${on ? CHECK : ''}</span><b>${esc(db.exos[id].name)}</b><small>${d ? before(id, bestOf(id, d)) : 'Jamais fait'}${on ? '<span class="sr">, déjà ajouté</span>' : ''}</small></button>`; };
  const block = (title, ids, c, m) => ids.length ? `<section class="shelf" id="cat-${m}" style="--day:${c}"><h2>${title}</h2><div class="choices">${ids.map(tile).join('')}</div></section>` : '';
  const all = inOrder(Object.keys(db.exos).sort(byName), places(same.slice(-8)), places(same), places(allDates()));
  const cats = inOrder(Object.keys(MUSCLES).filter(m => all.some(id => muscleOf(id) === m)), places(same.slice(-8), muscleOf), places(same, muscleOf));
  return `<header class="phead"><div class="row"><button class="ghost" data-act="unfocus" aria-label="Retour à la séance"><svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="M15 5l-7 7 7 7"/></svg></button><h1>Quel exercice ?</h1></div>
      <input id="search" type="search" autocomplete="off" maxlength="60" placeholder="Chercher ou créer un exercice" aria-label="Chercher ou créer un exercice">
      <nav class="jump" aria-label="Catégories">${cats.map(m => `<button data-act="jump" data-m="${m}">${MUSCLES[m][0]}</button>`).join('')}</nav></header>
    <div class="pad stack shelves">${block('Tes habituels', often, DAYS[day].c, 'habituels')}${cats.map(m => block(MUSCLES[m][0], all.filter(id => muscleOf(id) === m), muscleColor(m), m)).join('')}
      <section class="panel stack" id="create" hidden><h2></h2><p class="muted">C'est pour quel muscle ? Il sera gardé dans ta liste.</p><div class="chips">${Object.keys(MUSCLES).map(m => `<button data-act="create" data-m="${m}">${MUSCLES[m][0]}</button>`).join('')}</div></section></div>`;
}
function filterPicker(q) {
  const words = plain(q).split(/\s+/).filter(Boolean);
  document.querySelectorAll('.choice').forEach(b => { b.hidden = !words.every(w => b.dataset.n.includes(w)); });
  document.querySelectorAll('.shelf').forEach(x => { x.hidden = !x.querySelector('.choice:not([hidden])'); });
  $('#create').hidden = !words.length || Object.values(db.exos).some(e => plain(e.name) === plain(q));
  $('.jump').hidden = !!words.length;
  const guess = guessMuscle(q, 'muscu');
  document.querySelectorAll('#create [data-m]').forEach(b => b.setAttribute('aria-pressed', b.dataset.m === guess && guess !== 'autres'));
  $('#create h2').textContent = `Créer « ${q.trim()} »`;
}

function rowFor(id) {
  const r = record(id);
  return `<li><button class="item" data-act="detail" data-id="${esc(id)}"><span class="tile" style="--day:${colorOf(id)}">${xpic(id)}</span>
    <span class="grow">${esc(db.exos[id].name)}${r ? `<small class="sub">${esc(nice(r.date))}</small>` : ''}</span><b class="fig">${r ? figure(id, r.s) : '–'}</b></button></li>`;
}

function histo() {
  const month = ui.month ??= today().slice(0, 7), first = month + '-01', offset = (toDate(first).getDay() + 6) % 7;
  const move = n => { const d = toDate(first); d.setMonth(d.getMonth() + n); return iso(d).slice(0, 7); };
  const count = new Date(+month.slice(0, 4), +month.slice(5), 0).getDate();
  const cells = Array.from({ length: count }, (_, i) => `${month}-${pad(i + 1)}`);
  const done = cells.filter(worked).reverse(), recs = {};
  Object.keys(db.exos).forEach(id => { const r = record(id); if (r) recs[r.date] = (recs[r.date] || 0) + 1; });
  const title = toDate(first).toLocaleDateString('fr-FR', { month: 'long', year: 'numeric' });
  return `<div class="pad stack top"><div class="row between"><h1 class="cap">${title}</h1>
      <div class="row"><button class="ghost" data-act="month" data-m="${move(-1)}" aria-label="Mois précédent">‹</button>
      <button class="ghost" data-act="month" data-m="${move(1)}" ${month >= today().slice(0, 7) ? 'disabled' : ''} aria-label="Mois suivant">›</button></div></div>
    <div class="cal">${WEEK.map(k => `<span>${DAYS[k].s}</span>`).join('')}${'<i></i>'.repeat(offset)}${cells.map(d => worked(d)
    ? `<button class="plate" style="--day:${DAYS[dayFor(d)].c}" data-act="open" data-date="${d}" aria-label="${esc(nice(d))}, ${DAYS[dayFor(d)].t}">${+d.slice(8)}</button>`
    : `<span class="${d === today() ? 'now' : ''}">${+d.slice(8)}</span>`).join('')}</div>
    <dl class="stats dark"><div><dt>Séances</dt><dd>${done.length}</dd></div><div><dt>Séries</dt><dd>${big(done.reduce((t, d) => t + seriesOf(d), 0))}</dd></div>
      <div><dt>Soulevé</dt><dd>${fr(Math.round(done.reduce((t, d) => t + volume(d), 0) / 100) / 10)}<small> t</small></dd></div></dl>
    ${[...new Set(done.map(mondayOf))].map(m => `<section class="weekblock"><div class="row between"><h2>${m === mondayOf(today()) ? 'Cette semaine' : `Semaine du ${shortDay(m)}`}</h2><button data-act="semaine" data-m="${m}" aria-label="Résumé de la semaine du ${shortDay(m)}">Résumé</button></div><ul class="rows">${done.filter(d => mondayOf(d) === m).map(d => `<li><button class="item" data-act="open" data-date="${d}"><i class="slab" style="--day:${DAYS[dayFor(d)].c}"></i>
      <span class="grow"><b>${DAYS[dayFor(d)].t}</b><small class="sub">${esc(nice(d))}, ${plural(loggedIds(d).length, 'exercice')}, ${plural(seriesOf(d), 'série')}</small></span>
      ${db.mood[d] ? `<span class="felt" title="${esc(moodText(db.mood[d]))}">${face(db.mood[d].f)}<span class="sr">${esc(moodText(db.mood[d]))}</span></span>` : ''}
      ${recs[d] ? `<span class="medal">${icon('records')}${recs[d]}<span class="sr"> records</span></span>` : ''}</button></li>`).join('')}</ul></section>`).join('') || '<p class="muted">Aucune séance ce mois-ci.</p>'}</div>`;
}

function records() {
  const list = Object.keys(db.exos).map(id => ({ id, r: record(id), g: muscleOf(id) })).filter(x => x.r);
  if (!list.length) return `<div class="pad stack top"><h1>Records</h1><p class="lead">Ta première série validée posera ton premier record.</p></div>`;
  const latest = [...list].sort((a, b) => b.r.date.localeCompare(a.r.date)).slice(0, 6), g = ui.group || '';
  const all = allDates(), shown = inOrder(list.filter(x => !g || x.g === g).map(x => x.id).sort(byName), places(all.slice(-20)), places(all));
  const groups = [['', 'Tout'], ...Object.keys(MUSCLES).filter(m => list.some(x => x.g === m)).map(m => [m, MUSCLES[m][0]])];
  return `<div class="pad stack top"><h1>Records</h1><p class="muted">Les derniers tombés</p></div>
    <div class="reel">${latest.map(({ id, r }) => `<button class="trophy" style="--day:${colorOf(id)}" data-act="detail" data-id="${esc(id)}">
      ${xpic(id)}<span>${esc(db.exos[id].name)}</span><b class="fig">${figure(id, r.s)}</b><small>${esc(nice(r.date))}</small></button>`).join('')}</div>
    <div class="pad stack"><div class="chips">${groups.map(([k, t]) => `<button data-act="group" data-g="${k}" aria-pressed="${k === g}" style="--day:${k ? muscleColor(k) : '#f2efe6'}">${t}</button>`).join('')}</div>
    ${byMuscle(shown).sort((a, b) => Object.keys(MUSCLES).indexOf(a[0]) - Object.keys(MUSCLES).indexOf(b[0])).map(([m, ids]) => `<section><h2>${MUSCLES[m][0]}</h2><ul class="rows">${ids.map(rowFor).join('')}</ul></section>`).join('')}</div>`;
}

function sauve() {
  const dates = Object.keys(db.logs).filter(worked);
  return `<div class="pad stack top"><div class="row"><button class="ghost" data-act="tab" data-tab="seance" aria-label="Retour">‹</button><h1>Réglages</h1></div>
    <dl class="stats dark"><div><dt>Séances</dt><dd>${dates.length}</dd></div><div><dt>Séries</dt><dd>${big(dates.reduce((t, d) => t + seriesOf(d), 0))}</dd></div>
      <div><dt>Soulevé</dt><dd>${big(dates.reduce((t, d) => t + volume(d), 0) / 1000)}<small> t</small></dd></div></dl>
    <section class="panel stack"><h2>Protège tes données</h2>
      <p class="muted">Les mises à jour de l'appli ne touchent pas à tes séances. L'export sert seulement si tu perds ou changes de téléphone.</p>
      <button class="primary wide" data-act="export">Exporter mes données</button>
      <button class="wide" data-act="import">Restaurer une sauvegarde</button></section>
    ${notifPanel()}
    <section class="panel stack"><h2>Repos entre les séries</h2>
      <label class="row"><input id="rest" inputmode="numeric" value="${esc(db.rest)}" aria-label="Repos en secondes"><span>secondes</span></label></section>
    <button class="wide" data-act="replay">Revoir l'animation de lancement</button></div>`;
}

/* ---------- Fiche d'un exercice ---------- */
let points = [];
function detail(id) {
  const r = record(id), dates = datesOf(id), c = cardio(id);
  const byLoad = dates.some(d => setsOf(id, d).some(s => num(s[0])));
  points = [...dates].reverse().map(d => ({ d, s: bestOf(id, d) })).map(p => ({ ...p, v: num(p.s[byLoad ? 0 : 1]), id }));
  const gain = points.length > 1 ? Math.max(...points.map(p => p.v)) - points[0].v : 0;
  $('#dlg').style.setProperty('--day', colorOf(id));
  $('#dlg').innerHTML = `<header class="hero"><div class="row between"><p class="when">${r ? `Record du ${esc(nice(r.date))}` : 'Pas encore de record'}</p><button class="pill" data-act="close">Fermer</button></div>
      <h2 tabindex="-1" autofocus>${esc(db.exos[id].name)}</h2>${r ? `<p class="fig huge">${figure(id, r.s)}</p>` : ''}${xpic(id, true)}
      ${gain > 0 ? `<p class="gain">+${fr(gain)} ${c ? 'min' : byLoad ? 'kg' : 'reps'} depuis le ${esc(nice(points[0].d))}</p>` : ''}</header>
    <div class="pad stack">${points.length > 1 ? `<section><h3>${c ? 'Durée' : byLoad ? 'Charge la plus lourde' : 'Meilleures reps'} par séance</h3><p id="tip" class="muted" aria-live="off"></p>${chart(byLoad ? c ? 'min' : 'kg' : 'reps')}</section>` : ''}
    <h3>Toutes les séances</h3><ul class="rows">${dates.map(d => `<li><small class="sub">${esc(nice(d))}${db.mood[d] && db.mood[d].f !== 'normal' ? `, ${esc(moodText(db.mood[d]).toLowerCase())}` : ''}</small>${setsOf(id, d).map(s => `<span class="tag">${before(id, s)}</span>`).join('')}${noteOf(id, d) ? `<p class="muted">${esc(noteOf(id, d))}</p>` : ''}</li>`).join('') || '<li class="muted">Pas encore de séance.</li>'}</ul>
    ${c ? '' : `<label class="stack">Catégorie<select id="muscle" data-id="${esc(id)}">${Object.keys(MUSCLES).filter(m => m !== 'cardio').map(m => `<option value="${m}" ${m === muscleOf(id) ? 'selected' : ''}>${MUSCLES[m][0]}</option>`).join('')}</select></label>`}
    <button class="wide" data-act="rename" data-id="${esc(id)}">Renommer l'exercice</button></div>`;
  $('#dlg').showModal(); $('#dlg').scrollTop = 0;
  if (points.length > 1) pick(points.length - 1);
}
function chart(unit) {
  const W = 340, H = 170, L = 34, R = 12, T = 10, B = 24, vs = points.map(p => p.v);
  const range = Math.max(...vs) - Math.min(...vs) || Math.max(...vs) * .2 || 1;
  const step = [.5, 1, 2, 5, 10, 20, 50, 100].find(s => range / s <= 4) || 200;
  const lo = Math.floor(Math.min(...vs) / step) * step, hi = Math.max(lo + step, Math.ceil(Math.max(...vs) / step) * step);
  const t0 = +toDate(points[0].d), t1 = +toDate(points[points.length - 1].d);
  points.forEach(p => { p.x = L + (toDate(p.d) - t0) / (t1 - t0) * (W - L - R); p.y = T + (hi - p.v) / (hi - lo) * (H - T - B); });
  let grid = '';
  for (let v = lo; v <= hi + 1e-9; v += step) { const y = T + (hi - v) / (hi - lo) * (H - T - B); grid += `<path class="grid" d="M${L} ${y}H${W - R}"/><text x="${L - 6}" y="${y + 4}" text-anchor="end">${fr(v)}</text>`; }
  const label = d => toDate(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
  return `<svg id="chart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Évolution en ${unit}, détail dans la liste ci-dessous">${grid}
    <text x="${L}" y="${H - 4}">${label(points[0].d)}</text><text x="${W - R}" y="${H - 4}" text-anchor="end">${label(points[points.length - 1].d)}</text>
    <path id="cross" d=""/><path class="line" d="M${points.map(p => `${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join('L')}"/><circle id="mark" r="6"/></svg>`;
}
function pick(i) {
  const p = points[i];
  $('#cross').setAttribute('d', `M${p.x} 10V146`);
  $('#mark').setAttribute('cx', p.x); $('#mark').setAttribute('cy', p.y);
  $('#tip').innerHTML = `<b>${show(p.id, p.s)}</b>, ${esc(nice(p.d))}`;
}
for (const type of ['pointermove', 'pointerdown']) document.addEventListener(type, e => {
  const svg = e.target.closest && e.target.closest('#chart');
  if (!svg) return;
  const box = svg.getBoundingClientRect(), x = (e.clientX - box.left) / box.width * 340;
  pick(points.reduce((b, p, i) => Math.abs(p.x - x) < Math.abs(points[b].x - x) ? i : b, 0));
});

/* ---------- Saisie ---------- */
function setValue(id, i, k, v) {
  const log = db.logs[ui.date] ??= {}, sets = log[id] ??= [];
  while (sets.length <= i) sets.push(['', '']);
  sets[i][k] = v;
  save();
}
// Annonce un record ou un streak après une série.
function finish(id, i) {
  const s = db.logs[ui.date][id][i], before = record(id, ui.date, i);
  const pr = valid(id, s) && before && beats(s, before.s);
  checkStreak(pr ? 2600 : 250);
  if (pr) {
    celebrate(id, s);
    if (navigator.vibrate) navigator.vibrate([80, 60, 80]);
  }
}

document.addEventListener('input', e => {
  if (e.target.id === 'search') return filterPicker(e.target.value);
  const { note, id } = e.target.dataset, v = e.target.value.slice(0, 200);
  if (note === 'mood') db.mood[ui.date].t = v.trim();
  else if (note === 'memo') db.exos[id].memo = v.trim();
  else if (note === 'day') {
    (db.notes[ui.date] ??= {})[id] = v.trim();
    if (!v.trim()) delete db.notes[ui.date][id];
    if (!Object.keys(db.notes[ui.date]).length) delete db.notes[ui.date];
  }
  if (note) return save();
  if (e.target.dataset.draft) ui.draft[+e.target.dataset.draft] = v.trim();
});
document.addEventListener('focusin', e => { if (e.target.dataset.draft) e.target.select(); });
document.addEventListener('change', e => {
  const t = e.target;
  if (t.id === 'swap') {
    const k = +t.value;
    if (k === toDate(ui.date).getDay()) delete db.swap[ui.date]; else db.swap[ui.date] = k;
    save(); render();
  } else if (t.id === 'rest') {
    db.rest = Math.min(900, Math.max(10, Math.round(num(t.value)) || 90)); t.value = db.rest; save();
  } else if (t.dataset.time) { if (/^\d\d:\d\d$/.test(t.value)) { db.notif[t.dataset.time] = t.value; save(); } keepStrip(render); }
  else if (t.id === 'muscle') { db.exos[t.dataset.id].m = t.value; save(); keepStrip(render); }
  else if (t.id === 'file') restore(t);
});
// Redessine sans perdre la position de la rangée d'icônes ni de la page
function keepStrip(draw) { const el = $('.strip'), x = el ? el.scrollLeft : 0, y = scrollY; draw(); if ($('.strip')) $('.strip').scrollLeft = x; scrollTo(0, y); }
addEventListener('popstate', () => { if ($('#bilan')) return closeBilan(); if (!ui.focus && !ui.pick) return; ui.focus = null; ui.pick = false; if ($('#dlg').open) $('#dlg').close(); ui.pop = true; render(); scrollTo(0, 0); });

/* ---------- Passage d'un onglet à l'autre ---------- */
const ORDER = ['seance', 'histo', 'records', 'sauve'];
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
// La bulle et la vague suivent des ressorts : x = position, d = hauteur de la bulle, a = présence (0 dans Réglages).
// Plus la bulle va vite, plus elle plonge dans la barre ; elle rebondit en arrivant. Un nouvel appui en route repart d'où elle est.
const bub = { x: null, vx: 0, d: 1, vd: 0, a: 1, va: 0, raf: 0, last: 0 };
function drawDock() {
  const nav = $('#tabs'), W = nav.clientWidth, H = nav.clientHeight, { x, d, a, vx } = bub, k = Math.max(0, a * d);
  const w = 50 + 6 * k, y = 37 * k, top = `M0 0H${(x - w).toFixed(1)}C${(x - 31).toFixed(1)} 0 ${(x - 37).toFixed(1)} ${y.toFixed(1)} ${x.toFixed(1)} ${y.toFixed(1)}S${(x + 31).toFixed(1)} 0 ${(x + w).toFixed(1)} 0H${W}`;
  $('.d-edge').setAttribute('d', top); $('.d-fill').setAttribute('d', `${top}V${H + 200}H0Z`);
  const s = Math.max(0, a) * (.76 + .24 * d), pull = Math.min(.22, Math.abs(vx) / 4500);
  $('#pill').style.transform = `translate(${x.toFixed(1)}px,${(2 + (1 - d) * 27).toFixed(1)}px) scale(${(s * (1 + pull)).toFixed(3)},${(s * (1 - pull)).toFixed(3)})`;
}
function movePill(jump) {
  const on = $('#tabs .on');
  if (!$('#tabs').clientWidth) return; // barre cachée (saisie d'un exercice)
  if (on) bub.tx = on.offsetLeft + on.offsetWidth / 2;
  bub.ta = on ? 1 : 0;
  if (bub.x === null || bub.a < .05) { bub.x = bub.tx ?? 60; bub.vx = 0; if (bub.last === 0) bub.a = bub.ta; }
  if (jump === true || calm()) { Object.assign(bub, { x: bub.tx ?? bub.x, vx: 0, d: 1, vd: 0, a: bub.ta, va: 0 }); return drawDock(); }
  if (!bub.raf) { bub.last = performance.now(); bub.raf = requestAnimationFrame(swim); }
}
function swim(t) {
  let dt = Math.min(.04, Math.max(.001, (t - bub.last) / 1000));
  bub.last = t;
  for (const h = dt / 4; dt > 1e-6; dt -= h) {
    const far = bub.tx - bub.x, low = 1 - Math.min(.8, Math.abs(bub.vx) / 850);
    bub.vx += (far * 210 - bub.vx * 25) * h; bub.x += bub.vx * h;
    bub.vd += ((low - bub.d) * 520 - bub.vd * 21) * h; bub.d += bub.vd * h;
    bub.va += ((bub.ta - bub.a) * 420 - bub.va * 28) * h; bub.a += bub.va * h;
  }
  const still = Math.abs(bub.tx - bub.x) < .2 && Math.abs(bub.vx) < 4 && Math.abs(1 - bub.d) < .004 && Math.abs(bub.vd) < .05 && Math.abs(bub.ta - bub.a) < .004;
  if (still) Object.assign(bub, { x: bub.tx, vx: 0, d: 1, vd: 0, a: bub.ta, va: 0 });
  drawDock();
  bub.raf = still ? 0 : requestAnimationFrame(swim);
}
addEventListener('resize', () => movePill(true));
// Éclaboussure quand la bulle ressort
function splashDrops() {
  const nav = $('#tabs'), x = bub.tx;
  for (let i = 0; i < 9; i++) {
    const p = document.createElement('i'), ang = Math.PI * (1.12 + i / 8 * .76), far = 44 + Math.random() * 26, size = 4 + Math.random() * 5;
    p.className = 'drop'; p.style.cssText = `left:${x}px;width:${size}px;height:${size}px`;
    nav.append(p);
    const dx = Math.cos(ang) * far, dy = Math.sin(ang) * far;
    p.animate([{ transform: 'translate(-50%,-50%) scale(.3)', opacity: 0 }, { transform: `translate(${dx * .7}px,${dy}px)`, opacity: 1, offset: .45, easing: 'ease-in' }, { transform: `translate(${dx * 1.15}px,${dy * .35}px) scale(.2)`, opacity: 0 }],
      { duration: 620, delay: 250, easing: 'cubic-bezier(.1,.7,.4,1)', fill: 'backwards' }).onfinish = () => p.remove();
  }
}
// La page arrive du côté de l'onglet touché, bloc après bloc, puis chaque écran a son petit détail
function enterPage(dir) {
  const b = $('#tabs .on');
  if (b) { b.classList.remove('go'); void b.offsetWidth; b.classList.add('go'); }
  if (calm()) return;
  if (b) splashDrops();
  const ease = 'cubic-bezier(.2,.85,.25,1)', all = q => [...$('#app').querySelectorAll(q)];
  all(':scope > :not(.brand, .pad), :scope > .pad > *').slice(0, 10).forEach((e, i) => e.animate([{ transform: `translateX(${dir * 70}px)`, opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 380, delay: i * 35, easing: ease, fill: 'backwards' }));
  const pop = (q, step, frames) => all(q).slice(0, 24).forEach((e, i) => e.animate([frames(i), { transform: 'none', opacity: 1 }], { duration: 420, delay: 140 + i * step, easing: 'cubic-bezier(.2,1.5,.4,1)', fill: 'backwards' }));
  if (ui.tab === 'histo') pop('.cal .plate', 22, () => ({ transform: 'scale(0)', opacity: 0 }));
  if (ui.tab === 'records') pop('.trophy', 70, () => ({ transform: 'translateX(120px) rotate(8deg)', opacity: 0 }));
  if (ui.tab === 'seance') pop('.bar rect', 20, i => ({ transform: `translateX(${i % 2 ? 90 : -90}px)`, opacity: 0 }));
}

const actions = {
  tab(d) {
    const from = ORDER.indexOf(ui.tab), to = ORDER.indexOf(d.tab);
    if (from === to) return scrollTo({ top: 0, behavior: calm() ? 'auto' : 'smooth' });
    ui.tab = d.tab; render(); scrollTo(0, 0); enterPage(to > from ? 1 : -1);
  },
  mood(d) {
    const m = db.mood[ui.date] ??= {};
    m.f = d.f; if (d.f !== 'blesse' && d.f !== 'courbatures') delete m.z;
    ui.mood = d.f !== 'forme' && d.f !== 'normal'; ui.felt = d.f; save(); render();
  },
  zone(d) {
    const m = db.mood[ui.date], z = m.z || [];
    m.z = z.includes(d.z) ? z.filter(x => x !== d.z) : [...z, d.z]; save(); render();
  },
  'mood-edit'() { ui.mood = true; render(); },
  'mood-ok'() { ui.mood = false; ui.felt = db.mood[ui.date].f; render(); },
  'mood-clear'() { delete db.mood[ui.date]; ui.mood = false; save(); render(); },
  note(d) { ui.note = ui.note === d.id ? null : d.id; keepStrip(render); },
  use(d) {
    ui.use ??= {};
    if (ui.use[d.id]) delete ui.use[d.id]; else { const a = advice(d.id); ui.use[d.id] = { kg: a.kg, reps: a.reps }; }
    pickSet(ui.set ?? slots(d.id)); keepStrip(render);
  },
  date(d) { ui.date = d.date; ui.mood = false; ui.note = null; ui.use = {}; render(); },
  month(d) { ui.month = d.m; render(); },
  group(d) { const x = scrollY; ui.group = d.g; render(); scrollTo(0, x); },
  focus(d) {
    if (!ui.focus && !ui.pick) history.pushState({ exo: 1 }, '');
    ui.pick = false; openExo(d.id); render(); scrollTo(0, 0);
    const on = $('.strip [aria-current]'); on.parentNode.scrollLeft = on.offsetLeft - (on.parentNode.clientWidth - on.offsetWidth) / 2;
  },
  unfocus() { history.back(); },
  set(d) { pickSet(+d.i); keepStrip(render); },
  step(d) {
    const k = +d.k, input = $(`[data-draft="${k}"]`), v = stepValue(ui.focus, k, num(ui.draft[k]), +d.d);
    input.value = ui.draft[k] = v ? fr(v) : '';
    if (!matchMedia('(prefers-reduced-motion: reduce)').matches) input.animate([{ transform: `translateY(${-d.d * 10}px)`, opacity: .3 }, { transform: 'none', opacity: 1 }], { duration: 160, easing: 'ease-out' });
  },
  valider() {
    const id = ui.focus, i = ui.set, s = rawSets(id)[i], isNew = !s || !valid(id, s);
    if (!valid(id, ui.draft)) return toast(cardio(id) ? 'Indique une durée' : 'Indique tes reps');
    setValue(id, i, 0, ui.draft[0]); setValue(id, i, 1, ui.draft[1]);
    finish(id, i);
    ui.just = i; pickSet(firstTodo(id)); keepStrip(render);
    $('.cta button').focus({ preventScroll: true });
    if (isNew && !cardio(id) && ui.date === today()) startRest();
  },
  open(d) { ui.tab = 'seance'; ui.mood = false; ui.note = null; ui.use = {}; ui.date = d.date; render(); scrollTo(0, 0); },
  pick() {
    if (!ui.focus && !ui.pick) history.pushState({ exo: 1 }, '');
    ui.focus = null; ui.pick = true; render(); scrollTo(0, 0);
  },
  choose(d) {
    const list = db.day[ui.date] ??= idsFor(ui.date);
    if (!list.includes(d.id)) list.push(d.id);
    save(); actions.focus(d);
  },
  jump(d) { document.getElementById('cat-' + d.m).scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); },
  create(d) {
    const id = 'x' + Date.now().toString(36);
    db.exos[id] = { name: $('#search').value.trim(), type: d.m === 'cardio' ? 'cardio' : 'muscu', ...(d.m !== 'cardio' && { m: d.m }) };
    actions.choose({ id });
  },
  remove() {
    db.day[ui.date] = (db.day[ui.date] || []).filter(id => id !== ui.focus);
    save(); history.back();
  },
  'add-set'() { pickSet(Math.max(slots(ui.focus), ui.set === null ? 0 : ui.set + 1)); keepStrip(render); },
  'del-set'() {
    const id = ui.focus, sets = rawSets(id);
    sets.splice(ui.set, 1);
    if (!sets.length) delete db.logs[ui.date][id];
    save(); pickSet(firstTodo(id)); keepStrip(render);
  },
  detail(d) { detail(d.id); },
  finir() {
    if (ui.focus) { ui.focus = null; ui.pop = true; render(); scrollTo(0, 0); } else history.pushState({ exo: 1 }, '');
    actions['rest-stop'](); bilan(ui.date);
  },
  semaine(d) { history.pushState({ exo: 1 }, ''); weekStory(d.m); },
  slide(d) { +d.d ? $('#bilan').go(1) : history.back(); },
  notif(d) { db.notif[d.k] = !db.notif[d.k]; save(); keepStrip(render); $(`[data-k="${d.k}"]`).focus({ preventScroll: true }); },
  'notif-on': () => enablePush(),
  'notif-off': () => disablePush(),
  async 'notif-code'() {
    try { await navigator.clipboard.writeText(notifCode()); } catch { return toast('Copie impossible, réessaie'); }
    push.copied = notifCode(); localStorage.setItem(PUSH, JSON.stringify(push)); keepStrip(render); toast('Code copié');
  },
  async 'notif-test'() {
    const n = Math.floor(Math.random() * 1000); // une phrase au hasard à chaque essai
    const list = [['jour', notifText(notifInfos(), new Date(), n)], ...(db.notif.creatine ? [['creatine', creatineText(n)]] : [])];
    try { const reg = await navigator.serviceWorker.ready; for (const [tag, n] of list) await reg.showNotification(n.title, { body: n.body, icon: 'icon-192.png', tag, data: n.url }); } catch { toast('Essai impossible ici'); }
  },
  streak() { streakSheet(); },
  level(d) { ignite(+d.n); },
  goal(d) { db.goal = +d.g; save(); render(); streakSheet(); $(`[data-act=goal][data-g="${d.g}"]`).focus(); },
  replay() { ui.tab = 'seance'; render(); scrollTo(0, 0); splash(true); },
  close() { $('#dlg').close(); },
  rename(d) {
    const name = (prompt("Nouveau nom de l'exercice", db.exos[d.id].name) || '').trim().slice(0, 60);
    if (name) { db.exos[d.id].name = name; save(); $('#dlg').close(); keepStrip(render); }
  },
  rest(d) { restEnd = Math.max(restEnd, Date.now()) + d.d * 1000; tick(); },
  'rest-stop'() { clearInterval(restTimer); $('#timer').hidden = true; },
  export: exportData,
  import() { $('#file').click(); },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-act]');
  if (b) actions[b.dataset.act](b.dataset, b);
});

/* ---------- Repos, messages ---------- */
let restEnd = 0, restTimer, toastTimer;
function startRest() {
  clearInterval(restTimer);
  restEnd = Date.now() + db.rest * 1000;
  $('#timer').hidden = false;
  restTimer = setInterval(tick, 250); tick();
}
function tick() {
  const left = Math.max(0, Math.ceil((restEnd - Date.now()) / 1000)), was = $('#timer').classList.contains('end');
  $('#timer-val').textContent = left ? `${Math.floor(left / 60)}:${pad(left % 60)}` : 'Go !';
  $('#timer').style.setProperty('--p', Math.min(1, Math.max(0, (restEnd - Date.now()) / 1000 / db.rest)));
  $('#timer').classList.toggle('end', !left);
  if (!left && !was && navigator.vibrate) navigator.vibrate(400);
}
function toast(msg) {
  $('#toast').textContent = msg; $('#toast').className = 'show';
  clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('show'), 3000);
}

function celebrate(id, s) {
  toast('');
  $('#toast').className = 'show pr';
  $('#toast').style.setProperty('--day', DAYS[dayFor(ui.date)].c);
  $('#toast').innerHTML = `<span>Nouveau record</span><b class="fig">${figure(id, s)}</b><span>${esc(db.exos[id].name)}</span>`;
  confetti(28, document.body);
}
function confetti(n, parent) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colors = [1, 2, 3, 5, 6].map(k => DAYS[k].c);
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i'), a = Math.random() * Math.PI * 2, d = 90 + Math.random() * 170 * (n > 30 ? 1.6 : 1);
    p.className = 'confetti'; p.style.background = colors[i % 5];
    parent.append(p);
    p.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 },
      { transform: `translate(${Math.cos(a) * d}px, ${Math.sin(a) * d + 140}px) scale(.4)`, opacity: 0 }],
      { duration: 900 + Math.random() * 600, easing: 'cubic-bezier(.15,.7,.4,1)' }).onfinish = () => p.remove();
  }
}

/* ---------- Fin de séance : un écran par record, puis le bilan ---------- */
// Records battus ce jour-là, comparés à tout ce qui a été fait avant. prev absent : premier essai de l'exercice.
function recordsOf(date) {
  return loggedIds(date).map(id => {
    const now = bestOf(id, date), prev = datesOf(id).filter(d => d < date).map(d => bestOf(id, d)).reduce((b, x) => beats(x, b) ? x : b, null);
    return { id, now, prev };
  }).filter(r => beats(r.now, r.prev)).sort((a, b) => !!b.prev - !!a.prev);
}
function gainText({ id, now, prev }) {
  const k = num(now[0]) > num(prev[0]) ? 0 : 1;
  return `+${fr(num(now[k]) - num(prev[k]))} ${(cardio(id) ? ['min', 'km'] : ['kg', num(now[1]) - num(prev[1]) > 1 ? 'reps' : 'rep'])[k]}`;
}
function story(label, slides) {
  const el = document.createElement('div');
  el.id = 'bilan'; el.setAttribute('role', 'dialog'); el.setAttribute('aria-modal', 'true'); el.setAttribute('aria-label', label);
  let at = 0;
  const last = slides.length - 1;
  el.go = d => {
    at = Math.min(last, Math.max(0, at + d));
    const x = slides[at];
    el.innerHTML = x.html;
    const here = el.firstChild;
    if (last) here.insertAdjacentHTML('afterbegin', `<div class="bars" aria-hidden="true">${slides.map((_, i) => `<i class="${i < at ? 'past' : i === at && i < last ? 'now' : ''}"></i>`).join('')}</div>`);
    here.querySelector('button').focus({ preventScroll: true });
    countAll(here);
    if (x.enter) x.enter(here);
    if (x.party) setTimeout(() => { if (!here.isConnected) return; confetti(x.party, here); if (navigator.vibrate) navigator.vibrate(x.party > 30 ? 200 : [60, 40, 120]); }, x.wait || 350);
  };
  el.addEventListener('animationend', e => { if (e.target.matches('.bars .now')) el.go(1); });
  el.addEventListener('click', e => { if (!e.target.closest('button') && at < last) el.go(e.clientX < innerWidth * .3 ? -1 : 1); });
  for (const x of ['#app', '#tabs']) $(x).inert = true;
  document.body.append(el); el.go(0);
}
const NEXT = '<button class="nextslide" data-act="slide" data-d="1">Suivant</button>';
const CLOSE = '<div class="endbar"><button class="primary wide" data-act="slide" data-d="0">Fermer</button></div>';
// Les nombres marqués data-n montent de 0 à leur valeur
function countAll(node) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const els = [...node.querySelectorAll('[data-n]')], start = performance.now() + 250;
  const step = t => {
    if (!node.isConnected) return;
    const p = Math.min(1, Math.max(0, (t - start) / 900)), k = 1 - (1 - p) ** 3;
    els.forEach(e => { e.textContent = big(+e.dataset.n * k); });
    if (p < 1) requestAnimationFrame(step);
  };
  if (els.length) step(performance.now());
}
const n0 = v => `<span data-n="${Math.round(v)}">${big(v)}</span>`;

function bilan(date) {
  const recs = recordsOf(date), slides = recs.filter(r => r.prev).slice(0, 6), last = alike(date).pop(), vol = volume(date), diff = last ? Math.round(vol - volume(last)) : 0, st = streak();
  const recordSlide = r => `<div class="slide rec" style="--day:${muscleColor(muscleOf(r.id))}"><div class="rays"></div>
      <p class="kick">${date === today() ? 'Nouveau record' : 'Record battu'}</p><div class="hero-pic">${xpic(r.id, true)}</div>
      <h2>${esc(db.exos[r.id].name)}</h2><p class="was">Avant ${show(r.id, r.prev)}</p><p class="fig score">${figure(r.id, r.now)}</p>
      <p class="stamp">${gainText(r)}</p>${NEXT}</div>`;
  const end = () => `<div class="slide end" style="--day:${DAYS[dayFor(date)].c}"><div class="endscroll">
      <svg class="logo big" viewBox="10 22 80 56" aria-hidden="true">${LOGO}</svg><h2>${date === today() ? 'Séance terminée' : 'Bilan de la séance'}</h2>
      <p class="muted cap1">${esc(toDate(date).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long' }))}, ${DAYS[dayFor(date)].t.toLowerCase()}</p>
      <dl class="tiles"><div><dd>${loggedIds(date).length}</dd><dt>exercices</dt></div><div><dd>${seriesOf(date)}</dd><dt>séries</dt></div><div><dd>${recs.length}</dd><dt>${recs.length > 1 ? 'records' : 'record'}</dt></div>
        <div class="wide2"><dd>${big(vol)}<small> kg</small></dd><dt>soulevés${last && diff ? `, <b>${diff > 0 ? '+' : '−'}${big(Math.abs(diff))} kg</b> par rapport au ${esc(nice(last))}` : ''}</dt></div></dl>
      ${recs.length ? `<ul class="wins">${recs.map((r, i) => `<li style="--day:${muscleColor(muscleOf(r.id))};--i:${i}"><span class="tile">${xpic(r.id)}</span><span class="grow"><b>${esc(db.exos[r.id].name)}</b><small>${show(r.id, r.now)}</small></span><em>${r.prev ? gainText(r) : 'Première fois'}</em></li>`).join('')}</ul>` : '<p class="lead">Pas de record cette fois. Une séance de plus au compteur, c\'est ça qui compte.</p>'}
      ${date === today() && st.n ? `<p class="flameline">${flame(st.lit, levelOf(st.n))}${st.n} ${weeksText(st.n)}</p>` : ''}</div>
      ${CLOSE}</div>`;
  story('Bilan de la séance', [...slides.map(r => ({ html: recordSlide(r), party: 30, wait: 950, enter: here => countUp(here.querySelector('.score'), r) })), { html: end(), party: recs.length ? 60 : 0 }]);
}

/* ---------- Résumé de la semaine ---------- */
const shortDay = d => toDate(d).toLocaleDateString('fr-FR', { day: 'numeric', month: 'long' });
// Résumé à proposer : la semaine qui se termine dès le dimanche, sinon la précédente. Rien si déjà vu ou sans séance.
function weekDue() {
  const now = mondayOf(today()), m = toDate(today()).getDay() === 0 ? now : shift(now, -7);
  return db.seen !== m && sessionsIn(m) ? m : null;
}
function weekStory(m) {
  const days = WEEK.map((_, i) => shift(m, i)).filter(worked), sum = f => days.reduce((t, d) => t + f(d), 0), vol = sum(volume), sets = sum(seriesOf), n = days.length;
  const prev = WEEK.map((_, i) => shift(m, i - 7)).filter(worked), diff = prev.length ? Math.round(vol - prev.reduce((t, d) => t + volume(d), 0)) : 0;
  const now = m === mondayOf(today()), open = now && toDate(today()).getDay() !== 0;
  // Un record par exercice : de la marque d'avant la semaine à la meilleure de la semaine
  const wins = {};
  days.forEach(d => recordsOf(d).forEach(r => { if (wins[r.id]) wins[r.id].now = r.now; else if (r.prev) wins[r.id] = r; }));
  const recs = Object.values(wins), mus = {}, room = innerHeight < 720 ? 4 : 6;
  days.forEach(d => loggedIds(d).forEach(id => { const k = muscleOf(id); mus[k] = (mus[k] || 0) + setsOf(id, d).length; }));
  const rank = Object.entries(mus).sort((a, b) => b[1] - a[1]), slides = [];
  const head = (kick, title) => `<p class="kick">${kick}</p><h2>${title}</h2>`;

  const plates = days.map((d, i) => { const h = 74 - i * 9, x = 118 - i * 17, c = DAYS[dayFor(d)].c; return [x, 340 - x - 14].map((px, r) => `<rect class="wp" style="--i:${i};--from:${r ? 220 : -220}px" x="${px}" y="${42 - h / 2}" width="14" height="${h}" rx="4" fill="${c}"/>`).join(''); }).join('');
  slides.push({ html: `<div class="slide night">${head(open ? 'Ta semaine, pour l\'instant' : 'Ta semaine', `${shortDay(m)} au ${shortDay(shift(m, 6))}`)}
    <svg class="weekbar" viewBox="0 0 340 84" aria-hidden="true"><path d="M0 42h340M136 30v24M204 30v24"/>${plates}</svg>
    <p class="fig score">${n0(n)}</p><p class="under">${n > 1 ? 'séances' : 'séance'} ${n >= db.goal ? `, objectif de ${db.goal} atteint` : `sur un objectif de ${db.goal}`}</p>${NEXT}</div>`.replace(/ ,/g, ',') });

  days.forEach((d, i) => {
    const ids = loggedIds(d), rec = recordsOf(d).filter(r => r.prev).length, k = dayFor(d), mood = db.mood[d];
    slides.push({ party: rec ? 24 : 0, wait: 900, html: `<div class="slide rec day" style="--day:${DAYS[k].c}"><div class="rays"></div><p class="kick">Séance ${i + 1} sur ${n}</p>
      <div><p class="dayname">${esc(toDate(d).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric' }))}</p><h2>${isRest(k) ? 'Séance libre' : DAYS[k].t}</h2></div>
      <div class="icons">${ids.slice(0, 8).map((id, j) => `<span class="tile" style="--i:${j}">${xpic(id)}</span>`).join('')}${ids.length > 8 ? `<span class="tile" style="--i:8">+${ids.length - 8}</span>` : ''}</div>
      <p class="fig score">${n0(volume(d))}<small> kg</small></p>
      <p class="under">${plural(ids.length, 'exercice')}, ${plural(seriesOf(d), 'série')}${mood ? `<br>${esc(MOODS[mood.f][0])}` : ''}</p>${rec ? `<p class="stamp">${plural(rec, 'record')}</p>` : ''}${NEXT}</div>` });
  });

  const big5 = vol >= 10000, eq = Math.round(vol / (big5 ? 5000 : 1000));
  slides.push({ html: `<div class="slide night">${head('Tout ce que tu as soulevé', `${plural(sets, 'série')} en ${plural(n, 'séance')}`)}
    <p class="fig score">${n0(vol)}<small> kg</small></p>${eq > 1 ? `<p class="under">C'est à peu près le poids de <b>${eq} ${big5 ? 'éléphants' : 'petites voitures'}</b>.</p>` : ''}
    <div class="load" aria-hidden="true">${Array.from({ length: Math.min(12, Math.max(1, eq)) }, (_, i) => `<i style="--i:${i}">${big5 ? ELEPHANT : CAR}</i>`).join('')}</div>
    ${prev.length && diff ? `<p class="stamp flat">${diff > 0 ? '+' : '−'}${big(Math.abs(diff))} kg<small> que la semaine d'avant</small></p>` : ''}${NEXT}</div>`.replace('que la semaine', 'par rapport à la semaine') });

  slides.push({ html: `<div class="slide night">${head('Tes muscles', `${MUSCLES[rank[0][0]][0]} en tête`)}
    <ol class="bars2">${rank.map(([k, v], i) => `<li style="--i:${i};--day:${muscleColor(k)}"><span>${MUSCLES[k][0]}</span><i style="width:${(v / rank[0][1] * 100).toFixed(1)}%"></i><b>${v}</b></li>`).join('')}</ol><p class="under">Nombre de séries par muscle</p>${NEXT}</div>` });

  if (recs.length) slides.push({ party: 45, wait: 500, html: `<div class="slide night">${head('Records', recs.length > 1 ? `${recs.length} records battus` : 'Un record battu')}
    <ul class="wins">${recs.slice(0, room).map((r, i) => `<li style="--day:${muscleColor(muscleOf(r.id))};--i:${i}"><span class="tile">${xpic(r.id)}</span><span class="grow"><b>${esc(db.exos[r.id].name)}</b><small>${show(r.id, r.now)}</small></span><em>${gainText(r)}</em></li>`).join('')}</ul>${recs.length > room ? `<p class="under">et ${recs.length - room} de plus</p>` : ''}${NEXT}</div>` });

  const ok = n >= db.goal, st = streak(), recent = now || m === shift(mondayOf(today()), -7);
  const verdict = open ? 'La suite t\'attend' : ok && recs.length ? 'Grosse semaine' : ok ? 'Semaine validée' : 'Semaine plus calme';
  slides.push({ party: ok ? 60 : 0, html: `<div class="slide end" style="--day:${DAYS[1].c}"><div class="endscroll"><div class="verdict">${recent && st.n ? flame(true, levelOf(st.n)) : `<svg class="logo big" viewBox="10 22 80 56" aria-hidden="true">${LOGO}</svg>`}</div>
      <h2>${verdict}</h2><p class="muted">${recent && st.n ? `${st.n} ${weeksText(st.n)}, niveau ${LEVELS[levelOf(st.n)][1]}` : `Du ${shortDay(m)} au ${shortDay(shift(m, 6))}`}</p>
      <dl class="tiles two"><div><dd>${n0(n)}</dd><dt>${n > 1 ? 'séances' : 'séance'}</dt></div><div><dd>${n0(sets)}</dd><dt>séries</dt></div><div><dd>${fr(Math.round(vol / 100) / 10)}<small> t</small></dd><dt>soulevées</dt></div><div><dd>${n0(recs.length)}</dd><dt>${recs.length > 1 ? 'records battus' : 'record battu'}</dt></div></dl>
      <p class="lead">${open ? 'Reviens dimanche pour le résumé complet.' : ok ? 'Repose-toi bien, et remets ça.' : 'Une semaine ne fait pas tout. On repart de plus belle.'}</p></div>${CLOSE}</div>` });
  if (!open) { db.seen = !db.seen || m > db.seen ? m : db.seen; save(); }
  story('Résumé de la semaine', slides);
}
const CAR = '<svg viewBox="0 0 40 24"><path d="M3 17v-5l5-1 5-7h13l6 7 5 2v4z"/><circle cx="11" cy="18" r="4"/><circle cx="30" cy="18" r="4"/></svg>';
const ELEPHANT = '<svg viewBox="0 0 40 24"><path d="M4 22V11c0-5 4-8 10-8h9c2-2 9-2 11 2 2 3 1 7 1 11 0 2 3 2 3 0h1.500c0 5-7 5-7 0v-3h-3v9h-5v-6H14v6H9v-7l-2-1v8z"/></svg>';

// Le chiffre grimpe de l'ancien record au nouveau
function countUp(node, r) {
  const k = num(r.now[0]) > num(r.prev[0]) ? 0 : 1, a = num(r.prev[k]), b = num(r.now[k]);
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const start = performance.now() + 450, whole = Number.isInteger(a) && Number.isInteger(b);
  const step = t => {
    if (!node.isConnected) return;
    const p = Math.min(1, Math.max(0, (t - start) / 500)), v = p === 1 ? b : a + (b - a) * p * p, s = [...r.now];
    s[k] = fr(whole ? Math.round(v) : Math.round(v * 10) / 10); if (p === 1) s[k] = r.now[k];
    node.innerHTML = figure(r.id, s);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function closeBilan() { $('#bilan').remove(); for (const x of ['#app', '#tabs']) $(x).inert = false; keepStrip(render); }

/* ---------- Sauvegarde ---------- */
async function exportData() {
  const file = new File([JSON.stringify(db)], `carnet-muscu-${today()}.json`, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; }
    catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
}
function check(d) {
  const obj = x => x && typeof x === 'object' && !Array.isArray(x);
  const day = k => Number.isInteger(k) && k >= 0 && k <= 6;
  const text = x => x === undefined || typeof x === 'string';
  return obj(d) && obj(d.exos) && obj(d.plan) && obj(d.logs) && obj(d.swap) && num(d.rest)
    && Object.values(d.exos).every(e => obj(e) && typeof e.name === 'string' && ['muscu', 'cardio'].includes(e.type))
    && WEEK.every(k => Array.isArray(d.plan[k])) && Object.values(d.swap).every(day)
    && Object.values(d.day || {}).every(l => Array.isArray(l) && l.every(id => typeof id === 'string'))
    && (d.notif === undefined || (obj(d.notif) && ['time', 'creatineTime'].every(k => /^\d\d:\d\d$/.test(d.notif[k] ?? '17:00')) && ['seance', 'streak', 'resume', 'creatine'].every(k => [undefined, true, false].includes(d.notif[k]))))
    && text(d.seen) && (d.goal === undefined || (Number.isInteger(d.goal) && d.goal >= 1 && d.goal <= 7))
    && Object.values(d.exos).every(e => text(e.memo) && (e.m === undefined || Object.hasOwn(MUSCLES, e.m)))
    && Object.values(d.mood || {}).every(m => obj(m) && Object.hasOwn(MOODS, m.f) && text(m.t) && (m.z === undefined || (Array.isArray(m.z) && m.z.every(z => typeof z === 'string'))))
    && Object.values(d.notes || {}).every(n => obj(n) && Object.values(n).every(text))
    && Object.entries(d.logs).every(([date, l]) => /^\d{4}-\d\d-\d\d$/.test(date) && obj(l)
      && Object.entries(l).every(([id, sets]) => d.exos[id] && Array.isArray(sets) && sets.every(s => Array.isArray(s) && s.length === 2)));
}
async function restore(input) {
  const file = input.files[0];
  if (!file) return;
  let d = null;
  try { d = JSON.parse(await file.text()); } catch { /* message ci-dessous */ }
  input.value = '';
  if (!check(d)) return toast("Ce fichier n'est pas une sauvegarde valide");
  if (!confirm("Mettre cette sauvegarde dans Carnet Muscu ? Elle remplace les séances déjà notées dans l'appli. Le reste du téléphone n'est pas touché.")) return;
  db = upgrade(d); ui = { tab: ui.tab, date: today() }; save(); render(); toast('Sauvegarde restaurée');
}

/* ---------- Notifications ---------- */
// L'abonnement et sa clé restent dans ce téléphone, à part des séances : ils ne sont pas dans l'export.
const PUSH = KEY + '-push';
let push = null;
try { push = JSON.parse(localStorage.getItem(PUSH)); } catch { /* illisible : à réactiver */ }
const installed = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const canPush = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
function notifInfos() {
  const now = mondayOf(today()), s = streak();
  return { goal: db.goal, run: s.n - (s.lit ? 1 : 0), monday: now, dates: Object.keys(db.logs).filter(d => d >= shift(now, -7) && worked(d)), themes: DAYS.map(d => d.t), swap: Object.fromEntries(Object.entries(db.swap).filter(([d]) => d >= shift(now, -7))), prefs: db.notif };
}
// Laisse à sw.js de quoi écrire le message quand l'appli est fermée
async function shareInfos() {
  try { await (await caches.open('carnet-infos')).put('infos', new Response(JSON.stringify(notifInfos()))); } catch { /* pas de cache : message simple */ }
}
const b64u = x => btoa(typeof x === 'string' ? x : String.fromCharCode(...new Uint8Array(x))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const notifCode = () => b64u(JSON.stringify({ v: 1, endpoint: push.endpoint, pub: push.pub, key: push.key, slots: notifSlots(db.notif), tz: Intl.DateTimeFormat().resolvedOptions().timeZone }));
async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') return toast('Notifications refusées. Autorise-les dans les réglages du téléphone.');
  try {
    let key = push && push.key, pub = push && push.pub;
    if (!key) {
      const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      const { kty, crv, x, y, d } = await crypto.subtle.exportKey('jwk', pair.privateKey);
      key = { kty, crv, x, y, d }; pub = b64u(await crypto.subtle.exportKey('raw', pair.publicKey));
    }
    const reg = await navigator.serviceWorker.ready, old = await reg.pushManager.getSubscription();
    if (old) await old.unsubscribe();
    const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: pub });
    push = { key, pub, endpoint: sub.endpoint };
    localStorage.setItem(PUSH, JSON.stringify(push));
    await shareInfos(); render(); toast('Notifications activées sur ce téléphone');
  } catch (e) { toast('Activation impossible ici. Réessaie depuis l\'appli installée.'); console.warn(e); }
}
async function disablePush() {
  try { const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch { /* déjà coupé */ }
  localStorage.removeItem(PUSH); push = null; render(); toast('Notifications coupées');
}
function notifPanel() {
  const p = db.notif, on = push && canPush() && Notification.permission === 'granted', stale = on && push.copied && push.copied !== notifCode();
  const row = (k, t, sub) => `<button class="switch" role="switch" data-act="notif" data-k="${k}" aria-checked="${p[k]}"><span class="grow"><b>${t}</b><small>${sub}</small></span><i></i></button>`;
  const n = notifText(notifInfos()), time = (k, t) => `<label class="row between">${t}<input data-time="${k}" type="time" value="${esc(p[k])}" required></label>`;
  const sample = (x, t) => `<div class="notif" aria-label="Exemple de notification"><img src="icon-192.png" alt=""><span class="grow"><small>${t}</small><b>${esc(x.title)}</b><span>${esc(x.body)}</span></span></div>`;
  return `<section class="panel stack"><h2>Notifications</h2>
      ${row('seance', 'Jour de séance', 'Le programme du jour')}${row('streak', 'Streak en danger', 'Quand il reste peu de jours')}${row('resume', 'Résumé du dimanche', 'Ta semaine en story')}
      ${p.seance || p.streak || p.resume ? time('time', 'Heure') + sample(n, 'Exemple, si elle arrivait maintenant') : ''}
      <hr>${row('creatine', 'Créatine', 'Tous les jours, même au repos')}${p.creatine ? time('creatineTime', 'Heure') + sample(creatineText(), 'Exemple') : ''}
      ${on ? `<p class="${stale || !push.copied ? '' : 'muted'}">${stale ? '<b>Tu as changé un réglage : recopie le code</b> dans GitHub.' : push.copied ? 'Activées sur ce téléphone.' : '<b>Dernière étape :</b> copie ton code et colle-le dans le secret NOTIFS sur GitHub.'}</p>
        <button class="primary wide" data-act="notif-code">Copier mon code</button><p class="muted">Ce code permet de t'envoyer des notifications : ne le mets que dans le secret GitHub.</p>
        <div class="row"><button class="grow" data-act="notif-test">Essayer</button><button class="grow" data-act="notif-off">Couper</button></div>`
      : installed() && canPush() ? '<button class="primary wide" data-act="notif-on">Activer sur ce téléphone</button>'
      : `<p class="muted">${installed() ? 'Ce téléphone ne permet pas les notifications. Sur iPhone, il faut iOS 16.4 ou plus récent.' : 'Tu pourras les activer ici depuis l\'appli installée sur ton téléphone. Tes choix sont déjà gardés.'}</p>`}</section>`;
}

/* ---------- Démarrage ---------- */
// Nouvelle version : on recharge tout de suite, sauf en pleine saisie ou pendant le repos (alors au prochain retour dans l'appli).
let updateReady = false;
function applyUpdate() {
  updateReady = true;
  if (document.activeElement.matches('input, select') || $('#dlg').open || ui.focus || ui.pick || $('#splash') || $('#bilan') || !$('#timer').hidden) return;
  sessionStorage.setItem('maj', '1');
  location.reload();
}
// Lancement. Les 5 disques de la semaine claquent sur la barre, tout se compresse en logo, le logo s'envole
// jusqu'à sa place dans l'en-tête. En entier à la première ouverture du jour, sinon juste la fin. Un appui la passe.
function splash(again) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches || (!again && sessionStorage.getItem('lance'))) return;
  const full = again || localStorage.getItem(KEY + '-lance') !== today();
  sessionStorage.setItem('lance', '1');
  try { localStorage.setItem(KEY + '-lance', today()); } catch { /* mémoire pleine : sans importance */ }
  const el = document.createElement('div'), k = dayFor(today()), s = streak(), home = $('.brand .logo');
  const plates = [1, 2, 3, 5, 6].map((d, i) => {
    const h = 54 - i * 6.5, x = 31 - i * 7.6, r = side => `<rect class="p${i} ${side ? 'r' : 'l'}" x="${side ? 100 - x - 6.6 : x}" y="${50 - h / 2}" width="6.6" height="${h}" rx="2.2" fill="${DAYS[d].c}"/>`;
    return r(0) + r(1);
  }).join('');
  el.id = 'splash';
  el.setAttribute('aria-hidden', 'true');
  el.style.setProperty('--day', DAYS[isRest(k) ? 1 : k].c);
  el.innerHTML = `<div class="s-bg"></div><div class="s-disc"></div><div class="s-fly"><div class="s-shake"><svg viewBox="0 0 100 100">
      ${full ? `<g class="s-load"><path class="s-bar" d="M-70 50h240"/>${plates}</g>` : ''}<g class="s-mark">${LOGO}</g></svg></div></div><div class="s-sparks"></div>
    <div class="s-text"><b>${[...'Carnet Muscu'].map(c => `<span><i>${c === ' ' ? '&nbsp;' : c}</i></span>`).join('')}</b>${s.n > 1 ? `<p>${flame(true, levelOf(s.n))}${s.n} ${weeksText(s.n)}</p>` : ''}</div>`;
  document.body.append(el);

  const $$ = q => el.querySelectorAll(q), run = [];
  const go = (nodes, frames, delay, duration, easing = 'linear', fill = 'both', step = 0) =>
    [...(nodes.length === undefined ? [nodes] : nodes)].forEach((n, i) => run.push(n.animate(frames, { delay: delay + i * step, duration, easing, fill })));
  const box = $$('svg')[0].getBoundingClientRect(), u = box.width / 100, cx = box.left + box.width / 2, cy = box.top + box.height / 2;
  const R = Math.hypot(Math.max(cx, innerWidth - cx), Math.max(cy, innerHeight - cy)) + 20;
  const sparks = (x, n, delay, colors, power, dir) => {
    for (let i = 0; i < n; i++) {
      const p = document.createElement('i'), ang = dir ? (Math.random() - .5) * 2.4 : i / n * Math.PI * 2, d = power * (.45 + Math.random() * .55), len = 6 + Math.random() * 12;
      const dx = Math.cos(ang) * d * (dir || 1), dy = Math.sin(ang) * d;
      p.style.cssText = `left:${x}px;top:${cy}px;width:${len}px;background:${colors[i % colors.length]}`;
      $$('.s-sparks')[0].append(p);
      const turn = `rotate(${Math.atan2(dy, dx)}rad)`;
      go(p, [{ transform: `${turn} scaleX(1)`, opacity: 0 }, { opacity: 1, offset: .01 }, { transform: `translate(${dx}px,${dy}px) ${turn} scaleX(.1)`, opacity: 0 }], delay, 380 + Math.random() * 220, 'cubic-bezier(.1,.7,.3,1)');
    }
  };

  const BOOM = full ? 1180 : 0;
  if (full) {
    go($$('.s-bar'), [{ transform: 'scaleX(0)' }, { transform: 'scaleX(1)' }], 60, 300, 'cubic-bezier(.2,.8,.2,1)');
    [430, 565, 685, 790, 880].forEach((hit, i) => { // de plus en plus vite, de plus en plus fort
      for (const [side, dir] of [['l', -1], ['r', 1]]) {
        go($$(`.p${i}.${side}`), [{ transform: `translateX(${dir * 110}px)`, easing: 'cubic-bezier(.5,0,1,.7)' }, { transform: 'translateX(0)', offset: .55 },
          { transform: `translateX(${dir * 2.4}px)`, offset: .72 }, { transform: 'translateX(0)' }], hit - 165, 300);
        sparks(cx + dir * (19 + i * 7.6) * u, 5, hit, [DAYS[[1, 2, 3, 5, 6][i]].c, '#fff'], 60 + i * 14, dir);
      }
      const a = 2 + i * 1.3;
      go($$('.s-shake'), [{ transform: 'none' }, { transform: `translateY(${a}px) rotate(${i % 2 ? .5 : -.5}deg) scale(${1 + a / 300})`, offset: .25 }, { transform: `translateY(${-a / 2}px)`, offset: .6 }, { transform: 'none' }], hit, 110, 'linear', 'none');
    });
    // Élan, puis tout se compresse
    go($$('.s-load'), [{ transform: 'scale(1)', opacity: 1 }, { transform: 'scale(1.07,.97)', opacity: 1, offset: .62, easing: 'cubic-bezier(.7,0,1,.6)' }, { transform: 'scale(.25,.9)', opacity: 1, offset: .99 }, { transform: 'scale(.25,.9)', opacity: 0 }], 950, BOOM - 950 + 20);
    go($$('.s-disc'), [{ clipPath: `circle(0px at ${cx}px ${cy}px)` }, { clipPath: `circle(${R}px at ${cx}px ${cy}px)` }], BOOM, 420, 'cubic-bezier(.2,.7,.2,1)');
    sparks(cx, 26, BOOM, ['#111214', '#fff', DAYS[3].c], Math.min(innerWidth * .6, 340));
    go($$('.s-shake'), [{ transform: 'none' }, { transform: 'translate(-7px,5px)' }, { transform: 'translate(6px,-5px)' }, { transform: 'translate(-3px,2px)' }, { transform: 'none' }], BOOM, 260, 'linear', 'none');
  }
  // Le logo se déplie, la tige plie sous la charge et rebondit
  go($$('.s-mark'), [{ transform: full ? 'scale(.25,.9)' : 'scale(.8)', opacity: 0 }, { transform: 'scale(1.16,.94)', opacity: 1, offset: .4 }, { transform: 'scale(.97,1.02)', offset: .7 }, { transform: 'none', opacity: 1 }], BOOM, 440, 'ease-out');
  go($$('.s-mark .l-v'), [{ transform: 'translateY(16px) scaleY(.1)' }, { transform: 'scaleY(1.28)', offset: .38 }, { transform: 'scaleY(.88)', offset: .6 }, { transform: 'scaleY(1.05)', offset: .8 }, { transform: 'none' }], BOOM + 60, 620, 'ease-out');
  go($$('.s-text i'), [{ transform: 'translateY(110%) rotate(8deg)' }, { transform: 'none' }], BOOM + (full ? 220 : 60), 420, 'cubic-bezier(.2,1.2,.3,1)', 'both', full ? 26 : 10);
  go($$('.s-text p'), [{ transform: 'translateY(14px)', opacity: 0 }, { transform: 'none', opacity: 1 }], BOOM + (full ? 620 : 160), 320, 'ease-out');

  // Envol : le disque de couleur se referme sur le logo pendant qu'il rejoint l'en-tête
  const OUT = BOOM + (full ? 1450 : 620), FLY = 560, curve = 'cubic-bezier(.65,0,.2,1)';
  const to = home.getBoundingClientRect(), hx = to.left + to.width / 2, hy = to.top + to.height / 2;
  $$('.s-fly')[0].style.transformOrigin = `${cx}px ${cy}px`;
  go($$('.s-text'), [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(24px)' }], OUT - 60, 180, 'ease-in');
  go($$('.s-bg'), [{ opacity: 1 }, { opacity: 0 }], OUT, 1);
  go($$('.s-disc'), [{ clipPath: `circle(${R}px at ${cx}px ${cy}px)` }, { clipPath: `circle(0px at ${hx}px ${hy}px)` }], OUT, FLY, curve, 'forwards');
  go($$('.s-fly'), [{ transform: 'none' }, { transform: `translate(${hx - cx}px,${hy - cy}px) scale(${to.width / 80 / u})` }], OUT, FLY, curve);
  go($$('svg')[0], [{ opacity: 1 }, { opacity: 0 }], OUT + FLY - 90, 60, 'linear', 'forwards');
  go(home, [{ transform: 'scale(0)' }, { transform: 'scale(1.35)', offset: .45 }, { transform: 'none' }], OUT + FLY - 60, 380, 'ease-out', 'backwards');
  const parts = [...document.querySelectorAll('#app > header, #app > .week, #app > .hero, #app > .pad > *')].slice(0, 9);
  go(parts, [{ transform: 'translateY(44px)', opacity: 0 }, { transform: 'none', opacity: 1 }], OUT + 160, 520, 'cubic-bezier(.2,.9,.25,1)', 'backwards', 45);
  go($('#tabs'), [{ transform: 'translateY(160%)' }, { transform: 'none' }], OUT + 260, 420, 'cubic-bezier(.2,.9,.25,1)', 'backwards');

  const end = () => { if (!el.isConnected) return; run.forEach(x => x.cancel()); el.remove(); if (updateReady) applyUpdate(); };
  el.addEventListener('pointerdown', end);
  Promise.all(run.map(x => x.finished)).then(end, () => { });
  setTimeout(end, OUT + 2500); // filet de sécurité
}
if (sessionStorage.getItem('maj')) { sessionStorage.removeItem('maj'); toast('Appli mise à jour'); }
document.addEventListener('visibilitychange', () => {
  if (document.hidden || !navigator.serviceWorker) return;
  if (updateReady) applyUpdate();
  else if (navigator.serviceWorker.controller) navigator.serviceWorker.controller.postMessage('verifier');
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden || today() === lastToday) return;
  lastToday = today(); ui = { tab: 'seance', date: lastToday }; render();
});
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
document.querySelectorAll('#tabs button').forEach(b => b.insertAdjacentHTML('afterbegin', `<span class="spot"><svg viewBox="0 0 24 24" aria-hidden="true">${TABICON[b.dataset.tab]}</svg></span>`));
$('#dlg').addEventListener('click', e => { if (e.target === e.currentTarget) e.currentTarget.close(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', e => { if (e.data === 'maj') applyUpdate(); if (e.data === 'resume') openSummary(); });
// Ouverture depuis la notification du dimanche : on va droit au résumé
function openSummary() {
  const m = weekDue();
  if (m && !ui.focus && !ui.pick && !$('#bilan')) { if ($('#dlg').open) $('#dlg').close(); actions.semaine({ m }); }
}
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => { });
render();
shareInfos();
if (location.hash === '#resume') { history.replaceState(null, '', './'); openSummary(); } else splash();
