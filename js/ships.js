// Ships: movement simulation, banking, engine glow and ribbon trails.
(function () {
  'use strict';
  const U = SR.util;

  // Engine trails and glows are batched in perf.js (one draw call each for every ship).

  const ENGINE_COLORS = {
    player: new THREE.Color(0.35, 0.75, 1.6),
    pirate: new THREE.Color(1.7, 0.55, 0.2),
  };
  const RING_COLORS = {
    player: [new THREE.Color(0.12, 0.62, 0.5), new THREE.Color(0.06, 0.22, 0.22)],
    hostile: [new THREE.Color(0.45, 0.07, 0.04), new THREE.Color(0.2, 0.03, 0.02)],
  };

  class Ship {
    constructor(scene, type, x, z, heading = 0, opts = {}) {
      // Stats come from hull + modules (+ research); monsters have fixed stats.
      const def = SR.shipSpec(type, opts.modules || SR.designs.defaultModules(type));
      this.kind = 'ship';
      this.id = SR.util.nextId(opts.id);
      this.scene = scene;
      this.team = opts.team || 'player';
      this.alive = true;
      this.maxHp = def.hp;
      this.hp = opts.hp != null ? opts.hp : def.hp;
      this.maxShield = def.shield;
      this.shield = opts.shield != null ? opts.shield : def.shield;
      this.lastHit = -99;
      this.weapons = def.weapons.map((w) => ({ def: w, cd: Math.random() * w.cd, charge: 0 }));
      // Defensive by default; enemies are always aggressive.
      this.stance = opts.stance || (this.team === 'player' ? 'defensive' : 'aggressive');
      this.cmd = { type: 'idle', anchor: [x, z] };
      this.aiT = Math.random() * 0.25;
      this.type = type;
      this.def = def;
      this.name = opts.name || (this.team === 'player' && SR.designs.stockFor(type) ? SR.designs.stockFor(type).name : def.name);
      this.modules = def.modules || null;
      this.radius = def.radius;
      this.maxSpeed = def.maxSpeed;
      this.accel = def.accel;
      this.turnRate = def.turnRate;

      this.pos = new THREE.Vector3(x, 0, z);
      this.vel = new THREE.Vector3();
      this.heading = heading;
      this.angVel = 0;
      this.roll = 0;
      this.thrust = 0;
      this.orders = []; // queue of { x, z, face }
      this.face = null; // heading to settle into after arriving
      this.phase = Math.random() * 10;
      this.stuck = 0;
      if (def.harvester) this.harv = { state: 'seek', cargo: 0, node: null, dropoff: null, auto: true };

      this.root = new THREE.Group();
      // Players pick paint; pirates fly their clan's; monsters are monsters.
      let skin = opts.skin;
      if (!skin && this.team === 'pirate') {
        // No clan given (older saves, other spawns): fly the colours of the nearest outpost.
        let best = null, bd = Infinity;
        for (const o of SR.state.structures) {
          if (o.type !== 'outpost' || !o.alive) continue;
          const d = Math.hypot(o.pos.x - x, o.pos.z - z);
          if (d < bd) { bd = d; best = o; }
        }
        if (best) skin = SR.skins.clanAt(best.pos.x, best.pos.z);
      }
      if (!skin && this.team === 'monster') {
        // Strain of the nearest hive if one is close, else of where it surfaced.
        let best = null, bd = 900;
        for (const o of SR.state.structures) {
          if (o.type !== 'hive' || !o.alive) continue;
          const d = Math.hypot(o.pos.x - x, o.pos.z - z);
          if (d < bd) { bd = d; best = o; }
        }
        skin = best && best.strain ? best.strain : SR.skins.strainAt(x, z);
      }
      this.skin = this.team === 'neutral' ? 'default' : SR.skins.valid(skin || 'default');
      this.model = SR.buildHull(type, this.team, this.skin);
      this.anim = this.model.userData.anim;
      SR.perf.bake(this.model, this.anim, [this], `ship|${type}|${this.team}`, { instance: this, pool: this.skin });
      this.root.add(this.model);
      scene.add(this.root);

      // Selection + hover rings sit in the ground plane, not rolled with the hull.
      const ringGeo = new THREE.RingGeometry(this.radius * 1.15, this.radius * 1.15 + Math.max(0.25, this.radius * 0.07), 56);
      ringGeo.rotateX(-Math.PI / 2);
      const rc = RING_COLORS[this.team === 'player' ? 'player' : 'hostile'];
      this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: rc[0], blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      }));
      this.ring.position.y = -0.4;
      this.ring.visible = false;
      this.root.add(this.ring);
      this.hoverRing = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: rc[1], blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      }));
      this.hoverRing.position.y = -0.4;
      this.hoverRing.visible = false;
      this.root.add(this.hoverRing);

      // Engines: glow sprite on the model, trail in world space.
      const ENGINE_COLOR = (this.engineColor = SR.skins.engineColor(this.skin) || ENGINE_COLORS[this.team] || ENGINE_COLORS.player);
      this.engines = def.engines.map((e) => {
        const local = new THREE.Vector3(e.p[0], e.p[1], e.p[2]);
        const trail = SR.perf.trail(e.s * 0.9, ENGINE_COLOR);
        return { local, size: e.s, trail, world: new THREE.Vector3(), glow: new THREE.Vector3() };
      });

      this.sync();
    }

    // Repaint: swap the hull model for one in the new skin (keeps everything else).
    setSkin(id) {
      id = SR.skins.valid(id);
      if (id === this.skin || this.team !== 'player') return;
      this.skin = id;
      SR.perf.releaseInstances(this.model);
      this.root.remove(this.model);
      this.model = SR.buildHull(this.type, this.team, id);
      this.anim = this.model.userData.anim;
      SR.perf.bake(this.model, this.anim, [this], `ship|${this.type}|${this.team}`, { instance: this, pool: id });
      this.root.add(this.model);
      this.engineColor = SR.skins.engineColor(id) || ENGINE_COLORS.player;
      for (const e of this.engines) e.trail.color = this.engineColor;
      if (SR.combat) SR.combat.warpIn(this); // a quick flash so the repaint reads
      this.sync(SR.state.time);
    }

    // Re-derive stats (after research), keeping current damage proportional.
    applySpec() {
      if (!this.modules) return;
      const hpK = this.hp / this.maxHp, shK = this.maxShield ? this.shield / this.maxShield : 1;
      const def = SR.shipSpec(this.type, this.modules);
      this.def = def;
      this.maxHp = def.hp; this.hp = def.hp * hpK;
      this.maxShield = def.shield; this.shield = def.shield * shK;
      this.maxSpeed = def.maxSpeed; this.accel = def.accel; this.turnRate = def.turnRate;
      const old = this.weapons;
      this.weapons = def.weapons.map((w, i) => ({ def: w, cd: old[i] ? old[i].cd : 0, charge: 0 }));
    }

    get selected() { return this.ring.visible; }
    set selected(v) { this.ring.visible = v; }

    orderMove(x, z, face, queue) {
      const o = { x, z, face };
      if (queue) this.orders.push(o);
      else this.orders = [o];
    }

    stop() {
      this.orders = [];
      this.face = null;
      if (this.harv) { this.harv.auto = false; this.harv.state = 'idle'; }
      this.cmd = { type: 'idle', anchor: [this.pos.x, this.pos.z] };
    }

    // Heading used by weapons and AI (structures use .rot).
    get facing() { return this.heading; }
    get isHostileTo() { return (o) => o.team !== this.team; }

    dispose() {
      this.alive = false;
      this.scene.remove(this.root);
      for (const e of this.engines) e.trail.dispose();
      SR.perf.releaseInstances(this.model);
      if (this.beam) this.scene.remove(this.beam.line, this.beam.spark);
    }

    update(dt, time) {
      // A zero-length frame would make thrust 0/0 = NaN, which then sticks forever
      // (and NaN trail colours turn into black blocks once bloom spreads them).
      if (!(dt > 0)) return;
      if (this.def.regen && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * this.def.regen * dt);
      this.accel = this.def.accel; this.turnRate = this.def.turnRate;
      if (this.harv) SR.harvest.update(this, dt, time);
      const o = this.orders[0];
      const desired = new THREE.Vector3();
      let wantHeading = this.face != null ? this.face : this.heading;

      if (this.helm) {
        // Manual control: throttle along the nose, A/D yaw at full turn rate.
        wantHeading = this.heading + this.helm.turn;
        desired.set(Math.sin(this.heading), 0, Math.cos(this.heading)).multiplyScalar(this.helm.throttle * this.maxSpeed);
        this.face = null;
      } else if (o) {
        const dx = o.x - this.pos.x, dz = o.z - this.pos.z;
        const d = Math.hypot(dx, dz);
        const final = this.orders.length === 1;
        const arriveR = final ? 0.4 : this.radius * 1.5;
        // Crowded slots: if we're close and pinned by neighbours for a moment, call it arrived.
        this.stuck = final && d < this.radius * 2.5 && this.vel.length() < 2 ? this.stuck + dt : 0;
        if ((d < arriveR && (!final || this.vel.length() < 1.5)) || this.stuck > 1.2) {
          this.stuck = 0;
          this.orders.shift();
          if (o.gate != null) SR.gates.jump(this, o.gate);
          if (final) this.face = o.face != null ? o.face : this.heading;
        } else {
          wantHeading = Math.atan2(dx, dz);
          const align = Math.cos(U.angleDiff(wantHeading, this.heading));
          // Brake in time to stop on the spot; don't slow down for intermediate waypoints.
          let speed = final ? Math.min(this.maxSpeed, Math.sqrt(2 * this.accel * 0.85 * d)) : this.maxSpeed;
          // Big ships turn before they burn.
          speed *= U.clamp((align + 0.1) / 1.0, 0.12, 1);
          desired.set(dx / d, 0, dz / d).multiplyScalar(speed);
          this.face = null;
        }
      }

      // Velocity chases the desired velocity under an acceleration limit.
      const dv = desired.clone().sub(this.vel);
      const maxDv = this.accel * dt;
      const dvLen = dv.length();
      if (dvLen > maxDv) dv.multiplyScalar(maxDv / dvLen);
      this.vel.add(dv);
      this.pos.addScaledVector(this.vel, dt);

      // Turn toward heading goal with a turn-rate limit.
      const diff = U.angleDiff(wantHeading, this.heading);
      const step = U.clamp(diff, -this.turnRate * dt, this.turnRate * dt);
      this.heading += step;
      this.angVel = U.damp(this.angVel, step / Math.max(dt, 1e-4), 6, dt);

      // Engine output: how hard we're pushing along our nose.
      const fwdX = Math.sin(this.heading), fwdZ = Math.cos(this.heading);
      const push = dvLen > 1e-4 && maxDv > 0 ? U.clamp((dv.x * fwdX + dv.z * fwdZ) / maxDv, 0, 1) : 0;
      const cruise = this.vel.length() / this.maxSpeed;
      this.thrust = U.damp(this.thrust, Math.max(push, cruise * 0.6, 0.12), 5, dt);
      if (!Number.isFinite(this.thrust)) this.thrust = 0;

      // Bank into turns.
      const bankTarget = U.clamp(-this.angVel * 0.45 * (0.3 + cruise), -0.7, 0.7);
      this.roll = U.damp(this.roll, bankTarget, 4, dt);

      this.sync(time);
    }

    sync(time = 0) {
      this.root.position.set(this.pos.x, 0, this.pos.z);
      this.root.rotation.y = this.heading;
      this.model.rotation.z = this.roll;
      this.model.position.y = Math.sin(time * 0.9 + this.phase) * 0.12 * Math.sqrt(this.radius);
      if (this.anim) this.anim(1 / 60, time, this);
      this.root.updateMatrixWorld(true); // fresh this frame: instancing and trails read it
      for (const e of this.engines) {
        if (this.root.visible) {
          const s = e.size * (2.6 + this.thrust * 3.4) * (0.94 + 0.06 * Math.sin(time * 40 + this.phase));
          this.model.localToWorld(e.glow.copy(e.local));
          SR.perf.glows.add(e.glow, s, this.engineColor, 0.7 + this.thrust * 1.4);
        }
        e.world.copy(e.local).setZ(e.local.z - e.size * 0.5);
        this.model.localToWorld(e.world);
        e.trail.update(e.world, time, 0.25 + this.thrust * 0.9);
      }
    }
  }

  // Soft push-apart so formations don't stack, plus static obstacles.
  function separate(ships, obstacles, dt) {
    const n = ships.length;
    for (let i = 0; i < n; i++) {
      const a = ships[i];
      for (let j = i + 1; j < n; j++) {
        const b = ships[j];
        const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z;
        const min = (a.radius + b.radius) * 0.95;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * Math.min(1, 3 * dt);
        const wa = b.radius / (a.radius + b.radius); // smaller ships get shoved more
        const nx = dx / d, nz = dz / d;
        a.pos.x -= nx * push * wa; a.pos.z -= nz * push * wa;
        b.pos.x += nx * push * (1 - wa); b.pos.z += nz * push * (1 - wa);
      }
      for (const o of obstacles) {
        if (o.def && o.def.passable) continue; // ships fly through gates
        const dx = a.pos.x - o.x, dz = a.pos.z - o.z;
        const min = o.r + a.radius;
        const d2 = dx * dx + dz * dz;
        if (d2 >= min * min || d2 < 1e-6) continue;
        const d = Math.sqrt(d2);
        const push = (min - d) * Math.min(1, 4 * dt);
        a.pos.x += (dx / d) * push; a.pos.z += (dz / d) * push;
      }
    }
  }

  SR.Ship = Ship;
  SR.separateShips = separate;
})();
