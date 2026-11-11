// Ship designer and research tree: one overlay with two tabs.
// B opens the designer, U the research tree, Esc closes. The game keeps running.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;
  const $ = (id) => document.getElementById(id);
  const fmt = (n) => Math.round(n).toLocaleString('en-US');
  const CAT = { weapon: 'WPN', armor: 'ARM', engine: 'ENG', utility: 'UTL' };
  const CAT_COLOR = { weapon: '#ff8a5c', armor: '#7fd0ff', engine: '#ffd34d', utility: '#9dffcf' };

  const root = $('tech');
  const body = $('tech-body');
  let tab = 'designer';
  let draft = null; // { id, name, hull, modules, stock }
  let hoverSlot = -1;
  let refreshT = 0;

  // ---------- stats ----------
  function stats(hull, modules) {
    const d = SR.shipSpec(hull, modules.slice());
    const dps = d.weapons.reduce((a, w) => a + w.dmg / w.cd, 0);
    const alpha = d.weapons.reduce((a, w) => a + w.dmg, 0);
    return {
      cost: d.cost, time: d.buildTime, hp: d.hp, shield: d.shield, speed: d.maxSpeed, turn: d.turnRate,
      dps, alpha, range: d.range, vision: d.vision, armor: d.armor * 100, regen: d.regen * 100,
      cargo: d.harvester ? d.harvester.cargo : 0, mine: d.harvester ? d.harvester.rate : 0,
    };
  }
  const ROWS = [
    ['cost', 'Cost', 0, true], ['time', 'Build time (s)', 0, true], ['hp', 'Hull', 0], ['shield', 'Shields', 0],
    ['armor', 'Armor (% blocked)', 0], ['regen', 'Hull repair (%/s)', 1], ['speed', 'Top speed', 1], ['turn', 'Turn rate', 2],
    ['dps', 'Damage / s', 1], ['alpha', 'Volley damage', 0], ['range', 'Max range', 0], ['vision', 'Sensors', 0],
    ['cargo', 'Ore cargo', 0], ['mine', 'Mining rate', 1],
  ];

  // ---------- open / close ----------
  function open(which) {
    if (which) tab = which;
    root.classList.remove('hidden');
    SR.hud.toggleHelp(false);
    if (tab === 'designer' && !draft) pick(SR.designs.stockFor('gunship') || SR.designs.list[0]);
    render();
  }
  function close() { root.classList.add('hidden'); preview.stop(); }
  const isOpen = () => !root.classList.contains('hidden');

  function pick(d) {
    draft = { id: d.id, name: d.name, hull: d.hull, modules: d.modules.slice(), stock: !!d.stock, skin: d.skin || 'default' };
  }

  // ---------- render ----------
  function render() {
    root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
    if (tab === 'designer') renderDesigner();
    else { preview.stop(); renderResearch(); }
  }

  function renderDesigner() {
    const D = SR.designs, R = SR.research;
    // Design list, grouped by hull.
    let list = '';
    for (const hull of Object.keys(SR.SLOTS)) {
      const ds = D.list.filter((d) => d.hull === hull);
      if (!ds.length) continue;
      const unlocked = R.hullUnlocked(hull);
      list += `<div class="dz-hull ${unlocked ? '' : 'locked'}">${SR.HULLS[hull].name}${unlocked ? '' : ' · locked'}</div>`;
      for (const d of ds) {
        const ok = D.buildable(d);
        list += `<button class="dz-item ${draft && d.id === draft.id ? 'on' : ''} ${ok ? '' : 'locked'}" data-pick="${d.id}">
          ${U.esc(d.name)}${d.stock ? ' <i>stock</i>' : ''}</button>`;
      }
    }

    const hull = SR.HULLS[draft.hull];
    const slots = SR.SLOTS[draft.hull];
    let slotHtml = '';
    slots.forEach((slot, i) => {
      const cur = draft.modules[i];
      const opts = Object.entries(SR.MODULES)
        .filter(([id]) => SR.moduleFits(slot, id) && (R.moduleUnlocked(id) || id === cur))
        .map(([id, m]) => `<option value="${id}" ${id === cur ? 'selected' : ''}>${m.name} · ◆${m.cost}${R.moduleUnlocked(id) ? '' : ' (locked)'}</option>`)
        .join('');
      const mount = slot.type === 'weapon' ? (slot.mount === 'fixed' ? 'fixed fwd' : 'turret') : '';
      const m = cur && SR.MODULES[cur];
      slotHtml += `<div class="dz-slot" data-slot="${i}">
        <span class="dz-cat" style="--c:${CAT_COLOR[slot.type]}">${CAT[slot.type]}·${slot.size}</span>
        <span class="dz-mount">${mount}</span>
        <select data-slot-sel="${i}"><option value="">— empty —</option>${opts}</select>
        <div class="dz-desc">${m ? m.desc : ''}</div></div>`;
    });

    const now = stats(draft.hull, draft.modules);
    const stock = D.stockFor(draft.hull);
    const base = stats(draft.hull, stock ? stock.modules : []);
    let tbl = '';
    for (const [k, label, dp, lowerBetter] of ROWS) {
      if (!now[k] && !base[k]) continue;
      const delta = now[k] - base[k];
      const good = lowerBetter ? delta < 0 : delta > 0;
      const dTxt = Math.abs(delta) > 1e-6 ? `<span class="${good ? 'up' : 'down'}">${delta > 0 ? '+' : '−'}${Math.abs(delta).toFixed(dp)}</span>` : '';
      tbl += `<tr><td>${label}</td><td>${now[k].toFixed(dp)}</td><td>${dTxt}</td></tr>`;
    }

    const skinHtml = `<span class="dz-skin-lbl">Paint</span>` + SR.skins.playerSkins().map(([id, sk]) =>
      `<button class="dz-skin ${draft.skin === id ? 'on' : ''}" data-skin="${id}" title="${sk.name}: ${sk.desc}" style="background:${SR.skins.swatch(id)}"></button>`).join('')
      + `<span class="dz-skin-name">${SR.SKINS[draft.skin].name}</span>`;

    const ok = D.buildable(draft);
    const missing = draft.modules.filter((m) => m && !R.moduleUnlocked(m)).map((m) => SR.MODULES[m].name);
    const warn = !R.hullUnlocked(draft.hull) ? 'Hull not unlocked yet. Recover it through salvage.'
      : missing.length ? `Locked: ${missing.join(', ')}` : '';

    body.innerHTML = `<div class="dz">
      <div class="dz-list">${list}
        <div class="dz-new"><div class="dz-hull">New design</div>
          ${Object.keys(SR.SLOTS).filter((h) => R.hullUnlocked(h)).map((h) => `<button class="mini" data-new="${h}">${SR.HULLS[h].short}</button>`).join(' ')}
        </div></div>
      <div class="dz-main">
        <div class="dz-head"><input id="dz-name" maxlength="24" value="${U.esc(draft.name)}" ${draft.stock ? 'title="Stock designs are read-only: saving makes a copy"' : ''} />
          <span class="dz-hullname">${hull.name}</span></div>
        <div class="dz-skins">${skinHtml}</div>
        <div class="dz-body"><canvas id="dz-plan" width="180" height="220"></canvas><div class="dz-slots">${slotHtml}</div></div>
        <div class="dz-foot">
          <span class="dz-warn">${warn}</span>
          ${draft.stock ? '' : '<button class="mini danger" id="dz-del">Delete</button>'}
          ${draft.stock ? '' : '<button class="mini" id="dz-save">Save</button>'}
          <button class="mini go" id="dz-copy">Save as new</button>
          <button class="mini" id="dz-build" ${ok ? '' : 'disabled'} title="Queue at the selected shipyard (or the nearest idle one)">Build ◆${fmt(now.cost)}</button>
        </div>
      </div>
      <div class="dz-stats"><div id="dz-preview-slot"></div><div class="dz-hull">Performance <i>vs stock</i></div><table>${tbl}</table>
        <p class="dz-note">Fixed-forward weapons only fire where the nose points. Research bonuses are included.</p></div>
    </div>`;

    body.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { pick(SR.designs.get(+b.dataset.pick)); render(); }));
    body.querySelectorAll('[data-new]').forEach((b) => b.addEventListener('click', () => {
      const h = b.dataset.new;
      draft = { id: null, name: `${SR.HULLS[h].name.split(' ')[0]} Mk${SR.designs.list.filter((d) => d.hull === h).length + 1}`, hull: h, modules: SR.SLOTS[h].map(() => null), stock: false };
      render();
    }));
    body.querySelectorAll('[data-slot-sel]').forEach((sel) => sel.addEventListener('change', () => {
      draft.modules[+sel.dataset.slotSel] = sel.value || null;
      render();
    }));
    body.querySelectorAll('[data-slot]').forEach((row) => {
      row.addEventListener('mouseenter', () => { hoverSlot = +row.dataset.slot; drawPlan(); });
      row.addEventListener('mouseleave', () => { hoverSlot = -1; drawPlan(); });
    });
    $('dz-name').addEventListener('input', (e) => { draft.name = e.target.value; });
    $('dz-copy').addEventListener('click', () => save(true));
    if ($('dz-save')) $('dz-save').addEventListener('click', () => save(false));
    if ($('dz-del')) $('dz-del').addEventListener('click', () => {
      if (!draft.id || !confirm(`Delete design "${draft.name}"?`)) return;
      SR.designs.remove(draft.id);
      pick(SR.designs.stockFor(draft.hull));
      render();
      SR.hud.updateSelection();
    });
    $('dz-build').addEventListener('click', build);
    body.querySelectorAll('[data-skin]').forEach((b) => b.addEventListener('click', () => {
      draft.skin = b.dataset.skin;
      // Paint is cosmetic: it applies to a saved design straight away (stock ones too).
      if (draft.id) SR.designs.setSkin(draft.id, draft.skin);
      render();
    }));
    drawPlan();
    preview.show($('dz-preview-slot'), draft.hull, draft.skin);
  }

  function save(asNew) {
    const name = (draft.name || '').trim() || 'Unnamed';
    const d = SR.designs.save({ id: asNew || draft.stock ? null : draft.id, name, hull: draft.hull, modules: draft.modules.slice(), skin: draft.skin });
    pick(d);
    SR.hud.radio(`Design saved: ${name}.`);
    SR.hud.updateSelection(); // shipyard buttons
    render();
  }

  function build() {
    const sel = [...S.selected].find((s) => s.kind === 'structure' && s.team === 'player' && s.def.exit && s.built);
    const yards = S.structures.filter((s) => s.team === 'player' && s.def.exit && s.built);
    const cam = S.rtsCamera.target;
    const yard = sel || yards.sort((a, b) => a.queue.length - b.queue.length
      || Math.hypot(a.pos.x - cam.x, a.pos.z - cam.z) - Math.hypot(b.pos.x - cam.x, b.pos.z - cam.z))[0];
    if (!yard) { SR.hud.radio('You need a finished Shipyard to build ships.'); return; }
    const design = draft.id ? SR.designs.get(draft.id) : null;
    const snap = design && !draft.stock && sameModules(design, draft) && design.name === draft.name ? design
      : { name: (draft.name || '').trim() || 'Unnamed', hull: draft.hull, modules: draft.modules.slice(), skin: draft.skin };
    if (yard.enqueue(snap)) SR.hud.radio(`${snap.name} queued.`);
  }
  const sameModules = (a, b) => a.modules.every((m, i) => (m || null) === (b.modules[i] || null));

  // Live 3D preview: its own small renderer, spinning the ship in its paint.
  const preview = {
    renderer: null, scene: null, camera: null, model: null, key: '', raf: 0,
    init() {
      const cv = document.createElement('canvas');
      cv.className = 'dz-preview';
      this.renderer = new THREE.WebGLRenderer({ canvas: cv, antialias: true, alpha: true });
      this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
      this.renderer.setSize(220, 150, false);
      this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
      this.renderer.toneMappingExposure = 1.1;
      this.scene = new THREE.Scene();
      const sun = new THREE.DirectionalLight(0xfff1dd, 2.6); sun.position.set(1, 0.9, 0.35);
      const rim = new THREE.DirectionalLight(0x6a5cff, 0.8); rim.position.set(-0.6, 0.3, -1);
      this.scene.add(sun, rim, new THREE.HemisphereLight(0x4a6aa8, 0x1a0e24, 0.9));
      this.camera = new THREE.PerspectiveCamera(32, 220 / 150, 0.1, 500);
    },
    show(slot, hull, skin) {
      if (!this.renderer) this.init();
      slot.appendChild(this.renderer.domElement);
      const key = `${hull}|${skin}`;
      if (key !== this.key) {
        if (this.model) {
          this.scene.remove(this.model);
          this.model.traverse((o) => { if (o.isMesh) o.geometry.dispose(); });
        }
        this.model = SR.buildHull(hull, 'player', skin);
        this.model.traverse((o) => { if (o.isSprite) o.visible = false; });
        this.scene.add(this.model);
        const r = SR.HULLS[hull].radius;
        this.camera.position.set(r * 2.9, r * 2.3, r * 2.9);
        this.camera.lookAt(0, 0, 0);
        this.key = key;
      }
      if (!this.raf) this.loop();
    },
    loop() {
      this.raf = requestAnimationFrame(() => this.loop());
      if (!this.model) return;
      const t = performance.now() / 1000;
      this.model.rotation.y = t * 0.5;
      try { if (this.model.userData.anim) this.model.userData.anim(1 / 60, t, null); } catch (e) { /* needs a real ship */ }
      this.renderer.render(this.scene, this.camera);
    },
    stop() { cancelAnimationFrame(this.raf); this.raf = 0; },
  };

  // Top-down plan of the hull with its slots (the hull's +Z nose points up).
  function drawPlan() {
    const cv = $('dz-plan');
    if (!cv) return;
    const g = cv.getContext('2d');
    const slots = SR.SLOTS[draft.hull];
    const W = cv.width, H = cv.height;
    g.clearRect(0, 0, W, H);
    const xs = slots.map((s) => s.p[0]), zs = slots.map((s) => s.p[2]);
    const r = SR.HULLS[draft.hull].radius;
    const ext = Math.max(r, ...xs.map(Math.abs), ...zs.map(Math.abs)) * 1.15;
    const k = Math.min(W, H) / 2 / ext;
    const cx = W / 2, cy = H / 2;
    g.strokeStyle = 'rgba(69,224,255,0.25)';
    g.setLineDash([3, 4]);
    g.beginPath(); g.arc(cx, cy, r * k, 0, Math.PI * 2); g.stroke();
    g.setLineDash([]);
    // Hull silhouette: a simple arrow so the nose direction is obvious.
    g.fillStyle = 'rgba(69,224,255,0.08)'; g.strokeStyle = 'rgba(69,224,255,0.5)';
    g.beginPath(); g.moveTo(cx, cy - r * k); g.lineTo(cx + r * k * 0.55, cy + r * k * 0.8); g.lineTo(cx, cy + r * k * 0.5); g.lineTo(cx - r * k * 0.55, cy + r * k * 0.8); g.closePath(); g.fill(); g.stroke();
    g.fillStyle = '#6f8a99'; g.font = '10px ui-monospace, Menlo, monospace'; g.textAlign = 'center';
    g.fillText('BOW', cx, 11);
    slots.forEach((s, i) => {
      const x = cx - s.p[0] * k, y = cy - s.p[2] * k; // hull +X is the ship's left seen from above
      const filled = !!draft.modules[i];
      const rr = (s.size === 'L' ? 7 : s.size === 'M' ? 5.5 : 4.5) * (i === hoverSlot ? 1.5 : 1);
      g.beginPath();
      if (s.type === 'weapon' && s.mount === 'fixed') { g.moveTo(x, y - rr * 1.3); g.lineTo(x + rr, y + rr); g.lineTo(x - rr, y + rr); g.closePath(); }
      else g.arc(x, y, rr, 0, Math.PI * 2);
      g.fillStyle = filled ? CAT_COLOR[s.type] : 'rgba(6,14,24,0.9)';
      g.strokeStyle = CAT_COLOR[s.type];
      g.lineWidth = i === hoverSlot ? 2 : 1.2;
      g.fill(); g.stroke();
    });
    g.lineWidth = 1;
  }

  // ---------- research ----------
  function renderResearch() {
    const R = SR.research, T = SR.TECHS;
    const labs = R.labs();
    const cur = R.current;
    const head = `<div class="rs-head">
      <span>${labs ? `${labs} Research Lab${labs > 1 ? 's' : ''} · speed ×${(Math.pow(labs, 0.6) * Math.max(0.25, S.power.factor)).toFixed(2)}` : '<b class="bad">No Research Lab. Build one from the construction menu.</b>'}</span>
      <span>${cur ? `Researching <b>${T[cur.id].name}</b> <span id="rs-pct">${Math.floor(cur.progress * 100)}%</span> <button class="mini danger" id="rs-cancel" title="Refund shrinks as progress grows">Cancel</button>` : 'Idle'}</span></div>`;
    const cols = [1, 2, 3, 4].map((tier) => {
      const cards = Object.entries(T).filter(([, t]) => t.tier === tier).map(([id, t]) => {
        const st = R.state(id);
        const req = (t.req || []).map((r) => T[r].name).join(', ');
        const where = { derelict: 'Salvage derelicts', pirate: 'Destroy a pirate outpost', monster: 'Kill a hive or leviathan', ruins: 'Decode ancient ruins' }[t.salvage];
        const meta = t.salvage ? `<span class="rs-src">${where}</span>` : `<span class="cost">${fmt(t.cost)}</span> <span>${t.time}s</span>`;
        const pct = st === 'active' ? `<div class="bar"><div id="rs-bar" style="width:${cur.progress * 100}%"></div></div>` : '';
        return `<button class="rs-card ${st}" data-tech="${id}" ${st === 'available' ? '' : 'tabindex="-1"'}>
          <div class="rs-name">${t.name}<span class="rs-st">${{ done: '✓', active: '…', salvage: '◇', locked: '🔒', available: '' }[st]}</span></div>
          <div class="rs-desc">${t.desc}</div>
          <div class="rs-meta">${meta}${req && st === 'locked' ? ` · needs ${req}` : ''}</div>${pct}</button>`;
      }).join('');
      return `<div class="rs-col"><div class="dz-hull">${tier === 4 ? 'Salvage only' : `Tier ${tier}`}</div>${cards}</div>`;
    }).join('');
    body.innerHTML = head + `<div class="rs-grid">${cols}</div>`;
    body.querySelectorAll('.rs-card.available').forEach((b) => b.addEventListener('click', () => { if (R.start(b.dataset.tech)) render(); }));
    if ($('rs-cancel')) $('rs-cancel').addEventListener('click', () => { R.cancel(); render(); });
  }

  // ---------- wiring ----------
  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { tab = b.dataset.tab; open(); }));
  $('tech-close').addEventListener('click', close);
  // Typing in the overlay must not drive the camera or fleet.
  root.addEventListener('keydown', (e) => {
    if (e.code === 'Escape') { close(); e.target.blur && e.target.blur(); }
    e.stopPropagation();
  });
  addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
    if (e.code === 'KeyB') { if (isOpen() && tab === 'designer') close(); else open('designer'); }
    else if (e.code === 'KeyU') { if (isOpen() && tab === 'research') close(); else open('research'); }
    else if (e.code === 'Escape' && isOpen()) { close(); e.stopImmediatePropagation(); }
  }, true);
  $('btn-designer').addEventListener('click', () => open('designer'));
  $('btn-research').addEventListener('click', () => open('research'));

  SR.techUI = {
    open, close, isOpen,
    // Research finished or unlocked something.
    refresh() { if (isOpen()) render(); },
    tick(dt) {
      if (!isOpen() || tab !== 'research' || !SR.research.current) return;
      refreshT -= dt;
      if (refreshT > 0) return;
      refreshT = 0.25;
      const c = SR.research.current, bar = $('rs-bar'), pct = $('rs-pct');
      if (bar) bar.style.width = `${c.progress * 100}%`;
      if (pct) pct.textContent = `${Math.floor(c.progress * 100)}%`;
    },
  };
})();
