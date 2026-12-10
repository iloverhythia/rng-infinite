/* RNG∞ Empire (version autonome seulement, injecté par tools/artifact.mjs avant js/app.js).
 * Une deuxième monnaie, la poussière d'étoile (✨), gagnée à chaque tirage selon sa rareté, et une boutique pour
 * bâtir un empire de tirages : rouleurs automatiques (même hors ligne), tirages multiples, révélation plus rapide,
 * tirage automatique, multiplicateurs, et l'Ascension qui repart de zéro contre des éclats permanents.
 * Les tirages des rouleurs ne vont pas dans l'historique : ils sont simulés par rareté (cotes réelles du jeu).
 */
(function () {
  'use strict';
  const KEY = 'rnginf.empire.v1';
  const TIERS = RNGEngine.TIER_ORDER;
  const RANK = Object.fromEntries(TIERS.map((t, i) => [t, i]));
  const ODDS = window.TIER_ODDS || {};
  const engine = RNGEngine.createEngine(window.BADGE_META, window.SCORE_PERCENTILES);

  // Poussière par tirage, selon la rareté de la carte.
  const REWARD = { trash: 1, common: 1, uncommon: 2, rare: 5, epic: 15, anomaly: 50, mythic: 250, cosmic: 2500, celestial: 25000, infinity: 250000 };

  // Rouleurs : tirages par seconde chacun, prix de départ (×1,15 par exemplaire).
  const ROLLERS = [
    { id: 'cup', emoji: '🎲', name: 'Dice Cup', desc: 'A cup of dice someone keeps shaking.', rate: 0.2, cost: 50 },
    { id: 'bot', emoji: '🤖', name: 'Roller Bot', desc: 'Presses the button so you don\'t have to.', rate: 1, cost: 500 },
    { id: 'factory', emoji: '🏭', name: 'Roll Factory', desc: 'Conveyor belts of fresh numbers.', rate: 8, cost: 6000 },
    { id: 'casino', emoji: '🎰', name: 'Casino', desc: 'A whole floor of machines rolling for you.', rate: 50, cost: 7e4 },
    { id: 'quantum', emoji: '⚛️', name: 'Quantum Die', desc: 'Rolls every outcome until you look.', rate: 300, cost: 8e5 },
    { id: 'forge', emoji: '🔥', name: 'Number Forge', desc: 'Hammers digits out of molten luck.', rate: 2000, cost: 1e7 },
    { id: 'engine', emoji: '🌀', name: 'Probability Engine', desc: 'Bends the odds into a steady stream.', rate: 15000, cost: 1.4e8 },
    { id: 'multiverse', emoji: '🌌', name: 'Multiverse Casino', desc: 'Every universe rolls; you keep the dust.', rate: 120000, cost: 2e9 },
    { id: 'loom', emoji: '♾️', name: 'Infinity Loom', desc: 'Weaves numbers out of nothing.', rate: 1e6, cost: 3e10 },
    { id: 'singularity', emoji: '🕳️', name: 'RNG Singularity', desc: 'Every possible roll, all at once.', rate: 1e7, cost: 5e11 },
  ];
  // Chaque rouleur produit deux fois plus à ces nombres d'exemplaires.
  const MILESTONES = [25, 50, 100, 150, 200, 300, 400, 500];

  // Améliorations : niveau max, prix de départ et facteur par niveau. keep : conservée à l'Ascension.
  const UPGRADES = [
    { id: 'quick', emoji: '⚡', name: 'Quick Hands', max: 6, cost: 100, grow: 6, keep: true,
      effect: L => (L ? `Reveals take ${Math.round(0.7 ** L * 100)}% of the time` : 'Reveals at normal speed'), step: 'Each level: reveals 30% faster' },
    { id: 'multi', emoji: '🎲', name: 'Multi-Roll', max: 9, cost: 500, grow: 7, keep: true,
      effect: L => `${L + 1} roll${L ? 's' : ''} per press, the best one revealed`, step: 'Each level: +1 roll per press' },
    { id: 'auto', emoji: '🔁', name: 'Autoroller', max: 1, cost: 2500, grow: 1, keep: true,
      effect: L => (L ? 'The Auto switch rolls for you, again and again' : 'Not built yet'), step: 'Unlocks the Auto switch (bottom right)' },
    { id: 'lucky', emoji: '🍀', name: 'Lucky Streak', max: 15, cost: 250, grow: 10,
      effect: L => `Your own rolls give ×${big(3 ** L)} stardust`, step: 'Each level: ×3 stardust from your own rolls' },
    { id: 'magnet', emoji: '🧲', name: 'Stardust Magnet', max: 30, cost: 5000, grow: 5,
      effect: L => `+${L * 50}% to all stardust`, step: 'Each level: +50% to all stardust' },
    { id: 'radar', emoji: '🌠', name: 'Rarity Radar', max: 10, cost: 1e4, grow: 9,
      effect: L => `Epic and better pay ×${big(2 ** L)}`, step: 'Each level: ×2 stardust from Epic and better' },
    { id: 'overclock', emoji: '⚙️', name: 'Overclock', max: 25, cost: 5e4, grow: 12,
      effect: L => `Rollers roll ×${big(2 ** L)} as fast`, step: 'Each level: rollers ×2' },
    { id: 'bulk', emoji: '🎟️', name: 'Bulk Discount', max: 10, cost: 2e4, grow: 8,
      effect: L => `Rollers cost ${L * 5}% less`, step: 'Each level: rollers 5% cheaper' },
    { id: 'night', emoji: '💤', name: 'Night Shift', max: 5, cost: 3000, grow: 6,
      effect: L => `Away, rollers work at ${offlinePct(L)}% for up to 12 hours`, step: 'Each level: +15% while you are away' },
  ];
  const ASCEND_AT = 1e10; // poussière gagnée dans la partie en cours pour pouvoir monter
  const SHARD_BONUS = 0.1; // +10 % de tout par éclat

  // ---------------------------------------------------------------- état
  const fresh = () => ({ v: 1, dust: 0, run: 0, total: 0, shards: 0, ascensions: 0, gens: {}, ups: {}, auto: false,
    autoRolls: 0, autoTiers: {}, ownDust: 0, feed: [], seen: Date.now() });
  let S = fresh();
  try { S = Object.assign(fresh(), JSON.parse(localStorage.getItem(KEY)) || {}); } catch (e) {}

  let dirty = false;
  function persist() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {}
  }
  setInterval(persist, 2000);
  addEventListener('pagehide', persist);
  document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });
  // Le compte (Claude ou Google) envoie l'empire avec le reste du joueur : après un achat, et une fois par minute.
  const sync = () => { persist(); if (window.RNG_ACCOUNT) window.RNG_ACCOUNT.changed(); dirty = false; };
  setInterval(() => { if (dirty) sync(); }, 60000);

  const lvl = id => S.ups[id] || 0;
  const owned = id => S.gens[id] || 0;
  const offlinePct = L => Math.min(100, 25 + 15 * L);
  const globalMult = () => (1 + 0.5 * lvl('magnet')) * (1 + SHARD_BONUS * S.shards);
  const tierMult = t => (RANK[t] >= RANK.epic ? 2 ** lvl('radar') : 1);
  const milestoneMult = n => 2 ** MILESTONES.filter(m => n >= m).length;
  const rollerRate = g => g.rate * owned(g.id) * milestoneMult(owned(g.id)) * 2 ** lvl('overclock');
  const rollsPerSec = () => ROLLERS.reduce((s, g) => s + rollerRate(g), 0);
  const perRoll = () => TIERS.reduce((s, t) => s + (ODDS[t] || 0) * REWARD[t] * tierMult(t), 0) * globalMult();
  const dustPerSec = () => rollsPerSec() * perRoll();
  const ownReward = t => REWARD[t] * tierMult(t) * globalMult() * 3 ** lvl('lucky');
  const rollerCost = (g, n = owned(g.id)) => Math.ceil(g.cost * 1.15 ** n * 0.95 ** lvl('bulk'));
  const upCost = u => Math.ceil(u.cost * u.grow ** lvl(u.id));
  const shardsFor = run => (run >= ASCEND_AT ? Math.floor(10 * Math.sqrt(run / ASCEND_AT)) : 0);

  function gain(v) {
    if (!(v > 0)) return;
    S.dust += v; S.run += v; S.total += v;
  }

  // ---------------------------------------------------------------- production des rouleurs
  // Nombre de tirages de chaque rareté : loi de Poisson (approchée par une gaussienne au-delà de 50).
  function poisson(lambda) {
    if (!(lambda > 0)) return 0;
    if (lambda > 50) {
      const u = 1 - Math.random(), v = Math.random();
      return Math.max(0, Math.round(lambda + Math.sqrt(lambda) * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v)));
    }
    const L = Math.exp(-lambda);
    let k = 0, p = 1;
    do { k++; p *= Math.random(); } while (p > L);
    return k - 1;
  }
  function produce(seconds, efficiency, report) {
    const n = rollsPerSec() * seconds;
    if (!(n > 0)) return 0;
    let dust = 0, rolls = 0;
    for (const t of TIERS) {
      const c = poisson(n * (ODDS[t] || 0));
      if (!c) continue;
      rolls += c;
      S.autoTiers[t] = (S.autoTiers[t] || 0) + c;
      dust += c * REWARD[t] * tierMult(t);
      if (report && RANK[t] >= RANK.mythic) {
        S.feed.unshift({ tier: t, count: c, at: Date.now() });
        S.feed.length = Math.min(S.feed.length, 8);
      }
    }
    S.autoRolls += rolls;
    dust *= globalMult() * efficiency;
    gain(dust);
    return dust;
  }

  // Absent (page fermée) : les rouleurs ont travaillé au rythme de Night Shift, 12 h au plus.
  let welcome = 0;
  (() => {
    const away = Math.min(12 * 3600, Math.max(0, (Date.now() - S.seen) / 1000));
    if (away > 60) welcome = produce(away, offlinePct(lvl('night')) / 100, false);
    S.seen = Date.now();
  })();

  setInterval(() => {
    const now = Date.now();
    const dt = Math.max(0, (now - S.seen) / 1000);
    S.seen = now;
    // Un onglet en veille rattrape le temps perdu, au-delà d'une minute au rythme d'absence.
    produce(Math.min(dt, 60), 1, true);
    if (dt > 60) produce(Math.min(dt - 60, 12 * 3600), offlinePct(lvl('night')) / 100, false);
  }, 250);

  // ---------------------------------------------------------------- tes tirages
  // Chaque tirage ajouté à l'historique rapporte de la poussière (les imports et synchros, non).
  let seen = Store.rolls.length, pendingDust = 0, pendingBatch = null;
  Store.onChange(() => {
    const rolls = Store.rolls;
    if (rolls.length <= seen || rolls.length - seen > 12) { seen = rolls.length; return; }
    let d = 0;
    for (const r of rolls.slice(seen)) d += ownReward(engine.cardTier(r[1]));
    seen = rolls.length;
    gain(d);
    S.ownDust += d;
    pendingDust += d;
    dirty = true;
  });

  // ---------------------------------------------------------------- tirage automatique
  let autoBtn = null;
  function drawAuto() {
    if (!autoBtn) {
      autoBtn = document.createElement('button');
      autoBtn.className = 'emp-auto';
      autoBtn.id = 'emp-auto';
      autoBtn.addEventListener('click', () => { S.auto = !S.auto; persist(); drawAuto(); });
      document.body.appendChild(autoBtn);
    }
    autoBtn.hidden = !lvl('auto');
    autoBtn.classList.toggle('on', !!S.auto);
    autoBtn.setAttribute('aria-pressed', String(!!S.auto));
    autoBtn.textContent = S.auto ? '🔁 Auto: on' : '🔁 Auto: off';
  }
  setInterval(() => {
    if (!S.auto || !lvl('auto') || document.body.classList.contains('locked')) return;
    if (document.getElementById('modal-root').firstChild) return; // un nom à choisir, un réglage ouvert…
    const key = location.hash.replace(/^#\/?/, '');
    if (key !== '') return; // accueil et résultat seulement
    const again = document.getElementById('r-again');
    const btn = again && !again.closest('.invisible') ? again : document.getElementById('roll-btn');
    if (btn && !btn.disabled) btn.click();
  }, 400);

  // ---------------------------------------------------------------- achats
  function toast(msg) {
    const el = document.getElementById('toast');
    if (!el) return;
    el.textContent = msg;
    el.className = 'toast';
    el.hidden = false;
    clearTimeout(toast.t);
    toast.t = setTimeout(() => { el.hidden = true; }, 2400);
  }
  function buyRoller(id, qty) {
    const g = ROLLERS.find(x => x.id === id);
    let n = 0, spent = 0;
    while (n < qty) {
      const c = rollerCost(g, owned(id) + n);
      if (spent + c > S.dust) break;
      spent += c; n++;
    }
    if (!n) { toast(`${big(rollerCost(g) - S.dust)} more stardust needed for a ${g.name}`); return; }
    const before = milestoneMult(owned(id));
    S.dust -= spent;
    S.gens[id] = owned(id) + n;
    toast(milestoneMult(owned(id)) > before ? `${g.emoji} ${owned(id)} ${g.name}s: they now roll twice as fast!` : `${g.emoji} +${n} ${g.name}${n > 1 ? 's' : ''}`);
    sync();
  }
  function buyUpgrade(id) {
    const u = UPGRADES.find(x => x.id === id);
    if (lvl(id) >= u.max) return;
    const c = upCost(u);
    if (c > S.dust) { toast(`${big(c - S.dust)} more stardust needed for ${u.name}`); return; }
    S.dust -= c;
    S.ups[id] = lvl(id) + 1;
    toast(`${u.emoji} ${u.name} ${u.max > 1 ? 'level ' + lvl(id) : 'built'}`);
    if (id === 'auto') { S.auto = true; drawAuto(); }
    sync();
  }
  function ascend() {
    const gainShards = shardsFor(S.run);
    if (!gainShards) return;
    const keep = Object.fromEntries(UPGRADES.filter(u => u.keep).map(u => [u.id, lvl(u.id)]));
    S.shards += gainShards;
    S.ascensions++;
    S.dust = 0; S.run = 0; S.gens = {}; S.ups = keep;
    toast(`💠 Ascended: +${gainShards} Infinity Shards (everything ×${(1 + SHARD_BONUS * S.shards).toFixed(1)})`);
    sync();
  }

  // ---------------------------------------------------------------- page Empire (#/empire)
  const SUFFIX = ['', 'K', 'M', 'B', 'T', 'Qa', 'Qi', 'Sx', 'Sp', 'Oc', 'No', 'Dc'];
  function big(v) {
    if (!isFinite(v)) return '∞';
    if (v < 1000) return v < 10 && v % 1 ? v.toFixed(1) : Math.floor(v).toLocaleString('en-US');
    const e = Math.floor(Math.log10(v) / 3);
    if (e >= SUFFIX.length) return v.toExponential(2).replace('+', '');
    const x = v / 1000 ** e;
    return (x < 100 ? x.toFixed(2) : x.toFixed(1)) + SUFFIX[e];
  }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const cap = s => s.charAt(0).toUpperCase() + s.slice(1);
  let qty = 1;

  function renderEmpire() {
    const app = document.getElementById('app');
    app.innerHTML = `
      <div class="page page-wide emp" id="emp-root">
        <h1 class="page-title">Empire</h1>
        <div class="panel emp-bank">
          <div class="emp-dust"><span class="emp-star" aria-hidden="true">✨</span><span class="mono" id="emp-dust"></span></div>
          <div class="emp-sub">Stardust · <b class="mono" id="emp-rate"></b> per second from <b class="mono" id="emp-rps"></b> rolls/s</div>
          <div class="emp-stats" id="emp-stats"></div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3 class="panel-title">Rollers</h3>
            <div class="seg emp-qty" id="emp-qty">${[1, 10, 100].map(q => `<button data-qty="${q}" class="${q === qty ? 'on' : ''}">×${q}</button>`).join('')}<button data-qty="max" class="${qty === 'max' ? 'on' : ''}">Max</button></div></div>
          <p class="panel-note" style="margin-top:-.3rem">Rollers roll for you all the time, with the game's real odds: every roll pays stardust by rarity. Each roller doubles its speed at ${MILESTONES.slice(0, 4).join(', ')}… owned.</p>
          <div class="emp-grid">${ROLLERS.map(g => `
            <div class="emp-card" id="emp-g-${g.id}">
              <div class="emp-icon" aria-hidden="true">${g.emoji}</div>
              <div class="emp-body">
                <div class="emp-name">${esc(g.name)} <span class="emp-owned mono" id="emp-g-${g.id}-n"></span></div>
                <div class="emp-desc">${esc(g.desc)}</div>
                <div class="emp-desc mono" id="emp-g-${g.id}-r"></div>
              </div>
              <button class="btn emp-buy" data-gen="${g.id}" id="emp-g-${g.id}-b"></button>
            </div>`).join('')}</div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3 class="panel-title">Upgrades</h3></div>
          <div class="emp-grid">${UPGRADES.map(u => `
            <div class="emp-card" id="emp-u-${u.id}">
              <div class="emp-icon" aria-hidden="true">${u.emoji}</div>
              <div class="emp-body">
                <div class="emp-name">${esc(u.name)} <span class="emp-owned mono" id="emp-u-${u.id}-n"></span></div>
                <div class="emp-desc" id="emp-u-${u.id}-e"></div>
                <div class="emp-desc">${esc(u.step)}${u.keep ? ' · kept when you ascend' : ''}</div>
              </div>
              <button class="btn emp-buy" data-up="${u.id}" id="emp-u-${u.id}-b"></button>
            </div>`).join('')}</div>
        </div>

        <div class="panel emp-ascend">
          <div class="panel-head"><h3 class="panel-title">💠 Ascension</h3><span class="mono" id="emp-shards"></span></div>
          <p class="panel-note" style="margin-top:-.3rem">Start your empire over (stardust, rollers and most upgrades) for Infinity Shards. Each shard gives +${SHARD_BONUS * 100}% to all stardust, forever. Quick Hands, Multi-Roll and the Autoroller are kept. You need ${big(ASCEND_AT)} stardust earned since your last ascension.</p>
          <div class="emp-row"><span id="emp-asc-text"></span><button class="btn" id="emp-asc">Ascend</button></div>
        </div>

        <div class="panel">
          <div class="panel-head"><h3 class="panel-title">Stardust per roll</h3></div>
          <div class="emp-table" id="emp-table"></div>
          <div class="emp-feed" id="emp-feed"></div>
        </div>
      </div>`;

    const root = document.getElementById('emp-root');
    let armed = false;
    root.addEventListener('click', e => {
      const q = e.target.closest('[data-qty]'), gb = e.target.closest('[data-gen]'), ub = e.target.closest('[data-up]');
      if (q) {
        qty = q.dataset.qty === 'max' ? 'max' : Number(q.dataset.qty);
        root.querySelectorAll('[data-qty]').forEach(b => b.classList.toggle('on', b === q));
      } else if (gb) buyRoller(gb.dataset.gen, qty === 'max' ? Infinity : qty);
      else if (ub) buyUpgrade(ub.dataset.up);
      else if (e.target.closest('#emp-asc')) {
        // Deux clics : l'Ascension efface l'empire en cours.
        if (!armed) { armed = true; e.target.closest('#emp-asc').textContent = 'Click again to ascend'; return; }
        armed = false;
        ascend();
      } else return;
      update();
    });

    function update() {
      if (!root.isConnected) return false;
      const set = (id, v) => { const el = document.getElementById(id); if (el && el.textContent !== v) el.textContent = v; };
      set('emp-dust', big(S.dust));
      set('emp-rate', big(dustPerSec()));
      set('emp-rps', big(rollsPerSec()));
      const stats = [
        ['Auto rolls', big(S.autoRolls)], ['From your rolls', big(S.ownDust)], ['Earned this run', big(S.run)],
        ['Earned in total', big(S.total)], ['Infinity Shards', big(S.shards)],
      ].map(([l, v]) => `<div><span class="mono">${v}</span><span>${l}</span></div>`).join('');
      const st = document.getElementById('emp-stats');
      if (st.dataset.v !== stats) { st.innerHTML = stats; st.dataset.v = stats; }

      for (const g of ROLLERS) {
        const n = owned(g.id), want = qty === 'max' ? Math.max(1, affordable(g)) : qty;
        let price = 0;
        for (let i = 0; i < want; i++) price += rollerCost(g, n + i);
        set(`emp-g-${g.id}-n`, n ? `×${n}` : '');
        const next = MILESTONES.find(m => m > n);
        set(`emp-g-${g.id}-r`, `${big(g.rate * milestoneMult(n) * 2 ** lvl('overclock'))} rolls/s each${n ? ' · ' + big(rollerRate(g)) + ' total' : ''}${next ? ` · ×2 at ${next}` : ''}`);
        const b = document.getElementById(`emp-g-${g.id}-b`);
        set(b.id, `${qty === 'max' ? `Buy ${want}` : `+${want}`} · ✨ ${big(price)}`);
        b.classList.toggle('disabled', price > S.dust);
        // Les rouleurs se dévoilent au fur et à mesure : le suivant dès que le précédent est acheté.
        const i = ROLLERS.indexOf(g);
        document.getElementById(`emp-g-${g.id}`).hidden = i > 1 && !owned(ROLLERS[i - 1].id) && !owned(g.id);
      }
      for (const u of UPGRADES) {
        const L = lvl(u.id), maxed = L >= u.max;
        set(`emp-u-${u.id}-n`, u.max > 1 ? `${L}/${u.max}` : L ? '✓' : '');
        set(`emp-u-${u.id}-e`, u.effect(L));
        const b = document.getElementById(`emp-u-${u.id}-b`);
        set(b.id, maxed ? (u.max > 1 ? 'Maxed' : 'Built') : `✨ ${big(upCost(u))}`);
        b.disabled = maxed;
        b.classList.toggle('disabled', !maxed && upCost(u) > S.dust);
      }
      const can = shardsFor(S.run);
      set('emp-shards', `${big(S.shards)} shard${S.shards === 1 ? '' : 's'} · ×${(1 + SHARD_BONUS * S.shards).toFixed(1)}`);
      set('emp-asc-text', can ? `Ascend now for +${big(can)} shards` : `${big(Math.max(0, ASCEND_AT - S.run))} more stardust to ascend`);
      const ab = document.getElementById('emp-asc');
      ab.disabled = !can;
      if (!can && ab.textContent !== 'Ascend') ab.textContent = 'Ascend';

      const table = TIERS.map(t => `<div class="emp-tier"><span class="pill" data-tier="${t}">${t}</span><span class="mono">✨ ${big(ownReward(t))}</span><span class="emp-dim mono">${big(S.autoTiers[t] || 0)} auto</span></div>`).join('');
      const tb = document.getElementById('emp-table');
      if (tb.dataset.v !== table) { tb.innerHTML = table; tb.dataset.v = table; }
      const feed = S.feed.length
        ? '<div class="eyebrow">Latest big auto rolls</div>' + S.feed.map(f => `<div class="emp-feed-row"><span class="pill" data-tier="${f.tier}">${f.tier}</span> ×${big(f.count)} <span class="emp-dim">${ago(f.at)}</span></div>`).join('')
        : '<div class="emp-dim">Your rollers will report Mythic and better rolls here.</div>';
      const fd = document.getElementById('emp-feed');
      if (fd.dataset.v !== feed) { fd.innerHTML = feed; fd.dataset.v = feed; }
      return true;
    }
    function affordable(g) {
      let n = 0, spent = 0;
      for (;;) { const c = rollerCost(g, owned(g.id) + n); if (spent + c > S.dust || n > 10000) return n; spent += c; n++; }
    }
    update();
    const timer = setInterval(() => { if (!update()) clearInterval(timer); }, 250);
  }
  function ago(t) {
    const s = Math.round((Date.now() - t) / 1000);
    return s < 60 ? `${s}s ago` : s < 3600 ? `${Math.round(s / 60)}m ago` : `${Math.round(s / 3600)}h ago`;
  }

  // Lien dans la barre du haut, page enregistrée auprès du routeur du site (js/app.js lit RNG_EXTRA_ROUTES).
  window.RNG_EXTRA_ROUTES = { empire: renderEmpire };
  const nav = document.querySelector('.nav');
  if (nav) nav.insertAdjacentHTML('beforeend', `<a href="#/empire" data-route="empire">
      <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"/><path d="M5 21V10l3-2 3 2v11"/><path d="M13 21V6l3-3 3 3v15"/><path d="M8 13v2"/><path d="M16 9v2"/><path d="M16 14v2"/></svg>
      <span>Empire</span></a>`);

  drawAuto();
  if (welcome > 0) setTimeout(() => toast(`💤 Welcome back: your empire made ✨ ${big(welcome)} while you were away`), 1500);

  // ---------------------------------------------------------------- pour js/app.js et la fenêtre de niveau
  window.RNG_EMPIRE = {
    revealFactor: () => 0.7 ** lvl('quick'),
    batchSize: () => 1 + lvl('multi'),
    noteBatch(others, best) { if (others.length) pendingBatch = { count: others.length + 1, best }; },
    // Lignes ajoutées à la fenêtre "+N level XP" après la révélation.
    popupLines() {
      let html = '';
      if (pendingDust > 0) html += `<em class="emp-pop">+✨ ${big(pendingDust)} stardust</em>`;
      if (pendingBatch) html += `<span>${pendingBatch.count} rolls · best one shown</span>`;
      pendingDust = 0; pendingBatch = null;
      return html;
    },
    format: big,
    cap,
  };
})();
