// Envoie un signal vide au téléphone à l'heure choisie. Aucun texte ni donnée ne passe ici : l'appli écrit le message elle-même.
//   node envoi-notifs.mjs quand jour|creatine  -> dit s'il est l'heure de ce rappel (sorties GitHub : due, date)
//   node envoi-notifs.mjs envoyer              -> envoie
// Le code vient du secret NOTIFS, copié depuis Réglages > Notifications.
import { appendFileSync } from 'node:fs';
import { createPrivateKey, sign } from 'node:crypto';

const WINDOW = 4 * 60; // GitHub démarre souvent en retard : on accepte jusqu'à 4 h après l'heure choisie
const output = o => { for (const [k, v] of Object.entries(o)) { console.log(`${k}=${v}`); if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${k}=${v}\n`); } };

const raw = (process.env.NOTIFS || '').trim();
if (!raw) {
  console.log("Pas encore de code dans le secret NOTIFS : rien à envoyer.");
  output({ due: false });
  process.exit(0);
}
let conf;
try { conf = JSON.parse(Buffer.from(raw, 'base64url').toString()); if (conf.v !== 1) throw 0; }
catch { console.error('Le code du secret NOTIFS est incomplet. Recopie-le en entier depuis les réglages de l\'appli.'); process.exit(1); }

if (process.argv[2] === 'quand') {
  const now = new Date(process.env.MAINTENANT || Date.now());
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: conf.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]));
  const date = `${p.year}-${p.month}-${p.day}`, day = new Date(date + 'T12:00Z').getUTCDay();
  const slot = conf.slots[process.argv[3]];
  const [h, m] = slot.time.split(':').map(Number), late = +p.hour * 60 + +p.minute - (h * 60 + m);
  output({ due: slot.days.includes(day) && late >= 0 && late < WINDOW, date });
} else {
  const b64 = x => Buffer.from(typeof x === 'string' ? x : JSON.stringify(x)).toString('base64url');
  const head = `${b64({ typ: 'JWT', alg: 'ES256' })}.${b64({ aud: new URL(conf.endpoint).origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:contact@example.com' })}`;
  const jwt = `${head}.${sign('sha256', Buffer.from(head), { key: createPrivateKey({ key: conf.key, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`;
  const r = await fetch(conf.endpoint, { method: 'POST', headers: { Authorization: `vapid t=${jwt}, k=${conf.pub}`, TTL: String(WINDOW * 60), Urgency: 'normal' } });
  if (r.ok) console.log('Notification envoyée.');
  else {
    console.error(r.status === 404 || r.status === 410
      ? "Le téléphone n'est plus abonné. Dans l'appli : Réglages > Notifications, réactive-les et recopie le nouveau code."
      : `Refusé par le service de notifications (${r.status}) : ${(await r.text()).slice(0, 300)}`);
    process.exit(1);
  }
}
