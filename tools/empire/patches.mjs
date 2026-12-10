// Branchements de l'Empire (tools/empire/empire.js) dans les copies du site de la version autonome.
// Comme tools/artifact-extras.mjs : chaque remplacement doit trouver sa cible exactement une fois.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const DIR = path.dirname(fileURLToPath(import.meta.url));
export const JS = fs.readFileSync(path.join(DIR, 'empire.js'), 'utf8');
export const CSS = fs.readFileSync(path.join(DIR, 'empire.css'), 'utf8');

function patch(src, file, pairs) {
  for (const [from, to] of pairs) {
    const found = src.split(from).length - 1;
    if (found !== 1) throw new Error(`${file} : « ${from.slice(0, 60)} » trouvé ${found} fois au lieu d'une`);
    src = src.replace(from, () => to);
  }
  return src;
}

export const patchApp = src => patch(src, 'js/app.js', [
  // Pages ajoutées par la version autonome (#/empire).
  ['shop: renderShop };', 'shop: renderShop };\n  Object.assign(ROUTES, window.RNG_EXTRA_ROUTES || {});'],
  // Quick Hands : toute la révélation, chiffres compris, va plus vite.
  ['    const k = speed.base, kb = speed.badges;',
    '    const ef = window.RNG_EMPIRE ? window.RNG_EMPIRE.revealFactor() : 1;\n    const k = speed.base * ef, kb = speed.badges * ef;'],
  ['    step(REVEAL.digitStart, revealDigit(0), 1);', '    step(REVEAL.digitStart, revealDigit(0), ef);'],
  ['    for (let i = 1; i < slotCount; i++) step(digitDelay(i - 1, slotCount), revealDigit(i), 1);',
    '    for (let i = 1; i < slotCount; i++) step(digitDelay(i - 1, slotCount), revealDigit(i), ef);'],
  // Multi-Roll : plusieurs tirages par appui ; le meilleur est révélé, les autres vont dans l'historique.
  ['    let n, online = null;', '    let n, online = null;\n    const batchRest = [];'],
  ['      n = online.n;', `      n = online.n;
      const extra = window.RNG_EMPIRE ? window.RNG_EMPIRE.batchSize() - 1 : 0;
      for (let i = 0; i < extra; i++) {
        let more;
        try { more = await Online.roll(); } catch (e) { break; }
        if (analysis(more.n).total > analysis(n).total) { batchRest.push(online); online = more; n = more.n; } else batchRest.push(more);
      }`],
  ['    const { saved } = Store.addRoll(n, a.total, online ? online.t : Date.now());', `    batchRest.forEach(r => {
      Store.addRoll(r.n, analysis(r.n).total, r.t);
      Collection.add(Store.rolls[Store.rolls.length - 1], Store.rolls.length - 1);
    });
    if (window.RNG_EMPIRE) window.RNG_EMPIRE.noteBatch(batchRest.map(r => r.n), n);
    const { saved } = Store.addRoll(n, a.total, online ? online.t : Date.now());`],
]);

// Le serveur tourne dans le navigateur : plus besoin des 8 s entre deux tirages (anti-triche du site en ligne),
// qui bloqueraient Multi-Roll et des révélations accélérées.
export const patchRoll = src => patch(src, 'api/roll.js', [['const COOLDOWN_MS = 8000;', 'const COOLDOWN_MS = 1;']]);
