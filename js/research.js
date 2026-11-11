// Research and salvage. Research Labs work through one project at a time
// (more labs = faster). Some tech can't be researched at all, only recovered:
// from derelicts, destroyed pirate outposts, monster remains, or by decoding
// ancient ruins deep in space.
(function () {
  'use strict';
  const S = SR.state;

  const STARTING_MODULES = ['laser', 'cannon', 'heavycannon', 'rail', 'missile', 'lance', 'plating', 'shieldboost', 'thruster', 'vector', 'sensors', 'cargo'];
  const STARTING_HULLS = ['fighter', 'gunship', 'frigate', 'cruiser', 'harvester', 'pioneer'];

  // tier = column in the tree. salvage: can't be researched, only recovered.
  const TECHS = {
    alloys: { name: 'Advanced Alloys', tier: 1, cost: 800, time: 45, bonus: { hpMul: 0.1 }, desc: '+10% hull on every ship.' },
    shields2: { name: 'Shield Harmonics', tier: 1, cost: 1000, time: 50, bonus: { shieldMul: 0.15 }, modules: ['capacitor'], desc: '+15% shields. Unlocks Shield Capacitor.' },
    propulsion: { name: 'Plasma Propulsion', tier: 1, cost: 900, time: 45, bonus: { speedMul: 0.05 }, modules: ['afterburner'], desc: '+5% speed. Unlocks Afterburner.' },
    targeting: { name: 'Fire Control', tier: 1, cost: 1100, time: 55, modules: ['targeting'], desc: 'Unlocks Targeting Computer.' },
    mining2: { name: 'Deep-Core Mining', tier: 1, cost: 700, time: 40, bonus: { mineMul: 0.2 }, modules: ['mining'], desc: '+20% mining and refining. Unlocks Mining Laser Mk2.' },
    sensors2: { name: 'Long-Range Sensors', tier: 1, cost: 900, time: 45, bonus: { visionMul: 0.25 }, desc: '+25% sensor range for ships and structures.' },

    reactive: { name: 'Reactive Armor', tier: 2, cost: 1200, time: 60, req: ['alloys'], modules: ['reactive'], desc: 'Unlocks Reactive Armor (-15% hull damage).' },
    ballistics: { name: 'Mass-Driver Ballistics', tier: 2, cost: 1600, time: 70, req: ['targeting'], bonus: { projDmgMul: 0.15, projSpeedMul: 0.15 }, desc: '+15% projectile damage and velocity.' },
    fortify: { name: 'Fortified Structures', tier: 2, cost: 1400, time: 60, req: ['alloys'], bonus: { structHpMul: 0.4, turretDmgMul: 0.2 }, desc: '+40% structure hull, +20% turret damage.' },
    fusion2: { name: 'Hot Fusion', tier: 2, cost: 1500, time: 60, req: ['propulsion'], bonus: { powerMul: 0.3 }, desc: '+30% power from reactors and solar.' },
    nanorepair: { name: 'Nanite Repair', tier: 3, cost: 2000, time: 80, req: ['reactive'], modules: ['repair'], desc: 'Unlocks Repair Drones.' },
    lance2: { name: 'Lance Focusing', tier: 3, cost: 2400, time: 90, req: ['ballistics'], bonus: { lanceChargeMul: 0.3, lanceDmgMul: 0.25 }, desc: 'Lances charge 30% faster, hit 25% harder.' },
    automation: { name: 'Shipyard Automation', tier: 3, cost: 2000, time: 80, req: ['fusion2'], bonus: { buildTimeMul: 0.25 }, desc: 'Ships build 25% faster.' },

    // Salvage-only.
    ion: { name: 'Ion Disruptor', tier: 4, salvage: 'derelict', modules: ['ion'], desc: 'Recovered from derelicts.' },
    torpedo: { name: 'Plasma Torpedo', tier: 4, salvage: 'derelict', modules: ['torpedo'], desc: 'Recovered from derelicts.' },
    corsair: { name: 'Corsair Hull', tier: 4, salvage: 'pirate', hulls: ['corsair'], desc: 'Recovered from a destroyed pirate outpost.' },
    bio: { name: 'Bio-Carapace', tier: 4, salvage: 'monster', modules: ['carapace'], desc: 'Grown from leviathan or hive remains.' },
    precursor: { name: 'Precursor Warden', tier: 4, salvage: 'ruins', hulls: ['warden'], modules: ['phaselance'], desc: 'Decoded from ancient ruins.' },
  };

  // Derelicts can also turn up research-tree tech, saving you the work.
  const DERELICT_POOL = ['ion', 'torpedo', 'reactive', 'nanorepair', 'shields2', 'alloys', 'targeting', 'ballistics'];

  const R = {
    done: new Set(),
    current: null, // { id, progress }
    bonus: {},
    modules: new Set(STARTING_MODULES),
    hulls: new Set(STARTING_HULLS),

    init(saved) {
      this.done = new Set(saved && saved.done || []);
      this.current = saved && saved.current ? Object.assign({}, saved.current) : null;
      this.recompute(true);
    },

    recompute(silent) {
      this.bonus = {};
      this.modules = new Set(STARTING_MODULES);
      this.hulls = new Set(STARTING_HULLS);
      for (const id of this.done) {
        const t = TECHS[id];
        if (!t) continue;
        for (const [k, v] of Object.entries(t.bonus || {})) this.bonus[k] = (this.bonus[k] || 0) + v;
        (t.modules || []).forEach((m) => this.modules.add(m));
        (t.hulls || []).forEach((h) => this.hulls.add(h));
      }
      if (silent) return;
      // Existing ships and structures pick up new bonuses immediately.
      for (const s of S.ships) if (s.team === 'player' && s.applySpec) s.applySpec();
      for (const s of S.structures) if (s.team === 'player' && s.applyBonus) s.applyBonus();
      SR.structures.recomputePower();
      if (SR.hud) SR.hud.updateSelection();
    },

    moduleUnlocked(m) { return this.modules.has(m); },
    hullUnlocked(h) { return this.hulls.has(h); },
    state(id) {
      const t = TECHS[id];
      if (this.done.has(id)) return 'done';
      if (this.current && this.current.id === id) return 'active';
      if (t.salvage) return 'salvage';
      if ((t.req || []).every((r) => this.done.has(r))) return 'available';
      return 'locked';
    },
    labs() { return S.structures.filter((s) => s.type === 'lab' && s.team === 'player' && s.built && s.alive).length; },

    start(id) {
      const t = TECHS[id];
      if (this.state(id) !== 'available') return false;
      if (!this.labs()) { SR.hud.radio('Build a Research Lab first.'); return false; }
      if (this.current) { SR.hud.radio('Already researching. Cancel the current project first.'); return false; }
      if (!SR.econ.spend(t.cost)) return false;
      this.current = { id, progress: 0 };
      SR.hud.radio(`Research started: ${t.name}.`);
      return true;
    },

    cancel() {
      if (!this.current) return;
      const t = TECHS[this.current.id];
      SR.econ.earn(Math.round(t.cost * (1 - this.current.progress * 0.5)));
      this.current = null;
    },

    complete(id, how) {
      if (this.done.has(id)) return false;
      this.done.add(id);
      if (this.current && this.current.id === id) this.current = null;
      this.recompute();
      const t = TECHS[id];
      SR.hud.radio(how ? `${how}: ${t.name} unlocked!` : `Research complete: ${t.name}.`);
      if (SR.audio) SR.audio.ui('research');
      if (SR.techUI) SR.techUI.refresh();
      return true;
    },

    update(dt) {
      if (!this.current) return;
      const labs = this.labs();
      if (!labs) return;
      const t = TECHS[this.current.id];
      const speed = Math.pow(labs, 0.6) * Math.max(0.25, S.power.factor);
      this.current.progress += (dt / t.time) * speed;
      if (this.current.progress >= 1) this.complete(this.current.id);
    },

    serialize() { return { done: [...this.done], current: this.current }; },
  };

  // ---------- salvage ----------
  SR.salvage = {
    onDerelict(st) {
      const left = DERELICT_POOL.filter((id) => !R.done.has(id) && !(R.current && R.current.id === id));
      // About half of wrecks hold usable data; the rest are just scrap.
      if (!left.length || Math.random() > 0.55) return;
      R.complete(left[(Math.random() * left.length) | 0], 'Salvage data recovered');
    },
    onKill(u, src) {
      if (!src || src.team !== 'player') return;
      if (u.type === 'outpost' && Math.random() < 0.6) R.complete('corsair', 'Pirate schematics captured');
      if ((u.type === 'leviathan' || u.type === 'hive')) R.complete('bio', 'Bio-samples analysed');
    },
  };

  // Ancient ruins: park a ship nearby for a while to decode them.
  const DECODE_TIME = 25;
  SR.ruins = {
    update(dt) {
      for (const st of S.structures) {
        if (st.type !== 'ruins' || st.looted) continue;
        const near = S.ships.some((s) => s.team === 'player' && s.alive && Math.hypot(s.pos.x - st.pos.x, s.pos.z - st.pos.z) < 60 + st.radius);
        if (!near) continue;
        const before = st.prog || 0;
        st.prog = before + dt / DECODE_TIME;
        if (before === 0) SR.hud.alert(st.pos, 'Decoding ancient ruins… keep a ship nearby.');
        if (Math.floor(before * 4) !== Math.floor(st.prog * 4) && st.prog < 1) SR.hud.floatText(st.pos, `${Math.floor(st.prog * 100)}%`, '');
        if (st.prog >= 1) {
          st.looted = true;
          if (!R.complete('precursor', 'Ruins decoded')) {
            // Already have it: the ruins give up something else useful.
            const left = Object.keys(TECHS).filter((id) => !R.done.has(id) && !TECHS[id].salvage);
            if (left.length) R.complete(left[(Math.random() * left.length) | 0], 'Ruins decoded');
            else { SR.econ.earn(5000); SR.hud.floatText(st.pos, '+5000', 'credit'); }
          }
        }
      }
    },
  };

  SR.TECHS = TECHS;
  SR.research = R;
})();
