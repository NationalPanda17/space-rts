// Saves: autosave to IndexedDB (with a localStorage mirror, since IndexedDB
// can be unavailable on file:// in some browsers and async writes may not
// finish when the tab closes), plus export/import of a JSON backup file.
(function () {
  'use strict';
  const S = SR.state;
  const VERSION = 4; // v1-v3 saves still load
  const KEY = 'autosave';
  const LS_KEY = 'space-rts-autosave';
  const AUTOSAVE_EVERY = 30; // seconds

  // ---------- storage ----------
  let dbPromise = null;
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise((res, rej) => {
        if (!window.indexedDB) return rej(new Error('no indexedDB'));
        const r = indexedDB.open('space-rts', 1);
        r.onupgradeneeded = () => r.result.createObjectStore('saves');
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      }).catch((e) => { console.warn('IndexedDB unavailable, using localStorage', e); return null; });
    }
    return dbPromise;
  }

  async function idbGet(key) {
    const d = await db();
    if (!d) return null;
    return new Promise((res) => {
      const r = d.transaction('saves').objectStore('saves').get(key);
      r.onsuccess = () => res(r.result || null);
      r.onerror = () => res(null);
    });
  }
  async function idbPut(key, val) {
    const d = await db();
    if (!d) return false;
    return new Promise((res) => {
      const tx = d.transaction('saves', 'readwrite');
      tx.objectStore('saves').put(val, key);
      tx.oncomplete = () => res(true);
      tx.onerror = () => res(false);
    });
  }
  async function idbDelete(key) {
    const d = await db();
    if (!d) return;
    return new Promise((res) => {
      const tx = d.transaction('saves', 'readwrite');
      tx.objectStore('saves').delete(key);
      tx.oncomplete = tx.onerror = () => res();
    });
  }
  function lsGet() {
    try { return JSON.parse(localStorage.getItem(LS_KEY)); } catch { return null; }
  }
  function lsPut(data) {
    try { localStorage.setItem(LS_KEY, JSON.stringify(data)); return true; } catch { return false; }
  }

  // ---------- (de)serialise ----------
  const r1 = (v) => Math.round(v * 10) / 10;

  function serialize() {
    const cam = S.rtsCamera;
    return {
      v: VERSION,
      savedAt: Date.now(),
      seed: S.seed,
      time: r1(S.time),
      credits: Math.floor(S.credits),
      baseSkin: S.baseSkin && S.baseSkin !== 'default' ? S.baseSkin : undefined,
      camera: { x: r1(cam.goalTarget.x), z: r1(cam.goalTarget.z), dist: r1(cam.goalDist), yaw: cam.goalYaw },
      // Entities that belong to a procedural sector live in that sector's delta instead.
      ships: S.ships.filter((s) => s.alive && !s.sector).map((s) => ({
        id: s.id, type: s.type, team: s.team, x: r1(s.pos.x), z: r1(s.pos.z), h: s.heading,
        hp: Math.ceil(s.hp), sh: Math.floor(s.shield), stance: s.stance, raider: s.raider || undefined,
        modules: s.team === 'player' && s.modules ? s.modules : undefined, name: s.team === 'player' ? s.name : undefined,
        skin: s.skin && s.skin !== 'default' ? s.skin : undefined,
        cmd: cmdOut(s.cmd),
        orders: s.orders.map((o) => [r1(o.x), r1(o.z), o.face == null ? null : o.face]),
        harv: s.harv ? { state: s.harv.state, cargo: Math.floor(s.harv.cargo), node: s.harv.node, auto: s.harv.auto } : undefined,
      })),
      structures: S.structures.filter((s) => s.alive && !s.sector).map((s) => ({
        link: s.link != null ? s.link : undefined,
        id: s.id, type: s.type, team: s.team, hp: Math.ceil(s.hp), x: r1(s.pos.x), z: r1(s.pos.z), rot: s.rot,
        progress: s.progress, queue: s.queue, qProgress: s.qProgress,
        skin: s.skin && s.skin !== 'default' ? s.skin : undefined,
        rally: s.rally ? [r1(s.rally.x), r1(s.rally.z)] : null,
      })),
      ore: SR.ore.nodes.filter((n) => n.home).map((n) => Math.round(n.amount)),
      groups: SR.controls ? SR.controls.groups : {},
      directors: SR.directors.serialize(),
      explored: SR.fog.serialize(),
      sectors: SR.sectors.serialize(),
      designs: SR.designs.serialize(),
      research: SR.research.serialize(),
    };
  }

  // Commands hold live references; store ids instead.
  function cmdOut(c) {
    if (!c) return undefined;
    const o = Object.assign({}, c);
    if (c.target) o.target = c.target.id;
    return o;
  }
  function cmdIn(c, byId) {
    if (!c) return null;
    const o = Object.assign({}, c);
    if (c.target != null) {
      o.target = byId.get(c.target);
      if (!o.target) return null;
    }
    return o;
  }

  function validate(d) {
    if (!d || typeof d !== 'object') throw new Error('Not a save file');
    if (![1, 2, 3, VERSION].includes(d.v)) throw new Error(`Unsupported save version ${d.v}`);
    if (!Array.isArray(d.ships) || !Array.isArray(d.structures)) throw new Error('Save file is missing ships or structures');
    for (const s of d.ships) if (!SR.HULLS[s.type]) throw new Error(`Unknown hull "${s.type}"`);
    for (const s of d.structures) if (!SR.STRUCTURES[s.type]) throw new Error(`Unknown structure "${s.type}"`);
    return d;
  }

  // Pre-v4 shipyard queues held bare hull names; turn them into stock design snapshots.
  function queueIn(q) {
    if (q && typeof q === 'object') return q;
    if (!SR.HULLS[q]) return null;
    const d = SR.designs.stockFor(q);
    const sp = SR.shipSpec(q, d ? d.modules.slice() : []);
    return { hull: q, modules: sp.modules.slice(), name: d ? d.name : sp.name, cost: sp.cost, time: sp.buildTime };
  }

  // Build the world from a save (called once at boot, before the first frame).
  function apply(d) {
    S.seed = d.seed || S.seed;
    S.time = d.time || 0;
    S.credits = d.credits || 0;
    S.baseSkin = d.baseSkin || 'default';
    for (const s of d.structures) {
      SR.structures.add(s.type, s.x, s.z, s.rot, {
        id: s.id, team: s.team, hp: s.hp, link: s.link, progress: s.progress, queue: (s.queue || []).map(queueIn).filter(Boolean), qProgress: s.qProgress || 0, rally: s.rally, skin: s.skin,
      });
    }
    for (const s of d.ships) {
      const ship = new SR.Ship(S.scene, s.type, s.x, s.z, s.h, { id: s.id, team: s.team, hp: s.hp, shield: s.sh, stance: s.stance, modules: s.modules, name: s.name, skin: s.skin });
      ship.raider = !!s.raider;
      ship._savedCmd = s.cmd;
      ship.orders = (s.orders || []).map(([x, z, face]) => ({ x, z, face }));
      if (ship.harv && s.harv) Object.assign(ship.harv, s.harv, { ordered: false });
      S.ships.push(ship);
    }
    const byId = new Map([...S.ships, ...S.structures].map((e) => [e.id, e]));
    for (const ship of S.ships) {
      const c = cmdIn(ship._savedCmd, byId);
      if (c) ship.cmd = c;
      delete ship._savedCmd;
    }
    // Home ore nodes are the first ones and never stream out, so index order is stable.
    if (Array.isArray(d.ore)) d.ore.forEach((a, i) => { if (SR.ore.nodes[i] && SR.ore.nodes[i].home) SR.ore.nodes[i].amount = a; });
    SR.fog.restore(d.explored);
    SR.sectors.restore(d.sectors);
    SR.ore.dirty = true;
    if (d.camera) {
      const c = S.rtsCamera;
      c.goalTarget.set(d.camera.x, 0, d.camera.z);
      c.target.copy(c.goalTarget);
      c.goalDist = c.dist = d.camera.dist;
      c.goalYaw = c.yaw = d.camera.yaw || 0;
    }
    SR.structures.recomputePower();
    // v1 saves predate enemies: the directors seed a fresh outpost and hive.
    SR.directors.init(d.directors || null);
    return d.groups || {};
  }

  // ---------- public ----------
  let suspended = false;
  let sinceSave = 0;

  SR.save = {
    // Newest of IndexedDB and the localStorage mirror.
    async load() {
      const [a, b] = await Promise.all([idbGet(KEY), Promise.resolve(lsGet())]);
      const pick = [a, b].filter(Boolean).sort((x, y) => (y.savedAt || 0) - (x.savedAt || 0))[0] || null;
      if (!pick) return null;
      try { return validate(pick); } catch (e) { console.warn('Ignoring bad autosave:', e); return null; }
    },

    apply,

    ready: false, // set once the world is built, so we never save an empty boot state

    async saveNow(quiet) {
      if (suspended || !this.ready) return;
      const data = serialize();
      const okIdb = await idbPut(KEY, data);
      const okLs = lsPut(data);
      sinceSave = 0;
      SR.hud.setSaveStatus(okIdb || okLs ? 'Saved' : 'Save failed', !(okIdb || okLs));
      if (!quiet) SR.hud.radio('Game saved.');
    },

    tick(dt) {
      sinceSave += dt;
      if (sinceSave >= AUTOSAVE_EVERY) this.saveNow(true);
    },

    exportFile() {
      const data = serialize();
      const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `space-rts-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      SR.hud.radio('Backup exported.');
    },

    async importFile(file) {
      try {
        const data = validate(JSON.parse(await file.text()));
        data.savedAt = Date.now(); // make it the newest save
        suspended = true;
        await idbPut(KEY, data);
        lsPut(data);
        location.reload();
      } catch (e) {
        suspended = false;
        SR.hud.radio(`Import failed: ${e.message}`);
      }
    },

    async newGame() {
      suspended = true;
      await idbDelete(KEY);
      try { localStorage.removeItem(LS_KEY); } catch {}
      location.reload();
    },

    // Synchronous best-effort save when the tab is hidden or closed.
    flush() {
      if (suspended || !this.ready) return;
      const data = serialize();
      lsPut(data);
      idbPut(KEY, data);
    },
  };

  addEventListener('pagehide', () => SR.save.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) SR.save.flush(); });
})();
