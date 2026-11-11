// Structures: construction, power budget, shipyard production, selling.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;

  const HOLO = () => (SR._holo ||= SR.holoMaterial(new THREE.Color(0.1, 0.55, 0.8)));

  function ringMesh(inner, outer, color, segs = 64) {
    const geo = new THREE.RingGeometry(inner, outer, segs).rotateX(-Math.PI / 2);
    return new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
      color, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
  }

  class Structure {
    constructor(scene, type, x, z, rot = 0, opts = {}) {
      const def = SR.STRUCTURES[type];
      this.kind = 'structure';
      this.id = U.nextId(opts.id);
      this.team = opts.team || 'player';
      this.alive = true;
      this.maxHp = def.hp * (this.team === 'player' && SR.research ? 1 + (SR.research.bonus.structHpMul || 0) : 1);
      this.hp = opts.hp != null ? Math.min(opts.hp, this.maxHp) : this.maxHp;
      this.maxShield = 0;
      this.shield = 0;
      this.lastHit = -99;
      this.vel = new THREE.Vector3();
      this.weapons = (def.weapons || []).map((w) => ({ def: this._boostWeapon(w), cd: Math.random() * w.cd, charge: 0 }));
      this.stance = 'aggressive';
      this.aim = null;
      this.type = type;
      this.def = def;
      this.name = def.name;
      this.scene = scene;
      this.pos = new THREE.Vector3(x, 0, z);
      this.rot = rot;
      this.radius = def.radius;
      this.progress = opts.progress != null ? opts.progress : 1;
      this.queue = opts.queue ? opts.queue.slice() : []; // hull types (shipyard)
      this.qProgress = opts.qProgress || 0;
      this.rally = opts.rally ? new THREE.Vector3(opts.rally[0], 0, opts.rally[1]) : null;
      this.link = opts.link != null ? opts.link : null; // jump gate partner

      this.root = new THREE.Group();
      this.root.position.set(x, -1, z);
      this.root.rotation.y = rot;
      scene.add(this.root);

      // Pirate outposts fly their clan's colours (picked from their position).
      this.clan = type === 'outpost' && this.team === 'pirate' ? SR.skins.clanAt(x, z) : null;
      // Hives belong to a monster strain the same way.
      this.strain = type === 'hive' ? SR.skins.strainAt(x, z) : null;
      // Neutral stations belong to a trade guild; derelicts keep their old owner's paint.
      this.livery = type === 'station' ? SR.skins.guildAt(x, z) : type === 'derelict' ? SR.skins.wreckAt(x, z)
        : type === 'ruins' ? SR.skins.civAt(x, z) : null;
      // Your own structures wear your base paint (the same schemes as your ships).
      this.skin = this.team === 'player' ? SR.skins.valid(opts.skin || S.baseSkin || 'default') : null;
      this._buildModel();
      // Construction hologram: full-size wireframe-ish ghost while the real
      // model "prints" upward from the deck.
      this.holo = SR.perf.bake(SR.buildStructure(type, HOLO()).group, null, [], `holo|${type}`);
      this.root.add(this.holo);

      const mine = this.team === 'player';
      this.ring = ringMesh(this.radius * 1.08, this.radius * 1.08 + 0.5, mine ? new THREE.Color(0.12, 0.62, 0.5) : new THREE.Color(0.45, 0.07, 0.04), 72);
      this.ring.position.y = 0.6;
      this.ring.visible = false;
      this.root.add(this.ring);
      this.hoverRing = ringMesh(this.radius * 1.08, this.radius * 1.08 + 0.5, mine ? new THREE.Color(0.06, 0.22, 0.22) : new THREE.Color(0.3, 0.05, 0.04), 72);
      this.hoverRing.position.y = 0.6;
      this.hoverRing.visible = false;
      this.root.add(this.hoverRing);

      // Build-range ring, only shown while placing structures.
      this.rangeRing = ringMesh(def.buildRadius - 0.8, def.buildRadius, new THREE.Color(0.03, 0.14, 0.17), 128);
      this.rangeRing.position.set(x, 0.05, z);
      this.rangeRing.visible = false;
      scene.add(this.rangeRing);

      this.shipHolo = null;
      this._applyProgress();
    }

    _buildModel() {
      const real = SR.buildStructure(this.type, null, { skin: this.clan || this.strain || this.livery, paint: this.skin });
      this.model = real.group;
      this.anim = real.anim;
      // Fake states so state-driven parts (busy cranes, linked gate, ruins) show up as moving.
      SR.perf.bake(this.model, this.anim, [{ queue: [1], built: true, link: 1, prog: 0.5, looted: false, progress: 1 }, null], `st|${this.type}`);
      this.root.add(this.model);
    }

    // Repaint one of your structures.
    setSkin(id) {
      id = SR.skins.valid(id);
      if (this.team !== 'player' || id === this.skin) return;
      this.skin = id;
      this.root.remove(this.model);
      this._buildModel();
      this._applyProgress();
      SR.combat.flash(this.pos, this.radius * 2.5, new THREE.Color(0.6, 1.4, 2.4), 0.4);
    }

    // Obstacle interface used by ship separation.
    get x() { return this.pos.x; }
    get z() { return this.pos.z; }
    get r() { return this.radius; }

    _boostWeapon(w) {
      const k = this.team === 'player' && SR.research ? 1 + (SR.research.bonus.turretDmgMul || 0) : 1;
      return Object.assign({}, w, { dmg: w.dmg * k });
    }

    // Research changed: refresh hull and guns, keeping damage proportional.
    applyBonus() {
      const k = this.hp / this.maxHp;
      this.maxHp = this.def.hp * (1 + (SR.research.bonus.structHpMul || 0));
      this.hp = this.maxHp * k;
      this.weapons = (this.def.weapons || []).map((w, i) => ({ def: this._boostWeapon(w), cd: this.weapons[i] ? this.weapons[i].cd : 0, charge: 0 }));
    }

    get built() { return this.progress >= 1; }
    get facing() { return this.rot; }
    get selected() { return this.ring.visible; }
    set selected(v) { this.ring.visible = v; }

    worldPoint(local, out = new THREE.Vector3()) {
      const c = Math.cos(this.rot), s = Math.sin(this.rot);
      return out.set(this.pos.x + local[0] * c + local[2] * s, 0, this.pos.z - local[0] * s + local[2] * c);
    }

    _applyProgress() {
      const p = U.clamp(this.progress, 0, 1);
      this.holo.visible = p < 1;
      this.model.scale.set(1, Math.max(0.02, p), 1);
      this.model.visible = p > 0.01;
    }

    update(dt, t, pf) {
      if (!this.built) {
        this.progress = Math.min(1, this.progress + (dt / this.def.buildTime) * Math.max(0.25, pf));
        this._applyProgress();
        if (this.built) {
          SR.structures.recomputePower();
          SR.hud.radio(`${this.def.name} online.`);
          if (SR.audio && this.team === 'player') SR.audio.ui('built');
        }
        return;
      }
      if (this.anim) this.anim(dt * (pf < 1 ? 0.3 : 1), t, this);
      if (this.def.exit) this._produce(dt, t, pf);
    }

    // ---------- shipyard ----------
    // Queue entries are design snapshots: { hull, modules, name, cost, time }.
    enqueue(design) {
      if (typeof design === 'string') design = SR.designs.stockFor(design);
      if (!design) return false;
      const spec = SR.shipSpec(design.hull, design.modules);
      if (this.queue.length >= 6) { SR.hud.radio('Production queue full.'); return false; }
      if (!SR.designs.buildable(design)) { SR.hud.radio('That design uses tech you have not unlocked.'); return false; }
      if (!SR.econ.spend(spec.cost)) return false;
      this.queue.push({ hull: design.hull, modules: spec.modules.slice(), name: design.name, cost: spec.cost, time: spec.buildTime, skin: design.skin || 'default' });
      return true;
    }

    cancelLast() {
      if (!this.queue.length) return;
      const q = this.queue.pop();
      SR.econ.earn(q.cost); // full refund
      if (!this.queue.length) { this.qProgress = 0; this._clearShipHolo(); }
    }

    _clearShipHolo() {
      if (this.shipHolo) { this.root.remove(this.shipHolo); this.shipHolo = null; this.shipHoloType = null; }
    }

    _produce(dt, t, pf) {
      if (!this.queue.length) return;
      const q = this.queue[0];
      const type = q.hull;
      if (this.shipHoloType !== type) {
        this._clearShipHolo();
        const m = SR.buildHull(type);
        m.traverse((o) => { if (o.isMesh) o.material = HOLO(); if (o.isSprite) o.visible = false; });
        SR.perf.bake(m, null, [], `yardholo|${type}`);
        m.position.set(0, 2, 0);
        this.shipHolo = m;
        this.shipHoloType = type;
        this.root.add(m);
      }
      this.qProgress += (dt / q.time) * Math.max(0.25, pf);
      const p = Math.min(1, this.qProgress);
      this.shipHolo.scale.set(1, Math.max(0.05, p), 1);
      if (this.qProgress < 1) return;

      this.queue.shift();
      this.qProgress = 0;
      this._clearShipHolo();
      const exit = this.worldPoint([0, 0, 14]);
      const ship = new SR.Ship(this.scene, type, exit.x, exit.z, this.rot, { team: this.team, modules: q.modules, name: q.name, skin: q.skin });
      SR.combat.warpIn(ship);
      S.ships.push(ship);
      // Harvesters head straight for ore; everything else goes to the rally point.
      const rally = this.rally || this.worldPoint(this.def.exit);
      if (!ship.harv) SR.ai.moveTo(ship, rally.x, rally.z, this.rot);
      SR.hud.radio(`${q.name} ready.`);
    }

    sell() {
      if (this.team !== 'player') return false;
      if (this.type === 'hub' && S.structures.filter((s) => s.type === 'hub' && s.team === 'player').length <= 1) {
        SR.hud.radio('Cannot sell the last Command Hub.');
        return false;
      }
      const refund = Math.round(this.def.cost * 0.5 * this.progress * (this.hp / this.maxHp))
        + this.queue.reduce((a, q) => a + q.cost, 0);
      SR.econ.earn(refund);
      SR.hud.floatText(this.pos, `+${refund}`, 'credit');
      this.dispose();
      SR.hud.radio(`${this.def.name} decommissioned.`);
      return true;
    }

    dispose() {
      this.alive = false;
      this.scene.remove(this.root);
      this.scene.remove(this.rangeRing);
      const i = S.structures.indexOf(this);
      if (i >= 0) S.structures.splice(i, 1);
      S.selected.delete(this);
      SR.structures.recomputePower();
    }
  }

  SR.Structure = Structure;

  SR.structures = {
    add(type, x, z, rot, opts) {
      const s = new Structure(S.scene, type, x, z, rot, opts);
      S.structures.push(s);
      this.recomputePower();
      return s;
    },

    recomputePower() {
      let prod = 0, use = 0;
      for (const s of S.structures) {
        if (!s.built || s.team !== 'player') continue;
        if (s.def.power > 0) prod += Math.round(s.def.power * (1 + ((SR.research && SR.research.bonus.powerMul) || 0)));
        else use -= s.def.power;
      }
      const was = S.power.factor;
      S.power.prod = prod;
      S.power.use = use;
      S.power.factor = use > 0 ? Math.min(1, prod / use) : 1;
      if (was >= 1 && S.power.factor < 1 && SR.hud) SR.hud.radio('Warning: low power. Production slowed.');
    },

    update(dt, t) {
      const pf = S.power.factor;
      SR.setPowerGlow(pf, t);
      for (const s of S.structures.slice()) s.update(dt, t, pf);
    },

    showRanges(v) {
      for (const s of S.structures) s.rangeRing.visible = v && s.built && s.team === 'player';
    },

    nearestDropoff(x, z) {
      let best = null, bd = Infinity;
      for (const s of S.structures) {
        if (!s.built || !s.def.dropoff || (s.team !== 'player' && s.team !== 'neutral')) continue;
        const d = Math.hypot(s.pos.x - x, s.pos.z - z);
        if (d < bd) { bd = d; best = s; }
      }
      return best;
    },

    // Free placement: inside someone's build radius, clear of other things.
    canPlace(type, x, z, opts = {}) {
      const def = SR.STRUCTURES[type];
      let inRange = !!opts.ignoreRange;
      for (const s of S.structures) {
        const d = Math.hypot(s.pos.x - x, s.pos.z - z);
        if (s.built && s.team === 'player' && d <= s.def.buildRadius) inRange = true;
        if (d < s.radius + def.radius + 3) return { ok: false, reason: 'Blocked by structure' };
      }
      if (!inRange) return { ok: false, reason: 'Out of build range' };
      for (const r of SR.world.rocks) {
        if (Math.hypot(r.x - x, r.z - z) < r.size + def.radius) return { ok: false, reason: 'Blocked by asteroid' };
      }
      for (const sh of S.ships) {
        if (sh === opts.ignore || sh.team === 'player') continue;
        if (Math.hypot(sh.pos.x - x, sh.pos.z - z) < sh.radius + def.radius) return { ok: false, reason: 'Hostiles in the way' };
      }
      for (const n of SR.ore.nodes) {
        if (Math.hypot(n.x - x, n.z - z) < 6 + def.radius) return { ok: false, reason: 'Blocked by ore' };
      }
      return { ok: true };
    },
  };
})();
