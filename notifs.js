'use strict';
/* Texte des notifications. Utilisé par l'appli (exemples) et par sw.js (vraies notifications).
   Le signal reçu est vide : le message est écrit ici, sur le téléphone, avec tes données. Rien n'est envoyé en ligne.
   infos : { goal, run, monday, dates, themes, rest, swap, prefs }
     run    : semaines d'affilée validées avant la semaine `monday`
     dates  : jours où tu t'es entraîné récemment
     themes : nom des séances, de dimanche (0) à samedi (6) */
const NOTIF_PREFS = { time: '17:00', seance: true, streak: true, resume: true, creatine: true, creatineTime: '12:00' };
// Jours où le signal doit partir. Chaque signal affiche forcément une notification, donc on n'en demande pas pour rien.
const notifSlots = p => ({
  jour: { time: p.time, days: [...(p.seance ? [1, 2, 3, 5, 6] : p.streak ? [6] : []), ...(p.resume ? [0] : [])] },
  creatine: { time: p.creatineTime, days: p.creatine ? [0, 1, 2, 3, 4, 5, 6] : [] },
});
// Une phrase différente chaque jour, dans l'ordre ; on repart du début après la dernière.
const PHRASES = {
  seance: [
    'La barre t\'attend, et elle ne va pas se soulever toute seule.',
    'Ton toi de demain te dit déjà merci.',
    'Commence par une série. Le reste suivra.',
    'Pas besoin d\'être motivé, il suffit d\'y aller.',
    'Un record se cache peut-être dans cette séance.',
    'Mets ta musique, on y va.',
    'Une heure pour toi, sans excuse.',
    'Fais-le propre, fais-le lourd, dans cet ordre.',
    'La seule séance ratée, c\'est celle qu\'on ne fait pas.',
    'Viens battre celui que tu étais la semaine dernière.',
    'Prépare ton sac, le plus dur sera fait.',
    'Chaque série compte, même les moches.',
  ],
  creatine: [
    'C\'est l\'heure, avec un grand verre d\'eau.',
    'Un petit verre, et c\'est réglé pour aujourd\'hui.',
    'Jour de repos ou pas, elle ne prend pas de vacances.',
    'Dix secondes, et tu n\'y penses plus.',
    'Ta dose du jour t\'attend dans la cuisine.',
    'La régularité, ça se joue aussi dans le verre.',
    'Le shaker ne va pas se secouer tout seul.',
    'Tu l\'as prise ? Si tu hésites, c\'est le moment de vérifier.',
    'Pas de goût, pas d\'excuse.',
    'Petit geste, tous les jours. C\'est tout le secret.',
    'Bois un coup, tes muscles aussi ont soif.',
  ],
  faite: [
    'Maintenant, mange et dors.',
    'Le canapé est mérité.',
    'Une de plus au compteur.',
    'Personne ne pourra te l\'enlever.',
    'Le plus dur est derrière toi.',
  ],
  danger: [
    'Ne lâche pas maintenant.',
    'Tu n\'as pas fait tout ça pour rien.',
    'Même une petite séance suffit.',
    'La flamme vacille, viens la rallumer.',
    'Ça se joue maintenant.',
  ],
  resume: [
    'Viens voir ce que tu as soulevé.',
    'Tes éléphants t\'attendent.',
    'Installe-toi, ça défile tout seul.',
    'Regarde le chemin parcouru.',
    'Tes muscles ont travaillé, voilà les chiffres.',
  ],
};
const dayNumber = d => Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
const phrase = (kind, n) => PHRASES[kind][n % PHRASES[kind].length];
const creatineText = (n = dayNumber(new Date())) => ({ title: 'Ta créatine 🥤', body: phrase('creatine', n), url: './' });
// Les signaux sont vides et tous pareils : on affiche le plus ancien rappel dont l'heure est passée et qui n'a pas encore été montré aujourd'hui.
// sent : { jour: 'AAAA-MM-JJ', creatine: 'AAAA-MM-JJ' }
function nextNotif(infos, sent, now = new Date()) {
  const pad = n => String(n).padStart(2, '0'), today = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`, hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
  const all = Object.entries(notifSlots(infos.prefs)).filter(([, s]) => s.days.length).sort((a, b) => a[1].time.localeCompare(b[1].time));
  const due = all.filter(([, s]) => s.days.includes(now.getDay()) && s.time <= hm);
  const [id] = due.find(([k]) => sent[k] !== today) || due[due.length - 1] || all[all.length - 1] || ['jour'];
  return { id, today, ...(id === 'creatine' ? creatineText(dayNumber(now)) : notifText(infos, now)) };
}

function notifText(infos, now = new Date(), n = dayNumber(now)) {
  const pad = n => String(n).padStart(2, '0'), iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const shift = (s, n) => { const d = new Date(s + 'T12:00'); d.setDate(d.getDate() + n); return iso(d); };
  const today = iso(now), wd = now.getDay(), monday = shift(today, -((wd + 6) % 7));
  const count = m => infos.dates.filter(d => d >= m && d <= shift(m, 6)).length;
  // L'appli n'a peut-être pas été ouverte depuis la semaine dernière : on remet le streak à jour
  let run = infos.run;
  if (monday !== infos.monday) run = shift(infos.monday, 7) === monday && count(infos.monday) >= infos.goal ? run + 1 : 0;
  const done = count(monday), left = Math.max(0, infos.goal - done), p = infos.prefs;
  // Séances encore possibles d'ici dimanche, sans compter tes jours de repos
  const slots = Math.max(1, (wd ? [1, 2, 3, 4, 5, 6].filter(d => d >= wd && infos.themes[d] !== 'Repos').length : 1) - (infos.dates.includes(today) ? 1 : 0));
  const s = (n, w) => `${n} ${w}${n > 1 ? 's' : ''}`;
  const next = run ? `pour passer à ${run + 1} semaines` : 'pour lancer ton streak', say = kind => phrase(kind, n);
  const trained = infos.dates.includes(today);

  if (p.streak && run && left && left >= slots && !(trained && !wd))
    return { title: 'Ton streak est en jeu 🔥', body: `Encore ${s(left, 'séance')} ${wd ? 'avant dimanche soir' : 'ce soir'} ${next}. ${say('danger')}`, url: './' };
  if (wd === 0) return done
    ? { title: 'Ton résumé de la semaine est prêt', body: `${s(done, 'séance')} cette semaine${left ? '' : `, ${s(run + 1, 'semaine')} d'affilée 🔥`}. ${say('resume')}`, url: './#resume' }
    : { title: 'Une nouvelle semaine arrive', body: 'Pas de séance cette semaine. On repart demain ?', url: './' };
  const theme = infos.themes[infos.swap[today] ?? wd];
  if (trained) return { title: 'Séance faite, bien joué 💪', body: `${say('faite')} ${left ? `Encore ${s(left, 'séance')} cette semaine ${next}.` : 'Ta semaine est validée.'}`, url: './' };
  return {
    title: p.seance ? `Aujourd'hui : ${theme}` : left ? 'Ta semaine en cours' : 'Semaine validée 🔥',
    body: say('seance') + (!p.streak ? '' : left ? ` Encore ${s(left, 'séance')} ${next}.` : ' Ta semaine est déjà validée, c\'est du bonus.'),
    url: './',
  };
}
