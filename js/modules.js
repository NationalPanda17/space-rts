// Ship customisation: hulls have slots, slots take modules, and a ship's
// stats ("spec") are its hull plus modules plus research bonuses.
// A design = { id, name, hull, modules: [moduleId | null per slot] }.
(function () {
  'use strict';
  const S = SR.state;
  const PI = Math.PI;

  // ---------- modules ----------
  // size: S < M < L (a slot takes its size or smaller). fixedOnly weapons need a
  // forward (fixed) slot; `fixedArc` is their firing cone there.
  const MODULES = {
    // Weapons
    laser: { name: 'Pulse Laser', cat: 'weapon', size: 'S', cost: 40, time: 1, fixedArc: 0.35,
      weapon: { type: 'laser', range: 40, dmg: 6, cd: 0.45 }, desc: 'Fast, short-ranged, hitscan.' },
    cannon: { name: 'Autocannon', cat: 'weapon', size: 'S', cost: 80, time: 1, fixedArc: 0.3,
      weapon: { type: 'cannon', range: 62, dmg: 14, cd: 1.1, speed: 150 }, desc: 'Reliable all-rounder.' },
    heavycannon: { name: 'Heavy Cannon', cat: 'weapon', size: 'M', cost: 160, time: 2, fixedArc: 0.3,
      weapon: { type: 'cannon', range: 84, dmg: 25, cd: 1.5, speed: 170 }, desc: 'Longer reach, harder hits.' },
    rail: { name: 'Railgun', cat: 'weapon', size: 'M', cost: 220, time: 3, fixedOnly: true, fixedArc: 0.12,
      weapon: { type: 'rail', range: 125, dmg: 90, cd: 5, speed: 420 }, desc: 'Fixed forward. Huge alpha strike.' },
    missile: { name: 'Missile Pod', cat: 'weapon', size: 'M', cost: 200, time: 3, fixedArc: PI,
      weapon: { type: 'missile', range: 115, dmg: 45, cd: 6, speed: 75 }, desc: 'Homing. Never misses a slow target.' },
    lance: { name: 'Spinal Lance', cat: 'weapon', size: 'L', cost: 900, time: 8, fixedOnly: true, fixedArc: 0.1,
      weapon: { type: 'lance', range: 165, dmg: 380, cd: 12, charge: 1.6 }, desc: 'Charged beam through everything in line.' },
    ion: { name: 'Ion Disruptor', cat: 'weapon', size: 'M', cost: 260, time: 3, fixedArc: 0.3,
      weapon: { type: 'ion', range: 90, dmg: 30, cd: 1.2, vsShield: 3, vsHull: 0.35 }, desc: 'Shreds shields, weak on hull. (Salvage)' },
    torpedo: { name: 'Plasma Torpedo', cat: 'weapon', size: 'L', cost: 700, time: 6, fixedArc: 0.6,
      weapon: { type: 'torpedo', range: 150, dmg: 300, cd: 9, speed: 45, splash: 18 }, desc: 'Slow homing warhead, big blast. (Salvage)' },
    phaselance: { name: 'Phase Lance', cat: 'weapon', size: 'L', cost: 1400, time: 10, fixedOnly: true, fixedArc: 0.1,
      weapon: { type: 'lance', range: 200, dmg: 600, cd: 9, charge: 1.0 }, desc: 'Precursor tech. Terrifying. (Ruins)' },

    // Armour and shields
    plating: { name: 'Composite Plating', cat: 'armor', size: 'M', cost: 60, time: 1, hpMul: 0.3, speedMul: -0.03, desc: '+30% hull, slightly slower.' },
    reactive: { name: 'Reactive Armor', cat: 'armor', size: 'M', cost: 150, time: 2, hpMul: 0.1, armor: 0.15, desc: 'Shrugs off 15% of hull damage.' },
    shieldboost: { name: 'Shield Booster', cat: 'armor', size: 'M', cost: 120, time: 2, shieldMul: 0.5, desc: '+50% shields.' },
    capacitor: { name: 'Shield Capacitor', cat: 'armor', size: 'M', cost: 140, time: 2, shieldRegen: 1, desc: 'Shields recharge twice as fast, sooner.' },
    carapace: { name: 'Bio-Carapace', cat: 'armor', size: 'M', cost: 220, time: 3, hpMul: 0.35, regen: 0.005, desc: 'Living hull that heals itself. (Bio)' },

    // Engines
    thruster: { name: 'Ion Thruster', cat: 'engine', size: 'M', cost: 70, time: 1, speedMul: 0.15, desc: '+15% top speed.' },
    vector: { name: 'Vector Thrusters', cat: 'engine', size: 'M', cost: 80, time: 1, turnMul: 0.4, accelMul: 0.2, desc: 'Turns and accelerates harder.' },
    afterburner: { name: 'Afterburner', cat: 'engine', size: 'M', cost: 120, time: 2, speedMul: 0.1, accelMul: 0.4, turnMul: 0.2, desc: 'Faster at everything.' },

    // Utility
    sensors: { name: 'Sensor Suite', cat: 'utility', size: 'M', cost: 90, time: 1, vision: 80, rangeMul: 0.05, desc: '+80 vision, +5% weapon range.' },
    targeting: { name: 'Targeting Computer', cat: 'utility', size: 'M', cost: 160, time: 2, dmgMul: 0.12, desc: '+12% weapon damage.' },
    repair: { name: 'Repair Drones', cat: 'utility', size: 'M', cost: 200, time: 2, regen: 0.01, desc: 'Repairs 1% hull per second.' },
    cargo: { name: 'Cargo Expander', cat: 'utility', size: 'M', cost: 80, time: 1, cargo: 150, desc: '+150 ore capacity (harvesters).' },
    mining: { name: 'Mining Laser Mk2', cat: 'utility', size: 'M', cost: 120, time: 2, mineMul: 0.5, desc: '+50% mining speed (harvesters).' },
  };
  const SIZE = { S: 1, M: 2, L: 3 };

  // ---------- hull slot layouts ----------
  // type: weapon/armor/engine/utility; mount: 'fixed' | 'turret' (weapons only).
  const W = (size, mount, p) => ({ type: 'weapon', size, mount, p });
  const A = (p) => ({ type: 'armor', size: 'M', p });
  const E = (p) => ({ type: 'engine', size: 'M', p });
  const Ut = (p) => ({ type: 'utility', size: 'M', p });
  const SLOTS = {
    fighter: [W('S', 'fixed', [0, 0, 1.8]), E([0, 0.2, -1.2]), Ut([0, 0.3, 0.2])],
    gunship: [W('S', 'turret', [0.95, 0.4, -1.2]), W('S', 'turret', [-0.95, 0.4, -1.2]), W('M', 'fixed', [0, -0.1, 4.6]),
      A([0, 0.5, 1]), E([0, 0.3, -2.6])],
    frigate: [W('M', 'turret', [1.2, 0.95, 2.4]), W('M', 'turret', [-1.2, 0.95, 2.4]), W('M', 'turret', [0, 1.2, -1.6]),
      A([2.6, 0.4, -1]), A([-2.6, 0.4, -1]), E([0, 0.4, -5]), Ut([0, 1.6, -0.4])],
    cruiser: [
      ...[1, -1].flatMap((sx) => [4.5, 1.5, -1.5].map((z) => W('M', 'turret', [1.0 * sx, 1.4, z]))),
      W('L', 'fixed', [0, 0, 13]), A([2.4, 0.6, 3]), A([-2.4, 0.6, 3]), A([0, 1, -7]), E([0, 0.8, -10.5]), Ut([0, 3, -4]), Ut([0, 1.2, 7])],
    harvester: [A([0, 1.2, -1]), E([0, 0.6, -4.2]), Ut([2.3, 0.6, -1.4]), Ut([-2.3, 0.6, -1.4])],
    pioneer: [A([0, 1.4, 0]), E([0, 0.6, -5.5])],
    corsair: [W('M', 'turret', [1.4, 0.8, 0.5]), W('M', 'turret', [-1.4, 0.8, 0.5]), W('M', 'fixed', [0, 0, 6]),
      A([0, 0.9, -1.5]), E([1.2, 0.3, -4.5]), E([-1.2, 0.3, -4.5]), Ut([0, 1.3, 2])],
    warden: [W('L', 'fixed', [3, 0, 13]), W('L', 'fixed', [-3, 0, 13]),
      ...[1, -1].flatMap((sx) => [4, -3].map((z) => W('M', 'turret', [4.5 * sx, 2.2, z]))),
      A([0, 2, 4]), A([6, 0.5, 0]), A([-6, 0.5, 0]), E([3, 0.5, -11]), E([-3, 0.5, -11]), Ut([0, 3.5, -2]), Ut([0, 1.5, 9])],
  };

  // Stock designs (match the phase 3 loadouts) and the starting ones the player gets.
  const DEFAULTS = {
    fighter: { name: 'Wasp Mk1', modules: ['laser', null, null] },
    gunship: { name: 'Lance Mk1', modules: ['cannon', 'cannon', 'rail', null, null] },
    frigate: { name: 'Bastion Mk1', modules: ['heavycannon', 'heavycannon', 'missile', null, null, null, null] },
    cruiser: { name: 'Halberd Mk1', modules: ['heavycannon', 'heavycannon', 'heavycannon', 'heavycannon', 'heavycannon', 'heavycannon', 'lance', null, null, null, null, null, null] },
    harvester: { name: 'Prospector', modules: [null, null, null, null] },
    pioneer: { name: 'Pioneer', modules: [null, null] },
    corsair: { name: 'Corsair', modules: ['heavycannon', 'heavycannon', 'rail', 'plating', 'thruster', 'thruster', null] },
    warden: { name: 'Warden', modules: ['phaselance', 'lance', 'heavycannon', 'heavycannon', 'heavycannon', 'heavycannon', 'shieldboost', 'plating', 'plating', 'thruster', null, 'sensors', null] },
  };

  function fits(slot, modId) {
    const m = MODULES[modId];
    if (!m || !slot) return false;
    if (slot.type !== m.cat) return false;
    if (SIZE[m.size] > SIZE[slot.size]) return false;
    if (m.fixedOnly && slot.mount !== 'fixed') return false;
    return true;
  }

  // ---------- spec ----------
  // Returns a def object that inherits everything else (model, engines, radius)
  // from the hull, so all existing code that reads ship.def keeps working.
  function spec(hullKey, modules) {
    const h = SR.HULLS[hullKey];
    const slots = SLOTS[hullKey];
    if (!slots) return h; // monsters: fixed stats
    const B = SR.research ? SR.research.bonus : {};
    const d = Object.create(h);
    let hpMul = 1, shieldMul = 1, speedMul = 1, accelMul = 1, turnMul = 1, dmgMul = 1, rangeMul = 1;
    // The hull's listed price and build time include its stock loadout, so stock
    // designs cost what they always did; changes are charged (or credited) as a difference.
    let cost = h.cost, time = h.buildTime;
    for (const id of DEFAULTS[hullKey] ? DEFAULTS[hullKey].modules : []) {
      if (id && MODULES[id]) { cost -= MODULES[id].cost; time -= MODULES[id].time; }
    }
    let vision = h.vision, armor = 0, regen = 0, shieldRegen = 1, cargo = 0, mineMul = 1;
    const weapons = [];
    modules = (modules || []).slice(0, slots.length);
    slots.forEach((slot, i) => {
      const id = modules[i];
      if (!id || !fits(slot, id)) { modules[i] = null; return; }
      const m = MODULES[id];
      cost += m.cost;
      time += m.time;
      if (m.weapon) {
        const fixed = slot.mount === 'fixed';
        weapons.push(Object.assign({}, m.weapon, { p: slot.p, arc: fixed ? m.fixedArc : PI, module: id }));
        return;
      }
      hpMul += m.hpMul || 0; shieldMul += m.shieldMul || 0; speedMul += m.speedMul || 0;
      accelMul += m.accelMul || 0; turnMul += m.turnMul || 0; dmgMul += m.dmgMul || 0; rangeMul += m.rangeMul || 0;
      vision += m.vision || 0; armor += m.armor || 0; regen += m.regen || 0; shieldRegen += m.shieldRegen || 0;
      cargo += m.cargo || 0; mineMul += m.mineMul || 0;
    });
    // Research applies to every ship.
    hpMul *= 1 + (B.hpMul || 0); shieldMul *= 1 + (B.shieldMul || 0); speedMul *= 1 + (B.speedMul || 0);
    dmgMul *= 1 + (B.dmgMul || 0); vision *= 1 + (B.visionMul || 0); mineMul *= 1 + (B.mineMul || 0);
    time *= 1 - (B.buildTimeMul || 0);

    d.modules = modules;
    d.hp = Math.round(h.hp * hpMul);
    d.shield = Math.round(h.shield * shieldMul);
    d.maxSpeed = h.maxSpeed * speedMul;
    d.accel = h.accel * accelMul;
    d.turnRate = h.turnRate * turnMul;
    d.armor = Math.min(0.5, armor);
    d.regen = regen;
    d.shieldRegen = shieldRegen;
    d.vision = Math.round(vision);
    d.cost = Math.max(Math.round(h.cost * 0.4), Math.round(cost));
    d.buildTime = Math.max(3, Math.round(time));
    d.weapons = weapons.map((w) => {
      const o = Object.assign({}, w);
      const projectile = ['cannon', 'rail', 'missile', 'torpedo'].includes(o.type);
      o.dmg = o.dmg * dmgMul * (projectile ? 1 + (B.projDmgMul || 0) : 1);
      o.range = o.range * rangeMul;
      if (o.speed && projectile) o.speed *= 1 + (B.projSpeedMul || 0);
      if (o.type === 'lance') { o.charge *= 1 - (B.lanceChargeMul || 0); o.dmg *= 1 + (B.lanceDmgMul || 0); }
      return o;
    });
    d.range = d.weapons.reduce((m, w) => Math.max(m, w.range), 0);
    d.sensor = Math.max(d.range * 1.6, 130);
    // Engage distance: just inside the shortest turret's reach, else the longest gun.
    const turrets = d.weapons.filter((w) => w.arc >= PI);
    d.engage = h.dogfight ? h.engage : Math.max(10, (turrets.length ? Math.min(...turrets.map((w) => w.range)) : d.range) * 0.85);
    if (h.harvester) d.harvester = { cargo: h.harvester.cargo + cargo, rate: h.harvester.rate * mineMul };
    return d;
  }

  // ---------- design store ----------
  const designs = {
    list: [],
    _next: 1,

    init(saved) {
      this.list = [];
      this._next = 1;
      if (saved && saved.length) {
        for (const d of saved) this.list.push(Object.assign({}, d));
        this._next = Math.max(...this.list.map((d) => d.id)) + 1;
      }
      // Stock designs always exist (one per unlocked hull), marked as stock.
      for (const [hull, def] of Object.entries(DEFAULTS)) {
        if (!this.list.some((d) => d.stock && d.hull === hull)) {
          this.list.push({ id: this._next++, name: def.name, hull, modules: def.modules.slice(), stock: true });
        }
      }
    },

    get(id) { return this.list.find((d) => d.id === id) || null; },
    stockFor(hull) { return this.list.find((d) => d.stock && d.hull === hull); },
    defaultModules(hull) { return DEFAULTS[hull] ? DEFAULTS[hull].modules.slice() : []; },

    save(design) {
      if (design.id && this.get(design.id) && !this.get(design.id).stock) {
        Object.assign(this.get(design.id), design);
        return this.get(design.id);
      }
      const d = Object.assign({}, design, { id: this._next++, stock: false });
      this.list.push(d);
      return d;
    },

    remove(id) {
      const d = this.get(id);
      if (!d || d.stock) return false;
      this.list = this.list.filter((x) => x !== d);
      return true;
    },

    // Buildable right now: hull and every module unlocked.
    buildable(d) {
      const R = SR.research;
      return R.hullUnlocked(d.hull) && d.modules.every((m) => !m || R.moduleUnlocked(m));
    },

    // Paint is cosmetic, so it can be changed on stock designs too.
    setSkin(id, skin) { const d = this.get(id); if (d) d.skin = SR.skins.valid(skin); return d; },

    serialize() { return this.list.map((d) => ({ id: d.id, name: d.name, hull: d.hull, modules: d.modules, stock: d.stock || undefined, skin: d.skin && d.skin !== 'default' ? d.skin : undefined })); },
  };

  SR.MODULES = MODULES;
  SR.SLOTS = SLOTS;
  SR.designs = designs;
  SR.shipSpec = spec;
  SR.moduleFits = fits;
})();
