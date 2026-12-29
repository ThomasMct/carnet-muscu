'use strict';
/* Icônes d'exercices : un bonhomme dessiné en deux positions (départ, arrivée), grille 48 x 48.
   pic(nom, type)        -> icône fixe (position d'arrivée)
   pic(nom, type, true)  -> icône qui fait le mouvement
   Pose : h tête [x, y], t buste, l membres, g charge. s : machine, fixe. */
const PICS = (() => {
  // Charges
  const disc = (x, y, r = 5) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0`;
  const bell = (x, y) => `M${x - 4} ${y - 3}v6M${x + 4} ${y - 3}v6M${x - 4} ${y}h8`;
  const bellV = (x, y) => `M${x - 3} ${y - 4}h6M${x - 3} ${y + 4}h6M${x} ${y - 4}v8`;
  const cable = (x0, y0, end = '') => (x, y) => `M${x0} ${y0}L${x} ${y}${end}`;
  const cables = y0 => (x, y) => `M4 ${y0}L${x} ${y}M44 ${y0}L${48 - x} ${y}`;
  const BAR = 'm-3.500 0h7', ROPE = 'l-2.500 5m2.500-5l2.500 5', RING = 'm0-3v6';
  const both = f => (x, y) => f(x, y) + f(48 - x, y);
  const longBar = (x, y) => `M4 ${y}H44M8 ${y - 5}v10M40 ${y - 5}v10`;

  // De face : bras symétriques, coude [ex, ey] et main [hx, hy] à gauche
  const STAND = 'M22 29L20 43M26 29L28 43', SIT = 'M21 29L16 33V43M27 29L32 33V43';
  const front = (ex, ey, hx, hy, gear, legs = STAND, dy = 0) => ({
    h: [24, 8 + dy], t: `M20 ${17 + dy}H28L26.500 ${27 + dy}H21.500Z`,
    l: `M19 ${17 + dy}L${ex} ${ey}L${hx} ${hy}M29 ${17 + dy}L${48 - ex} ${ey}L${48 - hx} ${hy}${legs}`, g: gear(hx, hy),
  });
  // De profil : hanches, buste, épaule puis bras
  const profile = (h, t, legs, sh) => (ex, ey, hx, hy, gear) => ({ h, t, l: `M${sh[0]} ${sh[1]}L${ex} ${ey}L${hx} ${hy}${legs}`, g: gear(hx, hy) });
  const side = profile([21, 8], 'M20 17V28', 'M20 29V43H23', [21, 18]);
  const seated = profile([18, 10], 'M17 19V30', 'M17 32H28V43H31', [18, 20]);
  const lying = profile([8, 26], 'M15 28H27', 'M28 28L36 31V43H39', [17, 27]);
  const incline = profile([11, 14], 'M16 21L24 30', 'M26 32L35 31L36 43H39', [17, 21]);
  const rowing = profile([14, 11], 'M14 20V31', 'M15 33L26 31L36 36', [15, 21]);
  const BENCH = 'M5 34H31M11 34V43M26 34V43', SEAT = 'M10 37H21M15 37V44M10 18V37', INCL = 'M7 19L21 37H31M21 37V44', RAILS = 'M4 4V44M44 4V44', POST = 'M42 4V44';
  const wrist = (y, gear) => ({ t: '', l: `M5 27H25L36 ${y}`, g: gear(37, y) });
  const legs = (open, pad) => ({ ...front(15, 24, 16, 31, () => `M${open + pad} 30v7M${48 - open - pad} 30v7`, `M21 29L${open} 33L${open} 43M27 29L${48 - open} 33L${48 - open} 43`) });
  const run = (a, b, c, d) => ({ h: [26, 7], t: 'M24 16L22 27', l: `M24 17L${a}M24 17L${b}M22 28L${c}M22 28L${d}`, g: '' });
  const bike = (kx, ky, fx, fy) => ({ h: [25, 8], t: 'M22 16L16 25', l: `M22 17L28 23L33 21M16 27L${kx} ${ky}L${fx} ${fy}`, g: '' });

  const P = {
    couche: [BENCH, lying(21, 31, 18, 22, disc), lying(18, 18, 18, 10, disc)],
    coucheHalt: [BENCH, lying(21, 31, 18, 22, bell), lying(18, 18, 18, 10, bell)],
    supine: [BENCH + 'M42 10V43', lying(21, 31, 18, 22, (x, y) => `M${x - 5} ${y}H${x + 5}L42 15`), lying(18, 18, 18, 9, (x, y) => `M${x - 5} ${y}H${x + 5}L42 15`)],
    inclineSmith: [INCL + 'M25 3V28', incline(19, 28, 25, 20, disc), incline(21, 14, 25, 8, disc)],
    inclineHalt: [INCL, incline(19, 28, 24, 20, bell), incline(21, 14, 24, 8, bell)],
    chest: [SEAT, seated(13, 26, 22, 23, (x, y) => `M${x} ${y - 5}v10M${x} ${y}H45`), seated(26, 22, 34, 22, (x, y) => `M${x} ${y - 5}v10M${x} ${y}H45`)],
    fly: ['M24 2V44', front(9, 19, 7, 10, both((x, y) => `M${x - 2} ${y - 2}v11`), SIT), front(16, 21, 19, 13, both((x, y) => `M${x - 2} ${y - 2}v11`), SIT)],
    reverse: ['M24 2V44', front(14, 21, 20, 20, both((x, y) => `M${x} ${y - 5}v10`), SIT), front(11, 18, 5, 18, both((x, y) => `M${x} ${y - 5}v10`), SIT)],
    pecPoulie: [RAILS, front(12, 17, 8, 20, cables(16)), front(15, 23, 22, 22, cables(16))],
    pecBas: [RAILS, front(12, 17, 8, 14, cables(5)), front(16, 24, 22, 31, cables(5))],
    pecHaut: [RAILS, front(14, 23, 10, 30, cables(43)), front(14, 21, 21, 14, cables(43))],
    militaire: ['', front(12, 23, 13, 15, longBar), front(13, 12, 14, 4, longBar)],
    militaireHalt: ['', front(12, 23, 12, 14, both(bell)), front(13, 12, 16, 5, both(bell))],
    shoulder: [RAILS, front(12, 23, 13, 15, (x, y) => `M4 ${y}H18M30 ${y}H44`, SIT), front(13, 12, 14, 4, (x, y) => `M4 ${y}H18M30 ${y}H44`, SIT)],
    lateral: ['', front(15, 24, 13, 31, both(bellV)), front(12, 17, 5, 16, both(bellV))],
    lateralPoulie: [RAILS, front(15, 24, 13, 31, (x, y) => `M44 43L${x} ${y}M4 43L${48 - x} ${y}`), front(13, 17, 8, 15, (x, y) => `M44 43L${x} ${y}M4 43L${48 - x} ${y}`)],
    frontale: ['', side(22, 25, 24, 32, bell), side(29, 18, 37, 16, bell)],
    frontalePoulie: ['M4 32V44', side(22, 25, 24, 32, cable(4, 42, RING)), side(29, 18, 37, 16, cable(4, 42, RING))],
    arriereEpaule: [RAILS, front(18, 21, 23, 18, (x, y) => `M44 14L${x} ${y}M4 14L${48 - x} ${y}`), front(13, 18, 8, 18, (x, y) => `M44 14L${x} ${y}M4 14L${48 - x} ${y}`)],
    triceps: [POST + 'M42 4H32', side(23, 26, 31, 20, cable(32, 5, BAR)), side(23, 26, 28, 34, cable(32, 5, BAR))],
    tricepsCorde: [POST + 'M42 4H32', side(23, 26, 31, 19, cable(32, 5, ROPE)), side(23, 26, 28, 33, cable(32, 5, ROPE))],
    tricepsUni: [POST + 'M42 4H32', side(23, 26, 31, 20, cable(32, 5, RING)), side(23, 26, 28, 34, cable(32, 5, RING))],
    tricepsHaut: ['M4 4V44', profile([22, 13], 'M20 22L16 31', 'M16 32L24 36L23 43H26M16 32L9 43', [21, 22])(29, 13, 21, 5, cable(5, 18, RING)), profile([22, 13], 'M20 22L16 31', 'M16 32L24 36L23 43H26M16 32L9 43', [21, 22])(29, 13, 39, 9, cable(5, 18, RING))],
    traction: ['M4 5H44', front(12, 13, 12, 5, () => '', 'M22 37L20 45M26 37L28 45', 9), front(10, 13, 12, 5, () => '', 'M22 29L18 35L21 41M26 29L30 35L27 41', 1)],
    vertical: ['M14 38H34', front(14, 11, 10, 5, (x, y) => `M24 1V${y}M6 ${y + 2}L10 ${y}H38L42 ${y + 2}`, SIT), front(11, 25, 11, 16, (x, y) => `M24 1V${y}M6 ${y + 2}L10 ${y}H38L42 ${y + 2}`, SIT)],
    row: ['M8 38H21M14 38V44M40 28V44', rowing(24, 23, 32, 23, cable(45, 23, RING)), rowing(9, 27, 18, 25, cable(45, 23, RING))],
    seatedRow: ['M9 37H20M14 37V44M24 18V30M44 14V44', seated(25, 23, 34, 23, (x, y) => `M${x} ${y - 4}v8M${x} ${y}H44`), seated(11, 26, 20, 25, (x, y) => `M${x} ${y - 4}v8M${x} ${y}H44`)],
    diagonal: ['M8 38H21M14 38V44M44 4V44', rowing(24, 16, 32, 11, cable(44, 5, RING)), rowing(9, 27, 18, 24, cable(44, 5, RING))],
    rowBarre: ['M8 45H40', profile([36, 14], 'M29 18L17 24', 'M15 25L20 34L16 43H20', [28, 20])(28, 27, 28, 34, disc), profile([36, 14], 'M29 18L17 24', 'M15 25L20 34L16 43H20', [28, 20])(20, 15, 24, 27, disc)],
    rowSmith: ['M8 45H40M28 3V45', profile([37, 14], 'M29 18L17 24', 'M15 25L20 34L16 43H20', [28, 20])(28, 27, 28, 34, disc), profile([37, 14], 'M29 18L17 24', 'M15 25L20 34L16 43H20', [28, 20])(20, 16, 28, 26, disc)],
    curl: ['', side(21, 27, 27, 33, disc), side(22, 27, 30, 19, disc)],
    curlPupitre: ['M25 26L36 36V44M10 37H21M15 37V44', seated(29, 28, 38, 31, disc), seated(29, 28, 33, 18, disc)],
    curlBarrePoulie: ['M44 32V44', side(21, 27, 27, 33, cable(44, 42, BAR)), side(22, 27, 30, 19, cable(44, 42, BAR))],
    bicepsPoulie: ['M44 32V44', side(21, 27, 27, 33, cable(44, 42, RING)), side(22, 27, 30, 19, cable(44, 42, RING))],
    marteauPoulie: ['M44 32V44', side(21, 27, 27, 33, cable(44, 42, 'l-1-5m1 5l3-4')), side(22, 27, 30, 19, cable(44, 42, 'l-1-5m1 5l3-4'))],
    marteau: ['', front(14, 26, 13, 34, both(bell)), front(14, 26, 11, 17, both(bellV))],
    bicepsArriere: ['M4 32V44', side(15, 26, 11, 34, cable(4, 42, RING)), side(15, 27, 25, 22, cable(4, 42, RING))],
    bicepsBanc: [INCL, incline(14, 30, 13, 39, bell), incline(14, 30, 24, 24, bell)],
    avantPoulie: ['M4 33H27M10 33V44M22 33V44M44 43h-5', wrist(33, cable(41, 43, BAR)), wrist(18, cable(41, 43, BAR))],
    avantPoignee: ['M4 33H27M10 33V44M22 33V44M44 43h-5', wrist(33, cable(41, 43, RING)), wrist(18, cable(41, 43, RING))],
    avantBarre: ['M4 33H27M10 33V44M22 33V44', wrist(33, disc), wrist(18, disc)],
    legExt: [SEAT, { ...seated(16, 28, 20, 30, () => disc(30, 41, 3)), l: 'M18 20L14 27L20 30M17 32H28L28 43' }, { ...seated(16, 28, 20, 30, () => disc(41, 28, 3)), l: 'M18 20L14 27L20 30M17 32H28L42 32' }],
    legCurl: [BENCH, { h: [8, 25], t: 'M15 28H25', l: 'M16 29L11 33M26 28H35L45 29', g: disc(44, 25, 3) }, { h: [8, 25], t: 'M15 28H25', l: 'M16 29L11 33M26 28H35L37 15', g: disc(33, 14, 3) }],
    pressDisques: ['M4 27L15 43H27M20 43L44 25', { h: [10, 21], t: 'M13 29L19 36', l: 'M21 37L19 24L28 21', g: 'M23 14L34 27' + disc(35, 16, 5) }, { h: [10, 21], t: 'M13 29L19 36', l: 'M21 37L28 26L34 16', g: 'M28 9L39 22' + disc(40, 11, 5) }],
    pressPlaques: ['M9 16V37H22M15 37V44M27 44H45', { h: [16, 10], t: 'M16 19V31', l: 'M17 33L24 21L31 30', g: 'M33 21V37M33 29H45' }, { h: [16, 10], t: 'M16 19V31', l: 'M17 33L28 29L37 30', g: 'M39 21V37M39 29H45' }],
    squat: ['M8 45H40', { h: [25, 8], t: 'M22 17V28', l: 'M22 19L27 21L21 16M22 29L23 36L21 43H25', g: disc(19, 15) }, { h: [29, 16], t: 'M25 24L18 32', l: 'M25 25L30 28L24 23M17 34L29 33L23 43H27', g: disc(22, 22) }],
    fente: ['M6 45H42', { h: [24, 8], t: 'M24 17V27', l: 'M24 28L26 36L26 43M24 28L22 36L21 43M24 18L25 25L24 31', g: bell(24, 32) }, { h: [24, 13], t: 'M24 22V31', l: 'M24 32L34 33L34 43M24 32L20 41L11 42M24 23L25 29L24 35', g: bell(24, 36) }],
    roumain: ['M8 45H40', { h: [22, 8], t: 'M21 17V28', l: 'M21 18L23 25L25 32M21 29L22 36L21 43H25', g: disc(26, 33) }, { h: [36, 16], t: 'M29 20L17 24', l: 'M28 21L28 28L28 34M15 25L19 34L17 43H21', g: disc(28, 36) }],
    mollets: ['M18 45H32', { h: [22, 11], t: 'M21 20V29', l: 'M22 21L27 24L26 17M21 30L21 38L20 45L27 43', g: disc(18, 17) }, { h: [22, 6], t: 'M21 15V24', l: 'M22 16L27 19L26 12M21 25L21 33L21 39L27 43', g: disc(18, 12) }],
    adduction: ['M14 38H34', legs(9, 4), legs(19, 3)],
    abduction: ['M14 38H34', legs(19, -4), legs(9, -4)],
    tapis: ['M6 45H38L43 24H37', run('30 22L35 18', '18 21L16 27', '29 33L27 42', '17 35L8 36'), run('18 21L16 27', '30 22L35 18', '17 35L8 36', '29 33L27 42')],
    velo: [disc(10, 37, 7) + disc(38, 37, 7) + 'M10 37L17 28L24 37L34 25M38 37L33 20', bike(27, 28, 25, 34), bike(24, 32, 21, 41)],
    cardio: ['', { t: '', l: '', g: 'M4 26H14L19 14L27 37L32 26H44' }, { t: '', l: '', g: 'M4 26H14L19 8L27 42L32 26H44' }],
    autre: ['', { t: '', l: '', g: 'M8 18V30M14 12V36M34 12V36M40 18V30M14 24H34' }, { t: '', l: '', g: 'M8 15V27M14 9V33M34 9V33M40 15V27M14 21H34' }],
  };
  // Du plus précis au plus général : le premier qui correspond gagne
  const RULES = [
    [/avant.?bras.*(poignee|unilat)/, 'avantPoignee'], [/avant.?bras.*barre/, 'avantBarre'], [/avant.?bras|poignet/, 'avantPoulie'],
    [/adduct/, 'adduction'], [/abduct/, 'abduction'], [/leg ext|quadri/, 'legExt'], [/leg curl|ischio/, 'legCurl'],
    [/press.*(disque|45|incline.*jambe)/, 'pressDisques'], [/leg press|presse/, 'pressPlaques'], [/mollet|calf/, 'mollets'],
    [/squat/, 'squat'], [/fente|lunge|bulgar/, 'fente'], [/souleve|roumain|deadlift/, 'roumain'],
    [/traction|pull.?up/, 'traction'], [/tirage (dos|diag)/, 'diagonal'], [/seated row/, 'seatedRow'],
    [/rowing.*smith/, 'rowSmith'], [/rowing.*(barre|halt)|t.?bar/, 'rowBarre'], [/horizontal|rowing/, 'row'], [/tirage|lat pull/, 'vertical'],
    [/triceps.*(overhead|tete)/, 'tricepsHaut'], [/triceps.*corde/, 'tricepsCorde'], [/triceps.*unilat/, 'tricepsUni'], [/triceps|dips/, 'triceps'],
    [/reverse|oiseau/, 'reverse'], [/arriere.?epaule|face pull/, 'arriereEpaule'], [/fly|butterfly/, 'fly'],
    [/(haut de pec|incline).*(smith|barre)/, 'inclineSmith'], [/incline.*halt.*|developpe incline/, 'inclineHalt'],
    [/haut de pec/, 'pecHaut'], [/bas de pec/, 'pecBas'], [/pec.*poulie|ecarte/, 'pecPoulie'],
    [/supine/, 'supine'], [/chest/, 'chest'], [/couche.*halt/, 'coucheHalt'], [/couche|bench|pompe/, 'couche'],
    [/shoulder/, 'shoulder'], [/militaire.*halt/, 'militaireHalt'], [/militaire|epaule/, 'militaire'],
    [/lateral.*poulie/, 'lateralPoulie'], [/lateral/, 'lateral'], [/frontal.*poulie/, 'frontalePoulie'], [/frontal/, 'frontale'],
    [/pupitre/, 'curlPupitre'], [/biceps.*banc|curl.*incline/, 'bicepsBanc'], [/biceps.*arriere/, 'bicepsArriere'],
    [/marteau.*poulie/, 'marteauPoulie'], [/marteau/, 'marteau'], [/curl barre.*poulie/, 'curlBarrePoulie'], [/(biceps|curl).*poulie/, 'bicepsPoulie'], [/curl|biceps/, 'curl'],
  ];
  const CARDIO = [[/tapis|cours|march|run/, 'tapis'], [/velo|bike/, 'velo'], [/./, 'cardio']];
  return { P, RULES, CARDIO };
})();
const picKey = (name, type) => {
  const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  return ((type === 'cardio' ? PICS.CARDIO : PICS.RULES).find(([re]) => re.test(n)) || [0, 'autre'])[1];
};
function pic(name, type, move) {
  const [s, a, b] = PICS.P[picKey(name, type)];
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) move = false;
  const anim = (attr, x, y) => move && x !== y ? `<animate attributeName="${attr}" dur="2.6s" repeatCount="indefinite" calcMode="spline" keyTimes="0;.12;.45;.6;1" keySplines="0 0 1 1;.4 0 .2 1;0 0 1 1;.4 0 .4 1" values="${[x, x, y, y, x].join(';')}"/>` : '';
  const path = (c, x, y) => y ? `<path class="${c}" d="${y}">${anim('d', x, y)}</path>` : '';
  return `<svg class="pic" viewBox="0 0 48 48" aria-hidden="true">${s ? `<path class="p-s" d="${s}"/>` : ''}${path('p-t', a.t, b.t)}${path('p-l', a.l, b.l)}
    ${b.h ? `<circle class="p-h" r="4.2" cx="${b.h[0]}" cy="${b.h[1]}">${anim('cx', a.h[0], b.h[0])}${anim('cy', a.h[1], b.h[1])}</circle>` : ''}${path('p-g', a.g, b.g)}</svg>`;
}
