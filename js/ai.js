// Unit AI: turns a ship's command (move / attack / attack-move / patrol /
// escort / idle) and stance into movement orders and a preferred target.
// Also the "directors" that run pirate raids and monster behaviour.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;
  const C = () => SR.combat;
  const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const TICK = 0.25;

  // ---------- command helpers (used by controls, shipyard, directors) ----------
  const AI = {
    moveTo(ship, x, z, face, queue) {
      if (!queue || ship.cmd.type !== 'move') ship.cmd = { type: 'move' };
      ship.target = null;
      // Take a jump gate shortcut when one is clearly faster.
      const last = queue && ship.orders.length ? ship.orders[ship.orders.length - 1] : ship.pos;
      const hop = ship.team === 'player' && SR.gates ? SR.gates.route(last.x, last.z, x, z) : null;
      if (hop) {
        ship.orderMove(hop.a.pos.x, hop.a.pos.z, null, queue);
        ship.orders[ship.orders.length - 1].gate = hop.b.id;
        ship.orderMove(x, z, face, true);
        return;
      }
      ship.orderMove(x, z, face, queue);
    },
    attack(ship, target) {
      ship.cmd = { type: 'attack', target };
      ship.target = target;
      ship.run = null;
    },
    attackMove(ship, x, z) {
      ship.cmd = { type: 'amove', points: [[x, z]], i: 0 };
      ship.target = null;
    },
    patrol(ship, x, z, queue) {
      if (queue && ship.cmd.type === 'patrol') ship.cmd.points.push([x, z]);
      else ship.cmd = { type: 'patrol', points: [[ship.pos.x, ship.pos.z], [x, z]], i: 1 };
      ship.target = null;
    },
    escort(ship, target) {
      const off = [ship.pos.x - target.pos.x, ship.pos.z - target.pos.z];
      const L = Math.hypot(off[0], off[1]) || 1;
      const r = target.radius + ship.radius + 8;
      ship.cmd = { type: 'escort', target, off: [(off[0] / L) * r, (off[1] / L) * r] };
      ship.target = null;
    },
    idle(ship) {
      ship.cmd = { type: 'idle', anchor: [ship.pos.x, ship.pos.z] };
      ship.target = null;
    },
  };

  // Move into weapon range of a target and point the guns at it.
  function engage(u, t) {
    const d = dist(u.pos, t.pos) - t.radius;
    const dx = t.pos.x - u.pos.x, dz = t.pos.z - u.pos.z, L = Math.hypot(dx, dz) || 1;
    u.target = t;
    if (u.def.dogfight) {
      // Attack runs: dive through, overshoot, swing round, repeat.
      if (!u.run || dist(u.pos, { x: u.run[0], z: u.run[1] }) < 6 || d > 70) {
        const side = (Math.random() - 0.5) * 2;
        const over = 18 + Math.random() * 12;
        u.run = [t.pos.x + (dx / L) * over + (-dz / L) * side * 10, t.pos.z + (dz / L) * over + (dx / L) * side * 10];
      }
      if (!u.orders.length || u.orders[0].x !== u.run[0]) u.orderMove(u.run[0], u.run[1], null, false);
      return;
    }
    const want = Math.max(u.def.engage, t.radius + u.radius + 2);
    if (d > want) {
      // Close to a standoff point on our side of the target.
      const k = (L - want * 0.9 - t.radius) / L;
      const x = u.pos.x + dx * k, z = u.pos.z + dz * k;
      const o = u.orders[0];
      if (!o || Math.hypot(o.x - x, o.z - z) > 6) u.orderMove(x, z, Math.atan2(dx, dz), false);
    } else {
      u.orders = [];
      // Fixed forward guns (rail, lance, bite) want the nose on target.
      u.face = Math.atan2(dx, dz);
    }
  }

  function goTo(u, x, z, face) {
    const o = u.orders[0];
    if (!o || Math.hypot(o.x - x, o.z - z) > 4) u.orderMove(x, z, face, false);
  }

  // Who's worth shooting: someone who just hit us, else the nearest hostile in range.
  function acquire(u, range, from) {
    const la = u.lastAttacker;
    if (la && la.alive && S.time - u.lastHit < 6 && dist(la.pos, from || u.pos) < range * 1.3) return la;
    return C().nearestHostile(u, range, from || u.pos);
  }

  function think(u) {
    const cmd = u.cmd;
    const def = u.def;
    if (u.harv || u.helm) return;
    const armed = u.weapons.length > 0;
    const passive = u.stance === 'hold';

    switch (cmd.type) {
      case 'move':
        // Plain move: guns fire at whatever's in reach, but we don't divert.
        if (!u.orders.length) AI.idle(u);
        u.target = null;
        return;

      case 'attack': {
        const t = cmd.target;
        if (!t || !t.alive) { AI.idle(u); return; }
        engage(u, t);
        return;
      }

      case 'amove':
      case 'patrol': {
        if (armed && !passive) {
          const t = u.target && u.target.alive && dist(u.target.pos, u.pos) < def.sensor * 1.4 ? u.target : acquire(u, def.sensor);
          if (t) { engage(u, t); return; }
        }
        u.target = null;
        const p = cmd.points[cmd.i];
        if (dist(u.pos, { x: p[0], z: p[1] }) < Math.max(6, u.radius * 1.5)) {
          if (cmd.type === 'patrol') cmd.i = (cmd.i + 1) % cmd.points.length;
          else if (++cmd.i >= cmd.points.length) {
            if (u.raider) { retargetRaider(u); return; }
            AI.idle(u);
            return;
          }
        }
        const q = cmd.points[cmd.i];
        goTo(u, q[0], q[1], null);
        return;
      }

      case 'escort': {
        const e = cmd.target;
        if (!e || !e.alive) { AI.idle(u); return; }
        if (armed && !passive) {
          // Defend the escortee: anything hostile near it is fair game.
          const t = (e.lastAttacker && e.lastAttacker.alive && S.time - e.lastHit < 5 && e.lastAttacker)
            || C().nearestHostile(u, def.range + 20, e.pos);
          if (t && dist(t.pos, e.pos) < def.range + 60) { engage(u, t); return; }
        }
        u.target = null;
        const x = e.pos.x + cmd.off[0], z = e.pos.z + cmd.off[1];
        if (dist(u.pos, { x, z }) > 6) goTo(u, x, z, e.facing);
        else if (!u.orders.length) u.face = e.facing;
        return;
      }

      case 'territory': {
        // Monsters: defend a zone, wander inside it.
        const home = { x: cmd.x, z: cmd.z };
        const t = C().nearestHostile(u, def.sensor, u.pos, (o) => dist(o.pos, home) < cmd.r);
        if (t) { engage(u, t); return; }
        u.target = null;
        if (dist(u.pos, home) > cmd.r * 1.1 || !u.orders.length) {
          if (Math.random() < 0.3 || dist(u.pos, home) > cmd.r) {
            const a = Math.random() * Math.PI * 2, r = Math.random() * cmd.r * 0.7;
            u.orderMove(home.x + Math.cos(a) * r, home.z + Math.sin(a) * r, null, false);
          }
        }
        return;
      }

      case 'roam': {
        // The leviathan drifts between far-flung points and eats whatever it meets.
        const t = u.target && u.target.alive && dist(u.target.pos, u.pos) < def.sensor * 1.5 ? u.target : acquire(u, def.sensor * 0.7);
        if (t) { engage(u, t); return; }
        u.target = null;
        if (!u.orders.length) {
          const a = Math.random() * Math.PI * 2, r = 250 + Math.random() * 550;
          u.orderMove(Math.cos(a) * r, Math.sin(a) * r, null, false);
        }
        return;
      }

      case 'idle':
      default: {
        if (!cmd.anchor) cmd.anchor = [u.pos.x, u.pos.z];
        const anchor = { x: cmd.anchor[0], z: cmd.anchor[1] };
        if (!armed || passive) { u.target = null; return; }
        if (u.stance === 'aggressive') {
          const t = u.target && u.target.alive && dist(u.target.pos, u.pos) < def.sensor * 1.5 ? u.target : acquire(u, def.sensor);
          if (t) { engage(u, t); return; }
          if (u.raider) { retargetRaider(u); return; }
        } else {
          // Defensive: fight what comes close, but don't stray from post.
          const leash = 70 + def.range;
          const t = acquire(u, def.range + 25);
          if (t && dist(t.pos, anchor) < leash) { engage(u, t); return; }
        }
        u.target = null;
        if (dist(u.pos, anchor) > 8 && (!u.orders.length || dist(u.orders[0], anchor) > 4)) u.orderMove(anchor.x, anchor.z, null, false);
      }
    }
  }

  AI.update = function (dt) {
    for (const u of S.ships) {
      if (!u.alive) continue;
      u.aiT -= dt;
      if (u.aiT > 0) continue;
      u.aiT = TICK;
      think(u);
    }
  };

  // ---------- pirates ----------
  function playerTargets() {
    return [...S.ships.filter((s) => s.team === 'player' && s.alive), ...S.structures.filter((s) => s.team === 'player' && s.alive)];
  }

  function retargetRaider(u) {
    const all = playerTargets();
    if (!all.length) { AI.idle(u); u.raider = false; return; }
    // Prefer soft targets: harvesters and outlying structures.
    all.sort((a, b) => (dist(a.pos, u.pos) - (a.harv ? 150 : 0)) - (dist(b.pos, u.pos) - (b.harv ? 150 : 0)));
    const t = all[0];
    AI.attackMove(u, t.pos.x, t.pos.z);
  }

  const RAID_COST = { fighter: 1, gunship: 2, frigate: 4, cruiser: 9 };

  const directors = {
    state: null,

    init(saved) {
      this.state = Object.assign({
        outpost: null, nextRaid: 210, raids: 0, outpostRespawn: 0,
        hive: null, swarmT: 0, leviathan: null, levRespawn: 330,
      }, saved || {});
      if (!saved) {
        this.spawnOutpost(Math.PI * 1.75);
        this.spawnHive();
      }
    },

    homePos() {
      const hub = S.structures.find((s) => s.team === 'player' && s.type === 'hub');
      return hub ? hub.pos : new THREE.Vector3();
    },

    farPoint(minR, maxR, angle) {
      const h = this.homePos();
      for (let tries = 0; tries < 30; tries++) {
        const a = angle != null && tries < 5 ? angle + (Math.random() - 0.5) * 0.4 : Math.random() * Math.PI * 2;
        const r = minR + Math.random() * (maxR - minR);
        const x = h.x + Math.cos(a) * r, z = h.z + Math.sin(a) * r;
        if (SR.world.rocks.some((k) => Math.hypot(k.x - x, k.z - z) < k.size + 30)) continue;
        if (SR.FIELDS.some((f) => Math.hypot(f.x - x, f.z - z) < f.spread * 1.6)) continue;
        return { x, z };
      }
      return { x: h.x + minR, z: h.z };
    },

    spawnOutpost(angle) {
      const p = this.farPoint(780, 950, angle);
      const o = SR.structures.add('outpost', p.x, p.z, Math.random() * 6, { team: 'pirate' });
      this.state.outpost = o.id;
      for (let i = 0; i < 2; i++) {
        const g = new SR.Ship(S.scene, 'gunship', p.x + 35 * (i ? 1 : -1), p.z + 30, 0, { team: 'pirate', skin: SR.skins.clanAt(p.x, p.z) });
        S.ships.push(g);
      }
      return o;
    },

    spawnHive() {
      const f = SR.FIELDS[2];
      const h = SR.structures.add('hive', f.x + 20, f.z + 10, 0, { team: 'monster' });
      this.state.hive = h.id;
    },

    raid() {
      const o = S.structures.find((s) => s.id === this.state.outpost);
      if (!o) return;
      this.state.raids++;
      let budget = Math.min(30, 2 + this.state.raids * 2);
      const wave = [];
      while (budget > 0) {
        const opts = Object.entries(RAID_COST).filter(([t, c]) => c <= budget && (t !== 'cruiser' || this.state.raids >= 5));
        const [t, c] = opts[(Math.random() * opts.length) | 0];
        wave.push(t);
        budget -= c;
      }
      wave.forEach((type, i) => {
        const a = (i / wave.length) * Math.PI * 2;
        const s = new SR.Ship(S.scene, type, o.pos.x + Math.cos(a) * 40, o.pos.z + Math.sin(a) * 40, 0, { team: 'pirate', skin: SR.skins.clanAt(o.pos.x, o.pos.z) });
        s.raider = true;
        S.ships.push(s);
        retargetRaider(s);
      });
      SR.hud.alert(o.pos, `${SR.SKINS[SR.skins.clanAt(o.pos.x, o.pos.z)].name} raid inbound! ${wave.length} contacts.`);
    },

    update(dt) {
      const st = this.state;
      // Pirate raids on a clock that tightens over time.
      if (st.outpost && S.structures.some((s) => s.id === st.outpost)) {
        st.nextRaid -= dt;
        if (st.nextRaid <= 0) {
          this.raid();
          st.nextRaid = Math.max(90, 170 - st.raids * 8);
        }
      } else if (st.outpost || st.outpostRespawn > 0) {
        st.outpost = null;
        st.outpostRespawn -= dt;
        if (st.outpostRespawn <= 0) {
          this.spawnOutpost();
          st.nextRaid = 150;
          SR.hud.radio('Intel: pirates have established a new outpost.');
        }
      }

      // Swarmers breed at every loaded hive up to its cap.
      for (const hive of S.structures) {
        if (hive.type !== 'hive' || !hive.alive) continue;
        hive.swarmT = (hive.swarmT == null ? 4 : hive.swarmT) - dt;
        if (hive.swarmT > 0) continue;
        const mine = (s) => s.type === 'swarmer' && s.cmd && (s.cmd.hive === hive.id ||
          (s.cmd.hive == null && Math.hypot(s.cmd.x - hive.pos.x, s.cmd.z - hive.pos.z) < 60));
        const count = S.ships.filter(mine).length;
        const cap = hive.swarmCap || 8;
        hive.swarmT = count < 3 ? 6 : 22;
        if (count >= cap) continue;
        const a = Math.random() * Math.PI * 2;
        const s = new SR.Ship(S.scene, 'swarmer', hive.pos.x + Math.cos(a) * 20, hive.pos.z + Math.sin(a) * 20, a, { team: 'monster', skin: hive.strain });
        s.cmd = { type: 'territory', x: hive.pos.x, z: hive.pos.z, r: 150, hive: hive.id };
        s.sector = hive.sector;
        S.ships.push(s);
      }

      // The leviathan: one at a time, returns a while after being killed.
      const lev = S.ships.find((s) => s.id === st.leviathan);
      if (!lev) {
        st.leviathan = null;
        st.levRespawn -= dt;
        if (st.levRespawn <= 0) {
          const p = this.farPoint(650, 800);
          const l = new SR.Ship(S.scene, 'leviathan', p.x, p.z, Math.random() * 6, { team: 'monster', skin: SR.skins.strainAt(p.x, p.z) });
          l.cmd = { type: 'roam' };
          S.ships.push(l);
          st.leviathan = l.id;
          st.levRespawn = 480;
          SR.hud.alert(l.pos, 'Massive lifeform detected.');
        }
      }
    },

    onKilled(u, src) {
      const st = this.state;
      if (u.id === st.outpost) {
        st.outpost = null;
        st.outpostRespawn = 360;
        SR.hud.radio('Pirate outpost destroyed! Bounty collected.');
      }
      if (u.id === st.hive) { st.hive = null; SR.hud.radio('Hive destroyed. The swarm is broken.'); }
      if (u.id === st.leviathan) SR.hud.radio('The leviathan is dead.');
    },

    serialize() {
      const st = this.state;
      return { outpost: st.outpost, nextRaid: st.nextRaid, raids: st.raids, outpostRespawn: st.outpostRespawn,
        hive: st.hive, swarmT: st.swarmT, leviathan: st.leviathan, levRespawn: st.levRespawn };
    },
  };

  AI.retargetRaider = retargetRaider;
  SR.ai = AI;
  SR.directors = directors;
})();
