// Command input: click / drag-box selection, context right-click (move, mine,
// unload, rally), formations, waypoint queues, control groups, build mode.
(function () {
  'use strict';
  const U = SR.util;
  const S = SR.state;

  class Controls {
    constructor(dom, rtsCam, hud, build) {
      this.dom = dom;
      this.rts = rtsCam;
      this.cam = rtsCam.camera;
      this.hud = hud;
      this.build = build;
      this.groups = {}; // digit -> [entity ids]
      this.lastGroupTap = { key: null, t: 0 };
      this.box = document.getElementById('selbox');
      this.down = null; // left-button drag state
      this.hover = null;
      this.markers = [];
      this.mouse = { x: 0, y: 0 };
      this._scr = { x: 0, y: 0, behind: false };

      this._initPaths();
      this._bind();
    }

    // ---------- picking ----------
    pixelRadius(pos, radius) {
      const d = this.cam.position.distanceTo(pos);
      const f = innerHeight / (2 * Math.tan((this.cam.fov * Math.PI) / 360));
      return (radius * f) / d;
    }

    _pickFrom(list, x, y, scale, posOf, radiusOf) {
      let best = null, bestScore = Infinity;
      for (const e of list) {
        const pos = posOf(e);
        const p = U.worldToScreen(pos, this.cam, this._scr);
        if (p.behind) continue;
        const r = Math.max(this.pixelRadius(pos, radiusOf(e)) * scale, 10);
        const d = Math.hypot(p.x - x, p.y - y);
        if (d < r && d / r < bestScore) { best = e; bestScore = d / r; }
      }
      return best;
    }

    // Ships win over structures (they fly over them).
    // Ships win over structures (they fly over them). Things in the fog can't be picked.
    pick(x, y) {
      const shown = (e) => SR.fog.isShown(e);
      return this._pickFrom(S.ships.filter(shown), x, y, 1.15, (s) => s.pos, (s) => s.radius)
        || this._pickFrom(S.structures.filter(shown), x, y, 0.9, (s) => s.pos, (s) => s.radius);
    }

    pickOre(x, y) {
      const v = this._oreV || (this._oreV = new THREE.Vector3());
      return this._pickFrom(SR.ore.nodes.filter((n) => n.amount > 30), x, y, 1, (n) => v.set(n.x, 0, n.z), () => 6);
    }

    onScreen(s) {
      const p = U.worldToScreen(s.pos, this.cam, this._scr);
      return !p.behind && p.x >= 0 && p.y >= 0 && p.x <= innerWidth && p.y <= innerHeight;
    }

    selectedShips() { return [...S.selected].filter((e) => e.kind === 'ship' && e.team === 'player'); }

    // ---------- selection ----------
    // A structure is always selected alone; ships win if a set mixes both.
    setSelection(ents, additive) {
      const ships = ents.filter((e) => e.kind === 'ship' && e.team === 'player');
      const pickList = ships.length ? ships : ents.slice(0, 1);
      const solo = pickList[0] && (pickList[0].kind === 'structure' || pickList[0].team !== 'player');
      const clear = !additive || solo;
      for (const s of [...S.selected]) {
        if (clear || s.kind === 'structure' || s.team !== 'player') { s.selected = false; S.selected.delete(s); }
      }
      for (const s of pickList) { s.selected = true; S.selected.add(s); }
      if (SR.audio && pickList.length) {
        if (ships.length) SR.audio.selectAck(ships);
        else SR.audio.ui('select');
      }
      this.hud.updateSelection();
    }

    toggle(e) {
      if (e.kind === 'structure' || e.team !== 'player') return this.setSelection([e], false);
      for (const s of S.selected) if (s.kind === 'structure' || s.team !== 'player') { s.selected = false; S.selected.delete(s); }
      if (S.selected.has(e)) { e.selected = false; S.selected.delete(e); }
      else { e.selected = true; S.selected.add(e); }
      this.hud.updateSelection();
    }

    // Drop dead references (sold structures) from the selection.
    prune() {
      for (const e of S.selected) if (!e.alive) S.selected.delete(e);
      if (this.hover && !this.hover.alive) this.hover = null;
    }

    // ---------- orders ----------
    command(x, y, queue) {
      const ground = U.screenToGround(x, y, this.cam);
      const sel = [...S.selected];
      const struct = sel.find((e) => e.kind === 'structure' && e.team === 'player');
      if (struct && this.mode === 'link') {
        this.setMode(null);
        const other = this._pickFrom(S.structures, x, y, 0.9, (s) => s.pos, (s) => s.radius);
        if (other && other.type === 'gate' && other.team === 'player' && other !== struct) SR.gates.link(struct, other);
        else this.hud.radio('Pick another one of your jump gates.');
        this.hud.updateSelection();
        return;
      }
      if (struct) {
        if (struct.def.exit && ground) {
          struct.rally = ground.clone();
          this._feedback(ground, []);
          this.hud.radio('Rally point set.');
        }
        return;
      }
      const ships = this.selectedShips();
      if (!ships.length || !ground) return;
      const harvesters = ships.filter((s) => s.harv);
      const others = ships.filter((s) => !s.harv);
      const fighters = others.filter((s) => s.weapons.length);

      // Pending command mode (G = attack-move, P = patrol) or Option+right-click.
      const mode = this.mode || (this.altDown ? 'amove' : null);
      this.setMode(null);
      if (mode === 'amove') {
        const fmt = this.formation(others.length ? others : ships, ground, queue);
        (others.length ? others : ships).forEach((s, i) => SR.ai.attackMove(s, fmt[i].x, fmt[i].z));
        this._feedback(ground, [], new THREE.Color(1.6, 0.4, 0.2));
        this.hud.radio('Attack-moving.');
        return;
      }
      if (mode === 'patrol') {
        others.forEach((s) => SR.ai.patrol(s, ground.x + (s.pos.x - ships[0].pos.x) * 0.3, ground.z + (s.pos.z - ships[0].pos.z) * 0.3, queue));
        this._feedback(ground, [], new THREE.Color(0.4, 1.2, 1.8));
        this.hud.radio('Patrol route set.');
        return;
      }

      const unit = this.pick(x, y);
      if (unit && unit.team !== 'player' && unit.team !== 'neutral' && fighters.length) {
        for (const s of fighters) SR.ai.attack(s, unit);
        this._feedback(unit.pos, [], new THREE.Color(2.0, 0.3, 0.2));
        this.hud.radio('Engaging target.');
        if (harvesters.length) this.issueMove(harvesters, ground, queue);
        return;
      }
      if (unit && unit.kind === 'ship' && unit.team === 'player' && !ships.includes(unit) && fighters.length) {
        for (const s of fighters) SR.ai.escort(s, unit);
        this._feedback(unit.pos, [], new THREE.Color(0.3, 1.5, 0.6));
        this.hud.radio(`Escorting ${unit.name}.`);
        return;
      }

      if (harvesters.length) {
        const ore = this.pickOre(x, y);
        const target = this._pickFrom(S.structures, x, y, 0.9, (s) => s.pos, (s) => s.radius);
        if (ore) {
          for (const h of harvesters) SR.harvest.mine(h, ore);
          this._feedback(new THREE.Vector3(ore.x, 0, ore.z), [], new THREE.Color(1.5, 1.0, 0.3));
          this.hud.radio('Harvesting.');
          if (others.length) this.issueMove(others, ground, queue);
          return;
        }
        if (target && target.built && target.def.dropoff) {
          for (const h of harvesters) SR.harvest.returnTo(h, target);
          this._feedback(target.worldPoint(target.def.dropoff.dock), [], new THREE.Color(1.5, 1.0, 0.3));
          this.hud.radio('Returning cargo.');
          if (others.length) this.issueMove(others, ground, queue);
          return;
        }
      }
      for (const h of harvesters) h.harv.auto = false; // manual control overrides the AI
      this.issueMove(ships, ground, queue);
    }

    // Formation slots for a group heading to `target`.
    formation(ships, target, queue) {
      const out = this._slots(ships, target, queue);
      return out.assigned;
    }

    issueMove(ships, target, queue) {
      if (!ships.length) return;
      const { assigned, face } = this._slots(ships, target, queue);
      ships.forEach((s, i) => SR.ai.moveTo(s, assigned[i].x, assigned[i].z, face, queue));
      this._feedback(target, ships.length > 1 ? assigned : [target]);
      if (!queue) this.hud.radio(ships.length > 4 ? 'Fleet moving out.' : 'Acknowledged, moving.');
    }

    _slots(ships, target, queue) {
      // Formation is laid out from where the group will be when this order starts.
      const startOf = (s) => {
        const last = queue && s.orders.length ? s.orders[s.orders.length - 1] : null;
        return last ? new THREE.Vector3(last.x, 0, last.z) : s.pos.clone();
      };
      const starts = ships.map(startOf);
      const centre = starts.reduce((a, p) => a.add(p), new THREE.Vector3()).multiplyScalar(1 / ships.length);
      let dir = new THREE.Vector3(target.x - centre.x, 0, target.z - centre.z);
      if (dir.lengthSq() < 1) dir.set(0, 0, -1);
      dir.normalize();
      const right = new THREE.Vector3(dir.z, 0, -dir.x);
      const face = Math.atan2(dir.x, dir.z);

      if (ships.length === 1) return { assigned: [target.clone()], face };

      // Big ships at the centre, escorts around them. Rows perpendicular to travel.
      const maxR = Math.max(...ships.map((s) => s.radius));
      const avgR = ships.reduce((a, s) => a + s.radius, 0) / ships.length;
      const spacing = avgR * 2.2 + maxR * 0.8 + 2;
      const cols = Math.ceil(Math.sqrt(ships.length * 1.6));
      const slots = [];
      for (let i = 0; i < ships.length; i++) {
        const row = Math.floor(i / cols);
        const inRow = Math.min(cols, ships.length - row * cols);
        const c = (i % cols) - (inRow - 1) / 2;
        slots.push(new THREE.Vector3().copy(target)
          .addScaledVector(right, c * spacing)
          .addScaledVector(dir, -row * spacing));
      }
      slots.sort((a, b) => a.distanceToSquared(target) - b.distanceToSquared(target));
      const order = ships.map((s, i) => i).sort((a, b) => ships[b].radius - ships[a].radius);
      const free = slots.slice();
      const assigned = new Array(ships.length);
      for (const i of order) {
        const rel = starts[i].clone().sub(centre);
        let bi = 0, bd = Infinity;
        for (let k = 0; k < free.length; k++) {
          const slotRel = free[k].clone().sub(target);
          const d = slotRel.distanceToSquared(rel) * 0.3 + free[k].distanceToSquared(target);
          if (d < bd) { bd = d; bi = k; }
        }
        assigned[i] = free.splice(bi, 1)[0];
      }
      return { assigned, face };
    }

    setMode(mode) {
      this.mode = mode;
      document.body.classList.toggle('cmd-mode', !!mode);
      this.hud.setMode(mode);
    }

    cycleStance() {
      const ships = this.selectedShips().filter((s) => s.weapons.length);
      if (!ships.length) return;
      const order = ['aggressive', 'defensive', 'hold'];
      const next = order[(order.indexOf(ships[0].stance) + 1) % 3];
      this.setStance(next);
    }

    setStance(st) {
      const ships = this.selectedShips().filter((s) => s.weapons.length);
      for (const s of ships) s.stance = st;
      if (ships.length) this.hud.radio({ aggressive: 'Weapons free. Engaging at will.', defensive: 'Defensive posture.', hold: 'Holding fire.' }[st]);
      this.hud.updateSelection();
    }

    stopSelected() {
      const ships = this.selectedShips();
      for (const s of ships) { s.stop(); SR.ai.idle(s); }
      if (ships.length) this.hud.radio('All stop.');
    }

    // ---------- feedback visuals ----------
    _feedback(target, slots, color) {
      const ringGeo = (this._ringGeo ||= new THREE.RingGeometry(0.8, 1.0, 40).rotateX(-Math.PI / 2));
      const mk = (pos, scale, c) => {
        const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
          color: c, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
        }));
        m.position.set(pos.x, 0.1, pos.z);
        m.userData = { t: 0, scale };
        S.scene.add(m);
        this.markers.push(m);
      };
      mk(target, 8, color || new THREE.Color(0.3, 1.5, 1.0));
      for (const p of slots) mk(p, 2, new THREE.Color(0.15, 0.7, 0.5));
    }

    _initPaths() {
      const MAX = 4096;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX * 3), 3).setUsage(THREE.DynamicDrawUsage));
      this.paths = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({
        vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      }));
      this.paths.frustumCulled = false;
      this.pathMax = MAX;
      S.scene.add(this.paths);
    }

    _updatePaths(time) {
      const P = this.paths.geometry.attributes.position.array;
      const C = this.paths.geometry.attributes.color.array;
      let n = 0;
      const seg = (ax, az, bx, bz, k, rgb) => {
        // Dashed: split into short pieces that crawl toward the destination.
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.01) return;
        const dash = 2.5, gap = 2.0, period = dash + gap;
        const off = (time * 6) % period;
        for (let d = -off; d < len && n < this.pathMax - 2; d += period) {
          const s0 = Math.max(0, d) / len, s1 = Math.min(len, d + dash) / len;
          if (s1 <= s0) continue;
          P[n * 3] = ax + (bx - ax) * s0; P[n * 3 + 1] = 0.2; P[n * 3 + 2] = az + (bz - az) * s0;
          P[n * 3 + 3] = ax + (bx - ax) * s1; P[n * 3 + 4] = 0.2; P[n * 3 + 5] = az + (bz - az) * s1;
          for (let j = 0; j < 2; j++) { C[(n + j) * 3] = rgb[0] * k; C[(n + j) * 3 + 1] = rgb[1] * k; C[(n + j) * 3 + 2] = rgb[2] * k; }
          n += 2;
        }
      };
      const TEAL = [0.08, 0.5, 0.35], AMBER = [0.5, 0.32, 0.06], RED = [0.7, 0.12, 0.06], GREEN = [0.1, 0.6, 0.2], BLUE = [0.1, 0.35, 0.7];
      for (const s of S.selected) {
        if (s.kind === 'structure') {
          if (s.rally && s.built) { const e = s.worldPoint([0, 0, 14]); seg(e.x, e.z, s.rally.x, s.rally.z, 0.8, TEAL); }
          continue;
        }
        if (s.team !== 'player') continue;
        let ax = s.pos.x, az = s.pos.z;
        const c = s.cmd;
        if (c.type === 'attack' && c.target && c.target.alive) { seg(ax, az, c.target.pos.x, c.target.pos.z, 0.9, RED); continue; }
        if (c.type === 'escort' && c.target && c.target.alive) { seg(ax, az, c.target.pos.x, c.target.pos.z, 0.6, GREEN); continue; }
        if (c.type === 'amove' || c.type === 'patrol') {
          const pts = c.points.slice(c.i);
          if (c.type === 'patrol') pts.push(...c.points.slice(0, c.i), c.points[c.i]);
          for (const p of pts) { seg(ax, az, p[0], p[1], 0.8, c.type === 'patrol' ? BLUE : RED); ax = p[0]; az = p[1]; }
          continue;
        }
        const rgb = s.harv && s.harv.auto ? AMBER : TEAL;
        s.orders.forEach((o, i) => {
          seg(ax, az, o.x, o.z, i === 0 ? 1 : 0.6, rgb);
          ax = o.x; az = o.z;
        });
      }
      this.paths.geometry.setDrawRange(0, n);
      this.paths.geometry.attributes.position.needsUpdate = true;
      this.paths.geometry.attributes.color.needsUpdate = true;
    }

    update(dt, time) {
      this.prune();
      for (let i = this.markers.length - 1; i >= 0; i--) {
        const m = this.markers[i];
        m.userData.t += dt;
        const t = m.userData.t / 0.7;
        if (t >= 1) { S.scene.remove(m); m.material.dispose(); this.markers.splice(i, 1); continue; }
        const sc = m.userData.scale * (1 - 0.6 * t);
        m.scale.set(sc, 1, sc);
        m.material.opacity = 1 - t * t;
      }
      this._updatePaths(time);
      this.build.update(this.mouse.x, this.mouse.y);
    }

    _updateHover(x, y) {
      const h = this.build.active ? null : this.pick(x, y);
      if (h !== this.hover) {
        if (this.hover) this.hover.hoverRing.visible = false;
        this.hover = h;
      }
      if (h) h.hoverRing.visible = !h.selected;
      let cursor = 'default';
      if (this.build.active) cursor = 'crosshair';
      else if (this.mode) cursor = 'crosshair';
      else if (h && h.team !== 'player' && this.selectedShips().some((s) => s.weapons.length)) cursor = 'crosshair';
      else if (h) cursor = 'pointer';
      else if (this.selectedShips().some((s) => s.harv) && this.pickOre(x, y)) cursor = 'cell';
      this.dom.style.cursor = cursor;
    }

    // ---------- input ----------
    _bind() {
      const dom = this.dom;
      dom.addEventListener('contextmenu', (e) => e.preventDefault());

      dom.addEventListener('mousedown', (e) => {
        if (this.rts.dragging || this.rts.keys.has('Space')) return;
        const right = e.button === 2 || (e.button === 0 && e.ctrlKey); // Ctrl+click on a Mac
        this.altDown = e.altKey;
        if (SR.helm.active) {
          if (e.button === 0 && !e.ctrlKey) SR.helm.mouseDown = true;
          else if (right) {
            // Right-click in helm mode: point the turrets at something.
            const t = this.pick(e.clientX, e.clientY);
            if (t && t.team !== 'player') { SR.helm.ship.target = t; this._feedback(t.pos, [], new THREE.Color(2, 0.3, 0.2)); }
          }
          return;
        }
        if (this.mode && e.button === 0) { this.command(e.clientX, e.clientY, e.shiftKey); return; }
        if (this.mode === 'link' && right) { this.command(e.clientX, e.clientY, false); return; }
        if (this.build.active) {
          if (right) this.build.cancel();
          else if (e.button === 0) this.build.place(e.shiftKey);
          return;
        }
        if (right) { this.command(e.clientX, e.clientY, e.shiftKey); return; }
        if (e.button === 0) this.down = { x: e.clientX, y: e.clientY, box: false, shift: e.shiftKey };
      });

      addEventListener('mousemove', (e) => {
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        if (this.down) {
          const dx = e.clientX - this.down.x, dy = e.clientY - this.down.y;
          if (!this.down.box && dx * dx + dy * dy > 36) this.down.box = true;
          if (this.down.box) {
            const b = this.box.style;
            b.display = 'block';
            b.left = Math.min(e.clientX, this.down.x) + 'px';
            b.top = Math.min(e.clientY, this.down.y) + 'px';
            b.width = Math.abs(dx) + 'px';
            b.height = Math.abs(dy) + 'px';
          }
        }
        if (e.target === dom) this._updateHover(e.clientX, e.clientY);
      });

      addEventListener('mouseup', (e) => {
        if (e.button !== 0 || !this.down) return;
        const d = this.down;
        this.down = null;
        this.box.style.display = 'none';
        if (d.box) {
          const x0 = Math.min(d.x, e.clientX), x1 = Math.max(d.x, e.clientX);
          const y0 = Math.min(d.y, e.clientY), y1 = Math.max(d.y, e.clientY);
          const hits = S.ships.filter((s) => {
            if (s.team !== 'player') return false;
            const p = U.worldToScreen(s.pos, this.cam, this._scr);
            const r = this.pixelRadius(s.pos, s.radius) * 0.5;
            return !p.behind && p.x + r >= x0 && p.x - r <= x1 && p.y + r >= y0 && p.y - r <= y1;
          });
          this.setSelection(hits, d.shift);
        } else {
          const s = this.pick(e.clientX, e.clientY);
          if (d.shift) { if (s) this.toggle(s); }
          else this.setSelection(s ? [s] : [], false);
        }
      });

      dom.addEventListener('dblclick', (e) => {
        const s = this.pick(e.clientX, e.clientY);
        if (!s || s.kind !== 'ship') return;
        this.setSelection(S.ships.filter((o) => o.type === s.type && o.team === s.team && this.onScreen(o)), e.shiftKey);
      });

      addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT') return;
        const mod = e.metaKey || e.ctrlKey || e.altKey;

        const digit = /^Digit([0-9])$/.exec(e.code);
        if (digit) {
          e.preventDefault();
          const k = digit[1];
          if (mod) {
            this.groups[k] = [...S.selected].filter((s) => s.team === 'player').map((s) => s.id);
            this.hud.updateGroups(this.groups);
            if (S.selected.size) this.hud.radio(`Group ${k} assigned.`);
          } else {
            const ids = new Set(this.groups[k] || []);
            const ents = [...S.ships, ...S.structures].filter((s) => ids.has(s.id));
            if (!ents.length) return;
            this.setSelection(ents, e.shiftKey);
            const now = performance.now();
            if (this.lastGroupTap.key === k && now - this.lastGroupTap.t < 350) this.focusSelection();
            this.lastGroupTap = { key: k, t: now };
          }
          return;
        }

        if ((e.metaKey || e.ctrlKey) && e.code === 'KeyA') {
          e.preventDefault();
          this.setSelection(S.ships.filter((s) => s.team === 'player'), false);
          return;
        }
        if (mod) return;
        if (SR.helm.active && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)) return;
        switch (e.code) {
          case 'KeyX': this.stopSelected(); break;
          case 'KeyG': if (this.selectedShips().length) this.setMode(this.mode === 'amove' ? null : 'amove'); break;
          case 'KeyP': if (this.selectedShips().length) this.setMode(this.mode === 'patrol' ? null : 'patrol'); break;
          case 'KeyT': this.cycleStance(); break;
          case 'KeyM': {
            if (SR.helm.active) { SR.helm.exit(); break; }
            const sh = this.selectedShips();
            if (sh.length === 1) SR.helm.enter(sh[0]);
            else this.hud.radio('Select a single ship to take the helm.');
            break;
          }
          case 'KeyJ': this.hud.jumpToAlert(); break;
          case 'KeyV': {
            const p = this.selectedShips().find((s) => s.type === 'pioneer');
            if (p) SR.deployHub(p);
            break;
          }
          case 'KeyF': this.focusSelection(); break;
          case 'KeyR': if (this.build.active) this.build.rotate(e.shiftKey ? -1 : 1); break;
          case 'Escape':
            if (SR.helm.active) SR.helm.exit();
            else if (this.mode) this.setMode(null);
            else if (this.build.active) this.build.cancel();
            else this.setSelection([], false);
            break;
          case 'Delete':
          case 'Backspace': {
            const st = [...S.selected].find((s) => s.kind === 'structure');
            if (st && st.sell()) this.hud.updateSelection();
            break;
          }
          case 'Home': this.rts.focus(0, 0, 170); this.rts.goalYaw = 0; break;
          case 'Space': e.preventDefault(); break;
        }
      });
    }

    focusSelection() {
      if (!S.selected.size) return;
      const c = new THREE.Vector3();
      for (const s of S.selected) c.add(s.pos);
      c.multiplyScalar(1 / S.selected.size);
      this.rts.focus(c.x, c.z);
    }
  }

  SR.Controls = Controls;
})();
