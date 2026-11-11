// DOM overlay: resources, build sidebar, selection panel (ships, structures,
// shipyard queue), control groups, radio chatter, floating text, save menu.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;
  const fmt = (n) => Math.floor(n).toLocaleString('en-US');
  const $ = (id) => document.getElementById(id);

  class HUD {
    constructor() {
      this.sel = $('selection');
      this.groupsEl = $('groups');
      this.radioEl = $('radio');
      this.fpsEl = $('fps');
      this.help = $('help');
      this.creditsEl = $('credits');
      this.powerEl = $('power');
      this.powerBar = $('power-bar');
      this.saveEl = $('save-status');
      this.buildEl = $('build-list');
      this.floats = [];
      this.bars = $('bars');
      this.barCtx = this.bars.getContext('2d');
      this.alertPos = null;
      this.modeEl = $('mode-hint');
      this.helmEl = $('helm-hud');
      this._sizeBars();
      addEventListener('resize', () => this._sizeBars());
      this.frames = 0;
      this.fpsT = 0;
      this.slowT = 0;
      this.shownCredits = 0;

      $('help-close').addEventListener('click', () => this.toggleHelp(false));
      addEventListener('keydown', (e) => {
        if (e.code === 'KeyH' && !e.metaKey && !e.ctrlKey) this.toggleHelp();
      });
      this._buildSidebar();
      this._bindMenu();
      this.updateGroups({});
    }

    toggleHelp(force) {
      const show = force !== undefined ? force : this.help.classList.contains('hidden');
      this.help.classList.toggle('hidden', !show);
    }

    // ---------- top bar / menu ----------
    _bindMenu() {
      $('btn-save').addEventListener('click', () => SR.save.saveNow());
      $('btn-export').addEventListener('click', () => SR.save.exportFile());
      const file = $('import-file');
      $('btn-import').addEventListener('click', () => file.click());
      file.addEventListener('change', () => { if (file.files[0]) SR.save.importFile(file.files[0]); file.value = ''; });
      $('btn-new').addEventListener('click', () => {
        if (confirm('Start a new game? Your current autosave will be erased (export a backup first if you want to keep it).')) SR.save.newGame();
      });
    }

    setSaveStatus(text, err) {
      const t = new Date();
      this.saveEl.textContent = `${text} ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
      this.saveEl.classList.toggle('err', !!err);
    }

    // ---------- build sidebar ----------
    _buildSidebar() {
      let html = '';
      for (const [type, d] of Object.entries(SR.STRUCTURES)) {
        if (d.hidden) continue;
        const pw = d.power > 0 ? `<span class="pw plus">+${d.power}⚡</span>` : `<span class="pw minus">${d.power}⚡</span>`;
        html += `<button class="bitem" data-type="${type}" title="${d.desc}">
          <span class="tag">${d.short}</span><span class="nm">${d.name}</span>
          <span class="meta"><span class="cost">${fmt(d.cost)}</span>${pw}</span></button>`;
      }
      this.buildEl.innerHTML = html;
      this.buildEl.querySelectorAll('.bitem').forEach((b) =>
        b.addEventListener('click', () => {
          const t = b.dataset.type;
          if (SR.build.type === t) SR.build.cancel();
          else SR.build.start(t);
        })
      );
    }

    setBuildActive(type) {
      this.buildEl.querySelectorAll('.bitem').forEach((b) => b.classList.toggle('active', b.dataset.type === type));
    }

    // ---------- selection panel ----------
    updateSelection() {
      const ents = [...S.selected];
      this.panel = null;
      if (!ents.length) {
        this.sel.innerHTML = '<div class="empty">No selection</div>';
        return;
      }
      if (ents[0].team !== 'player') return this._enemyPanel(ents[0]);
      if (ents[0].kind === 'structure') return this._structurePanel(ents[0]);

      const byType = new Map();
      for (const s of ents) byType.set(s.type, (byType.get(s.type) || 0) + 1);
      let html = `<div class="sel-title">${ents.length} ship${ents.length > 1 ? 's' : ''} selected</div><div class="cards">`;
      for (const [type, n] of byType) {
        const def = SR.HULLS[type];
        html += `<div class="card" data-type="${type}" title="${def.name}">
          <div class="tag">${def.short}</div><div class="nm">${def.name}</div><div class="ct">×${n}</div></div>`;
      }
      html += '</div>';
      const harv = ents.filter((s) => s.harv);
      if (harv.length) html += `<div class="harv-line" id="harv-line"></div>`;
      const armed = ents.filter((s) => s.weapons.length);
      if (armed.length) {
        const st = armed[0].stance;
        const mixed = armed.some((s) => s.stance !== st);
        const b = (k, label, tip) => `<button class="mini stance ${!mixed && st === k ? 'on' : ''}" data-stance="${k}" title="${tip}">${label}</button>`;
        html += `<div class="cmds">
          <span class="lbl">Stance <i>(T)</i></span>
          ${b('aggressive', 'Aggressive', 'Hunt anything within sensor range')}
          ${b('defensive', 'Defensive', 'Fight nearby threats, hold position')}
          ${b('hold', 'Hold fire', 'Never fire unless ordered to attack')}
          <span class="sep"></span>
          <button class="mini" data-cmd="amove" title="Attack-move (G, or Option+right-click)">Attack-move</button>
          <button class="mini" data-cmd="patrol" title="Patrol (P, then click)">Patrol</button>
          <button class="mini" data-cmd="stop" title="Stop (X)">Stop</button>
          ${ents.length === 1 ? '<button class="mini" data-cmd="helm" title="Fly it yourself (M)">Take helm</button>' : ''}
        </div>`;
      }
      if (ents.every((s) => s.modules || s.team === 'player')) {
        const cur = ents[0].skin;
        const same = ents.every((s) => s.skin === cur);
        html += `<div class="cmds paint"><span class="lbl">Paint</span>${SR.skins.playerSkins().map(([id, sk]) =>
          `<button class="sw ${same && cur === id ? 'on' : ''}" data-paint="${id}" title="${sk.name}" style="background:${SR.skins.swatch(id)}"></button>`).join('')}</div>`;
      }
      if (ents.some((s) => s.type === 'pioneer')) {
        html += `<div class="cmds"><button class="mini go" data-cmd="deploy" title="Unpack into a Command Hub right here (V)">Deploy Command Hub (V)</button>
          <span class="lbl">works anywhere clear — no build range needed</span></div>`;
      }
      if (ents.length === 1 && ents[0].modules) {
        const mods = ents[0].modules.filter(Boolean).map((m) => SR.MODULES[m].name);
        html += `<div class="loadout"><b>${U.esc(ents[0].name)}</b> · ${mods.length ? mods.join(' · ') : 'no modules fitted'}</div>`;
      }
      html += `<div class="hp-line" id="hp-line"></div>`;
      this.sel.innerHTML = html;
      this.sel.querySelectorAll('[data-paint]').forEach((b) => b.addEventListener('click', () => {
        for (const s of ents) if (s.alive) s.setSkin(b.dataset.paint);
        this.radio(`Repainted: ${SR.SKINS[b.dataset.paint].name}.`);
        this.updateSelection();
      }));
      this.sel.querySelectorAll('[data-stance]').forEach((b) => b.addEventListener('click', () => SR.controls.setStance(b.dataset.stance)));
      this.sel.querySelectorAll('[data-cmd]').forEach((b) => b.addEventListener('click', () => {
        const c = b.dataset.cmd;
        if (c === 'stop') SR.controls.stopSelected();
        else if (c === 'helm') SR.helm.enter(ents[0]);
        else if (c === 'deploy') SR.deployHub(ents.find((s) => s.type === 'pioneer'));
        else SR.controls.setMode(c);
      }));
      this.sel.querySelectorAll('.card').forEach((c) =>
        c.addEventListener('click', () => {
          const t = c.dataset.type;
          for (const s of [...S.selected]) if (s.type !== t) { s.selected = false; S.selected.delete(s); }
          this.updateSelection();
        })
      );
      this.panel = { kind: 'ships', ships: ents, harv, line: $('harv-line'), hp: $('hp-line') };
    }

    _enemyPanel(u) {
      let team = { pirate: 'Pirate', monster: 'Hostile lifeform', neutral: 'Neutral' }[u.team] || u.team;
      // Pirates belong to a clan: their ship's paint, or the outpost's.
      if (u.team === 'pirate') {
        const clan = u.kind === 'structure' ? SR.skins.clanAt(u.pos.x, u.pos.z) : u.skin;
        if (SR.SKINS[clan] && SR.SKINS[clan].pirate) team = `Pirate · ${SR.SKINS[clan].name}`;
      }
      if (u.team === 'neutral' && SR.SKINS[u.livery]) {
        team = `${u.type === 'derelict' ? 'Wreck' : u.type === 'ruins' ? 'Ruins' : 'Neutral'} · ${SR.SKINS[u.livery].name}`;
      }
      if (u.team === 'monster') {
        const strain = u.kind === 'structure' ? u.strain : u.skin;
        if (SR.SKINS[strain] && SR.SKINS[strain].monster) team = `Lifeform · ${SR.SKINS[strain].name}`;
      }
      this.sel.innerHTML = `<div class="st-head"><span class="tag enemy">${u.def.short}</span><span class="st-name">${u.name}</span>
        <span class="st-status enemy">${team}</span></div>
        <div class="bar enemy"><div id="en-bar"></div></div><div class="st-info" id="en-info"></div>`;
      this.panel = { kind: 'enemy', u, bar: $('en-bar'), info: $('en-info') };
      this._refreshPanel();
    }

    _structurePanel(st) {
      const d = st.def;
      let html = `<div class="st-head"><span class="tag">${d.short}</span><span class="st-name">${d.name}</span>
        <span class="st-status" id="st-status"></span></div>
        <div class="bar"><div id="st-bar"></div></div>
        <div class="st-info">${d.power > 0 ? `Generates ${d.power} power` : `Uses ${-d.power} power`} · build radius ${d.buildRadius}${d.dropoff ? ` · unloads ${d.dropoff.rate} ore/s` : ''}</div>`;
      if (d.exit) {
        html += `<div class="yard">`;
        for (const d of SR.designs.list) {
          if (!SR.designs.buildable(d)) continue;
          const h = SR.HULLS[d.hull], sp = SR.shipSpec(d.hull, d.modules.slice());
          html += `<button class="ybtn ${d.stock ? '' : 'custom'}" data-design="${d.id}" title="${U.esc(d.name)} · ${h.name} · ${sp.buildTime}s · ${SR.SKINS[SR.skins.valid(d.skin || 'default')].name}"><i class="ysw" style="background:${SR.skins.swatch(SR.skins.valid(d.skin || 'default'))}"></i><span class="tag">${h.short}</span><span class="dn">${U.esc(d.name)}</span><span class="cost">${fmt(sp.cost)}</span></button>`;
        }
        html += `</div><div class="queue"><span id="st-queue"></span><span><button id="st-design" class="mini" title="Design your own ships (B)">Designer…</button> <button id="st-cancel" class="mini">Cancel last</button></span></div>`;
      }
      if (st.type === 'lab') {
        html += `<div class="queue"><span id="lab-line"></span><button id="lab-open" class="mini" title="Research tree (U)">Research…</button></div>`;
      }
      if (st.type === 'gate') {
        const other = st.link != null && S.structures.find((s) => s.id === st.link);
        html += `<div class="queue"><span>${other ? `Linked · ${Math.round(Math.hypot(other.pos.x - st.pos.x, other.pos.z - st.pos.z))} units away` : 'Not linked'}</span>
          <span><button id="gt-link" class="mini">Link to gate…</button>${other ? ' <button id="gt-unlink" class="mini">Unlink</button>' : ''}</span></div>`;
      }
      if (st.team === 'player') {
        html += `<div class="cmds paint"><span class="lbl">Paint</span>${SR.skins.playerSkins().map(([id, sk]) =>
          `<button class="sw ${st.skin === id ? 'on' : ''}" data-spaint="${id}" title="${sk.name}" style="background:${SR.skins.swatch(id)}"></button>`).join('')}
          <button class="mini" id="st-paint-all" title="Paint every structure this colour; new construction follows">Whole base</button></div>`;
      }
      html += `<div class="st-actions"><button id="st-sell" class="mini danger"></button></div>`;
      this.sel.innerHTML = html;
      this.sel.querySelectorAll('.ybtn').forEach((b) => b.addEventListener('click', () => st.enqueue(SR.designs.get(+b.dataset.design))));
      if ($('st-design')) $('st-design').addEventListener('click', () => SR.techUI.open('designer'));
      if ($('lab-open')) $('lab-open').addEventListener('click', () => SR.techUI.open('research'));
      const cancel = $('st-cancel');
      if (cancel) cancel.addEventListener('click', () => st.cancelLast());
      $('st-sell').addEventListener('click', () => { if (st.sell()) this.updateSelection(); });
      this.sel.querySelectorAll('[data-spaint]').forEach((b) => b.addEventListener('click', () => {
        st.setSkin(b.dataset.spaint);
        this.updateSelection();
      }));
      if ($('st-paint-all')) $('st-paint-all').addEventListener('click', () => {
        S.baseSkin = st.skin;
        for (const s of S.structures) if (s.team === 'player') s.setSkin(st.skin);
        this.radio(`Base repainted: ${SR.SKINS[st.skin].name}. New construction will match.`);
        this.updateSelection();
      });
      if ($('gt-link')) $('gt-link').addEventListener('click', () => SR.controls.setMode('link'));
      if ($('gt-unlink')) $('gt-unlink').addEventListener('click', () => { SR.gates.unlink(st); this.updateSelection(); });
      this.panel = { kind: 'structure', st, status: $('st-status'), bar: $('st-bar'), queue: $('st-queue'), sell: $('st-sell'), lab: $('lab-line') };
      this._refreshPanel();
    }

    _refreshPanel() {
      const p = this.panel;
      if (!p) return;
      if (p.kind === 'ships') {
        if (p.harv.length && p.line) {
          const cargo = p.harv.reduce((a, s) => a + s.harv.cargo, 0);
          const cap = p.harv.reduce((a, s) => a + s.def.harvester.cargo, 0);
          const states = [...new Set(p.harv.map((s) => (s.harv.auto ? s.harv.state : 'manual')))].join(', ');
          p.line.textContent = `Cargo ${fmt(cargo)} / ${fmt(cap)} · ${states}`;
        }
        const alive = p.ships.filter((s) => s.alive);
        const hp = alive.reduce((a, s) => a + s.hp, 0), mhp = alive.reduce((a, s) => a + s.maxHp, 0);
        const sh = alive.reduce((a, s) => a + s.shield, 0), msh = alive.reduce((a, s) => a + s.maxShield, 0);
        const cmds = [...new Set(alive.map((s) => ({ idle: 'holding', move: 'moving', attack: 'attacking', amove: 'attack-moving', patrol: 'patrolling', escort: 'escorting' }[s.cmd.type] || s.cmd.type)))];
        if (p.hp) p.hp.textContent = `Hull ${fmt(hp)} / ${fmt(mhp)} · Shields ${fmt(sh)} / ${fmt(msh)} · ${cmds.join(', ')}`;
        return;
      }
      if (p.kind === 'enemy') {
        const u = p.u;
        p.bar.style.width = `${Math.max(0, u.hp / u.maxHp) * 100}%`;
        if (u.team === 'neutral') {
          p.info.textContent = u.type === 'derelict' ? (u.looted ? 'Stripped. Nothing left to salvage.' : `Unsalvaged. Fly a ship within range to recover ~${u.value} credits.`) : u.def.desc;
          p.bar.parentElement.style.display = 'none';
          return;
        }
        p.info.textContent = u.alive ? `Hull ${fmt(Math.max(0, u.hp))} / ${fmt(u.maxHp)}${u.maxShield ? ` · Shields ${fmt(u.shield)}` : ''} · range ${u.def.range || 0}` : 'Destroyed';
        return;
      }
      const st = p.st;
      if (!S.structures.includes(st)) return;
      let status, frac;
      if (!st.built) { status = `Constructing ${Math.floor(st.progress * 100)}%`; frac = st.progress; }
      else if (st.def.exit && st.queue.length) {
        status = `Building ${st.queue[0].name} ${Math.floor(Math.min(1, st.qProgress) * 100)}%`;
        frac = Math.min(1, st.qProgress);
      } else { status = `Online · hull ${fmt(st.hp)} / ${fmt(st.maxHp)}`; frac = st.hp / st.maxHp; }
      if (st.built && S.power.factor < 1 && st.def.power < 0) status += ' · LOW POWER';
      p.status.textContent = status;
      p.bar.style.width = `${frac * 100}%`;
      if (p.queue) p.queue.textContent = st.queue.length ? `Queue: ${st.queue.map((q) => SR.HULLS[q.hull].short).join(' › ')}` : 'Queue empty';
      if (p.lab) {
        const R = SR.research, c = R.current;
        p.lab.textContent = c ? `Researching ${SR.TECHS[c.id].name} ${Math.floor(c.progress * 100)}% · ${R.labs()} lab${R.labs() > 1 ? 's' : ''}` : 'Idle. Pick a project.';
      }
      const refund = Math.round(st.def.cost * 0.5 * st.progress * (st.hp / st.maxHp)) + st.queue.reduce((a, q) => a + q.cost, 0);
      p.sell.textContent = `Sell (+${fmt(refund)})`;
      this.sel.querySelectorAll('.ybtn').forEach((b) => {
        const d = SR.designs.get(+b.dataset.design);
        b.classList.toggle('poor', !d || S.credits < SR.shipSpec(d.hull, d.modules.slice()).cost || !st.built);
      });
    }

    updateGroups(groups) {
      let html = '';
      for (let i = 1; i <= 9; i++) {
        const n = (groups[i] || []).length;
        html += `<div class="grp ${n ? 'on' : ''}"><span>${i}</span>${n ? `<b>${n}</b>` : ''}</div>`;
      }
      this.groupsEl.innerHTML = html;
    }

    radio(msg) {
      // Collapse repeats so warnings don't flood the log.
      const first = this.radioEl.firstChild;
      if (first && first.dataset.msg === msg && !first.classList.contains('fade')) return;
      if (SR.audio) SR.audio.onRadio(msg);
      const line = document.createElement('div');
      line.className = 'line';
      line.dataset.msg = msg;
      if (/attack|raid|lost|destroyed|detected|Warning/i.test(msg)) line.classList.add('warn');
      const t = new Date();
      line.innerHTML = `<span class="ts">${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}</span> ${msg}`;
      this.radioEl.prepend(line);
      while (this.radioEl.children.length > 5) this.radioEl.lastChild.remove();
      setTimeout(() => line.classList.add('fade'), 5000);
      setTimeout(() => line.remove(), 6500);
    }

    // ---------- alerts, modes, helm ----------
    alert(pos, msg) {
      this.alertPos = pos.clone();
      this.alertTime = S.time;
      this.radio(`${msg} <span class="ts">(J to view)</span>`);
    }

    jumpToAlert() {
      if (this.alertPos) S.rtsCamera.focus(this.alertPos.x, this.alertPos.z);
    }

    setMode(mode) {
      const txt = { amove: 'ATTACK-MOVE — click a destination', patrol: 'PATROL — click a waypoint (Shift adds more)', link: 'LINK — click another of your jump gates' }[mode];
      this.modeEl.textContent = txt || '';
      this.modeEl.style.display = txt ? 'block' : 'none';
    }

    setHelm(ship) {
      this.helmEl.style.display = ship ? 'block' : 'none';
      if (ship) this.helmEl.querySelector('.hn').textContent = ship.name;
    }

    // ---------- health bars (2D overlay) ----------
    _sizeBars() {
      const pr = Math.min(devicePixelRatio, 2);
      this.bars.width = innerWidth * pr;
      this.bars.height = innerHeight * pr;
      this.barCtx.setTransform(pr, 0, 0, pr, 0, 0);
    }

    drawBars() {
      const g = this.barCtx;
      g.clearRect(0, 0, innerWidth, innerHeight);
      const cam = S.camera;
      const scr = this._bscr || (this._bscr = {});
      const v = this._bv || (this._bv = new THREE.Vector3());
      const f = innerHeight / (2 * Math.tan((cam.fov * Math.PI) / 360));
      const hover = SR.controls && SR.controls.hover;
      const draw = (u) => {
        const hurt = u.hp < u.maxHp || u.shield < u.maxShield - 0.5;
        const recent = S.time - u.lastHit < 3;
        if (!(u.selected || u === hover || hurt || recent)) return;
        if (u.fogHidden || u.team === 'neutral') return;
        if (u.kind === 'structure' && !u.built && !u.selected) return;
        v.set(u.pos.x, 0, u.pos.z);
        const d = cam.position.distanceTo(v);
        const pr = (u.radius * f) / d;
        U.worldToScreen(v, cam, scr);
        if (scr.behind || scr.x < -50 || scr.y < -50 || scr.x > innerWidth + 50 || scr.y > innerHeight + 50) return;
        const w = Math.max(18, Math.min(120, pr * 1.6));
        const x = scr.x - w / 2, y = scr.y - pr * 1.1 - 10;
        const k = Math.max(0, u.hp / u.maxHp);
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect(x - 1, y - 1, w + 2, 5);
        g.fillStyle = u.team !== 'player' ? (k > 0.5 ? '#ff6a3d' : '#ff3322') : k > 0.6 ? '#47f0a0' : k > 0.3 ? '#ffd34d' : '#ff4d3a';
        g.fillRect(x, y, w * k, 3);
        if (u.maxShield) {
          g.fillStyle = 'rgba(0,0,0,0.6)';
          g.fillRect(x - 1, y - 4, w + 2, 3);
          g.fillStyle = '#5fd8ff';
          g.fillRect(x, y - 3.5, w * (u.shield / u.maxShield), 2);
        }
      };
      for (const u of S.ships) if (u.alive) draw(u);
      for (const u of S.structures) if (u.alive) draw(u);
    }

    // Text that rises from a world position (e.g. "+300" credits).
    floatText(pos, text, cls) {
      if (cls === 'credit' && SR.audio) SR.audio.ui('credit');
      const el = document.createElement('div');
      el.className = `float ${cls || ''}`;
      el.textContent = text;
      document.body.appendChild(el);
      this.floats.push({ el, pos: pos.clone(), t: 0 });
    }

    tick(dt) {
      this.frames++;
      this.fpsT += dt;
      if (this.fpsT > 0.5) {
        this.fpsEl.textContent = `${Math.round(this.frames / this.fpsT)} fps`;
        this.frames = 0;
        this.fpsT = 0;
      }

      // Credits tick up/down smoothly like a counter.
      this.shownCredits = Math.abs(S.credits - this.shownCredits) < 1 ? S.credits : U.damp(this.shownCredits, S.credits, 8, dt);
      this.creditsEl.textContent = fmt(this.shownCredits);

      this.drawBars();
      if (SR.minimap) SR.minimap.draw(dt);
      const scr = this._scr || (this._scr = {});
      for (let i = this.floats.length - 1; i >= 0; i--) {
        const f = this.floats[i];
        f.t += dt;
        if (f.t > 1.6) { f.el.remove(); this.floats.splice(i, 1); continue; }
        U.worldToScreen(f.pos, S.camera, scr);
        f.el.style.transform = `translate(${scr.x}px, ${scr.y - 20 - f.t * 30}px) translate(-50%, -50%)`;
        f.el.style.opacity = f.t < 1.1 ? 1 : 1 - (f.t - 1.1) / 0.5;
      }

      this.slowT += dt;
      if (this.slowT < 0.15) return;
      this.slowT = 0;
      const pw = S.power;
      this.powerEl.textContent = `${pw.prod} / ${pw.use}`;
      this.powerBar.style.width = `${Math.min(100, pw.prod ? (pw.use / pw.prod) * 100 : 100)}%`;
      this.powerBar.parentElement.classList.toggle('low', pw.factor < 1);
      this.buildEl.querySelectorAll('.bitem').forEach((b) => b.classList.toggle('poor', S.credits < SR.STRUCTURES[b.dataset.type].cost));
      this._refreshPanel();
    }
  }

  SR.HUD = HUD;
})();
