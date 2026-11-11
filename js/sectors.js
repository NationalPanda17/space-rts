// Endless world: space is cut into square sectors, each generated on demand
// from the world seed. Sectors near the camera or the player's assets are
// "loaded" (real asteroids, ore, structures and ships); the rest exist only as
// a small delta of what changed (ore mined, outposts destroyed, wrecks looted,
// surviving enemies). Only visited sectors are ever stored.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;

  const SIZE = 800;
  const HOME_R = 1100; // the hand-built home area; procedural content stays outside it
  const LOAD_CAM = 950, LOAD_ASSET = 400, HYST = 300;

  const key = (sx, sz) => `${sx},${sz}`;
  const hash = (a, b, c) => {
    let h = (a * 374761393 + b * 668265263 + c * 2147483647) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  };

  // ---------- generation ----------
  const featureCache = new Map();

  function features(sx, sz) {
    const k = key(sx, sz);
    if (featureCache.has(k)) return featureCache.get(k);
    const rand = U.rng(hash(S.seed, sx, sz));
    const x0 = sx * SIZE, z0 = sz * SIZE;
    const cx = x0 + SIZE / 2, cz = z0 + SIZE / 2;
    const d = Math.hypot(cx, cz) / SIZE; // distance from home in sectors
    const list = [];
    const place = (spacing) => {
      for (let i = 0; i < 12; i++) {
        const x = x0 + 120 + rand() * (SIZE - 240), z = z0 + 120 + rand() * (SIZE - 240);
        if (Math.hypot(x, z) < HOME_R) continue;
        if (list.some((f) => Math.hypot(f.x - x, f.z - z) < spacing + (f.r || 0))) continue;
        return { x, z };
      }
      return null;
    };
    const add = (kind, spacing, extra) => {
      const p = place(spacing);
      if (p) list.push(Object.assign({ fid: `${kind[0]}${list.length}`, kind, x: p.x, z: p.z }, extra));
    };

    // Rolls happen in a fixed order so a sector always comes out the same.
    const nFields = rand() < 0.65 ? 1 + (rand() < 0.35 ? 1 : 0) : 0;
    for (let i = 0; i < nFields; i++) {
      add('field', 180, {
        count: 70 + ((rand() * 90) | 0), spread: 50 + rand() * 40, seed: (rand() * 1e9) | 0,
        nodes: 7 + ((rand() * 8) | 0), rich: 1 + Math.min(1.5, d * 0.12), r: 110,
      });
    }
    if (rand() < 0.3) add('derelict', 120, { value: Math.round((500 + rand() * 1400) * (1 + d * 0.15)) });
    if (rand() < 0.18) add('storm', 160, { r: 90 + rand() * 90 });
    if (rand() < 0.07) add('station', 220, {});
    if (rand() < Math.min(0.45, 0.06 + 0.05 * d)) add('outpost', 250, { guards: Math.min(10, 2 + Math.floor(d * 0.8)), tier: d });
    if (rand() < Math.min(0.35, 0.05 + 0.03 * d)) add('hive', 220, { cap: Math.min(12, 5 + Math.floor(d)) });
    // Rolled last so adding ruins didn't reshuffle sectors generated before them.
    if (d >= 2.5 && rand() < 0.07) add('ruins', 220, {});

    featureCache.set(k, list);
    return list;
  }

  // ---------- storms (hazard) ----------
  function makeStorm(f) {
    const g = new THREE.Group();
    g.position.set(f.x, 1, f.z);
    const rand = U.rng(Math.round(f.x * 13 + f.z * 7));
    for (let i = 0; i < 14; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: U.glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
        color: new THREE.Color().setHSL(0.68 + rand() * 0.12, 0.8, 0.16 + rand() * 0.12), opacity: 0.45,
      }));
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * f.r * 0.8;
      sp.position.set(Math.cos(a) * r, rand() * 6, Math.sin(a) * r);
      sp.scale.setScalar(f.r * (0.5 + rand() * 0.6));
      g.add(sp);
    }
    S.scene.add(g);
    return { f, g, t: 0, bolt: 0 };
  }

  // ---------- sector lifecycle ----------
  const loaded = new Map(); // key -> { sx, sz, fields, ore, storms }
  const deltas = (S.sectors = S.sectors || new Map());

  function spawnStructure(f, sec, saved) {
    const type = f.kind;
    const team = type === 'outpost' ? 'pirate' : type === 'hive' ? 'monster' : 'neutral';
    const st = SR.structures.add(type, f.x, f.z, saved && saved.rot != null ? saved.rot : (f.x * 0.37) % 6.28, {
      team, hp: saved ? saved.hp : undefined,
    });
    st.sector = sec;
    st.fid = f.fid;
    if (type === 'derelict') { st.looted = !!(saved && saved.looted); st.value = f.value; }
    if (type === 'ruins') { st.looted = !!(saved && saved.looted); st.prog = (saved && saved.prog) || 0; }
    if (type === 'hive') st.swarmCap = f.cap;
    return st;
  }

  function guardTypes(tier, n, rand) {
    const pool = tier < 3 ? ['fighter', 'fighter', 'gunship'] : tier < 6 ? ['fighter', 'gunship', 'gunship', 'frigate'] : ['gunship', 'frigate', 'frigate', 'cruiser'];
    return Array.from({ length: n }, () => pool[(rand() * pool.length) | 0]);
  }

  function spawnShip(s, sec) {
    const ship = new SR.Ship(S.scene, s.type, s.x, s.z, s.h || 0, { team: s.team, hp: s.hp, shield: s.sh, skin: s.skin });
    ship.sector = sec;
    if (s.cmd) ship.cmd = Object.assign({}, s.cmd);
    S.ships.push(ship);
    return ship;
  }

  function load(sx, sz) {
    const k = key(sx, sz);
    const fl = features(sx, sz);
    const delta = deltas.get(k) || { ore: {}, looted: {} };
    const L = { sx, sz, fields: [], storms: [] };

    for (const f of fl) {
      if (f.kind === 'field') {
        const af = SR.makeAsteroidField(S.scene, f.x, f.z, f.count, f.spread, f.seed);
        SR.world.addField(af);
        L.fields.push(af);
        SR.ore.addField(f, U.rng(f.seed + 1), `${k}:${f.fid}:`, delta.ore);
      } else if (f.kind === 'storm') {
        L.storms.push(makeStorm(f));
      }
    }

    if (delta.structs) {
      for (const s of delta.structs) {
        const f = fl.find((x) => x.fid === s.fid);
        if (f) spawnStructure(f, k, s);
      }
    } else {
      for (const f of fl) if (['outpost', 'hive', 'station', 'derelict', 'ruins'].includes(f.kind)) spawnStructure(f, k, null);
    }

    if (delta.ships) {
      for (const s of delta.ships) spawnShip(s, k);
    } else {
      const rand = U.rng(hash(S.seed, sx * 3 + 1, sz * 7 + 2));
      for (const f of fl) {
        if (f.kind === 'outpost') {
          guardTypes(f.tier, f.guards, rand).forEach((type, i) => {
            const a = (i / f.guards) * Math.PI * 2;
            spawnShip({ type, team: 'pirate', skin: SR.skins.clanAt(f.x, f.z), x: f.x + Math.cos(a) * 55, z: f.z + Math.sin(a) * 55, h: a,
              cmd: { type: 'territory', x: f.x, z: f.z, r: 260 } }, k);
          });
        }
        if (f.kind === 'hive') {
          const hive = S.structures.find((s) => s.sector === k && s.fid === f.fid);
          for (let i = 0; i < 4; i++) {
            const a = rand() * Math.PI * 2;
            spawnShip({ type: 'swarmer', team: 'monster', skin: hive ? hive.strain : SR.skins.strainAt(f.x, f.z), x: f.x + Math.cos(a) * 25, z: f.z + Math.sin(a) * 25, h: a,
              cmd: { type: 'territory', x: f.x, z: f.z, r: 160, hive: hive && hive.id } }, k);
          }
        }
      }
    }
    delta.gen = true;
    deltas.set(k, delta);
    loaded.set(k, L);
  }

  // Snapshot what changed in a loaded sector (used for unloading and saving).
  function snapshot(k) {
    const delta = deltas.get(k) || { ore: {}, looted: {} };
    for (const n of SR.ore.nodes) if (n.key && n.key.startsWith(k + ':')) delta.ore[n.key] = Math.round(n.amount);
    delta.structs = S.structures.filter((s) => s.sector === k && s.alive).map((s) => ({
      fid: s.fid, hp: Math.ceil(s.hp), rot: s.rot, looted: s.looted || undefined, prog: s.prog || undefined,
    }));
    delta.ships = S.ships.filter((s) => s.sector === k && s.alive).map((s) => ({
      type: s.type, team: s.team, x: Math.round(s.pos.x), z: Math.round(s.pos.z), h: s.heading,
      hp: Math.ceil(s.hp), sh: Math.floor(s.shield), cmd: s.cmd && !s.cmd.target ? s.cmd : null,
      skin: s.skin && s.skin !== 'default' ? s.skin : undefined,
    }));
    delta.gen = true;
    deltas.set(k, delta);
    return delta;
  }

  function unload(k) {
    const L = loaded.get(k);
    if (!L) return;
    snapshot(k);
    SR.ore.removeNodes((n) => n.key && n.key.startsWith(k + ':'));
    for (const af of L.fields) SR.world.removeField(af);
    for (const st of L.storms) S.scene.remove(st.g);
    for (const s of S.structures.filter((x) => x.sector === k)) s.dispose();
    for (const s of S.ships.filter((x) => x.sector === k)) {
      s.dispose();
      S.ships.splice(S.ships.indexOf(s), 1);
      S.selected.delete(s);
    }
    loaded.delete(k);
  }

  // Sectors touched by a circle.
  function sectorsInCircle(x, z, r, out) {
    const a = Math.floor((x - r) / SIZE), b = Math.floor((x + r) / SIZE);
    const c = Math.floor((z - r) / SIZE), d = Math.floor((z + r) / SIZE);
    for (let sx = a; sx <= b; sx++) for (let sz = c; sz <= d; sz++) out.add(key(sx, sz));
  }

  let streamT = 0;
  function stream() {
    const cam = S.rtsCamera.target;
    const want = new Set(), keep = new Set();
    sectorsInCircle(cam.x, cam.z, LOAD_CAM, want);
    sectorsInCircle(cam.x, cam.z, LOAD_CAM + HYST, keep);
    const assets = [...S.ships.filter((s) => s.team === 'player'), ...S.structures.filter((s) => s.team === 'player')];
    for (const a of assets) {
      sectorsInCircle(a.pos.x, a.pos.z, LOAD_ASSET, want);
      sectorsInCircle(a.pos.x, a.pos.z, LOAD_ASSET + HYST, keep);
    }
    // Spread the work: at most two loads per pass to avoid hitches.
    let budget = 2;
    for (const k of want) {
      if (loaded.has(k) || budget <= 0) continue;
      const [sx, sz] = k.split(',').map(Number);
      load(sx, sz);
      budget--;
    }
    for (const k of [...loaded.keys()]) if (!keep.has(k)) unload(k);
  }

  // ---------- POIs and hazards, every frame ----------
  let poiT = 0;
  function update(dt) {
    streamT -= dt;
    if (streamT <= 0) { streamT = 0.5; stream(); }

    // Storms: drain shields, slow engines, crackle.
    const inStorm = new Set();
    for (const L of loaded.values()) {
      for (const st of L.storms) {
        st.g.rotation.y += dt * 0.05;
        st.bolt -= dt;
        if (st.bolt <= 0) {
          st.bolt = 0.3 + Math.random() * 1.5;
          const a = Math.random() * Math.PI * 2, r = Math.random() * st.f.r * 0.7;
          const p = new THREE.Vector3(st.f.x + Math.cos(a) * r, 3, st.f.z + Math.sin(a) * r);
          const q = p.clone().add(new THREE.Vector3((Math.random() - 0.5) * 40, 0, (Math.random() - 0.5) * 40));
          SR.combat.beam(p, q, new THREE.Color(1.2, 1.4, 3.0), 0.12, 2, 0.6);
          SR.combat.flash(p, 14, new THREE.Color(0.8, 0.9, 2.2), 0.2);
        }
        for (const s of S.ships) {
          if (Math.hypot(s.pos.x - st.f.x, s.pos.z - st.f.z) < st.f.r) inStorm.add(s);
        }
      }
    }
    for (const s of S.ships) {
      const storm = inStorm.has(s);
      s.maxSpeed = s.def.maxSpeed * (storm ? 0.55 : 1);
      if (storm && s.shield > 0) { s.shield = Math.max(0, s.shield - s.maxShield * 0.5 * dt); s.lastHit = S.time; }
      if (storm && s.team === 'player' && !s._stormWarned) { s._stormWarned = true; SR.hud.radio(`${s.name}: ion storm! Shields failing.`); }
      if (!storm) s._stormWarned = false;
    }

    poiT -= dt;
    if (poiT > 0) return;
    poiT = 0.25;
    const mine = S.ships.filter((s) => s.team === 'player' && s.alive);
    for (const st of S.structures) {
      if (st.type === 'derelict' && !st.looted) {
        if (mine.some((s) => Math.hypot(s.pos.x - st.pos.x, s.pos.z - st.pos.z) < 45 + st.radius)) {
          st.looted = true;
          SR.econ.earn(st.value);
          SR.hud.floatText(st.pos, `+${st.value}`, 'credit');
          SR.hud.alert(st.pos, `Salvage recovered from derelict: +${st.value} credits.`);
          if (SR.salvage && SR.salvage.onDerelict) SR.salvage.onDerelict(st);
        }
      }
      if (st.type === 'station') {
        for (const s of mine) {
          if (s.hp < s.maxHp && Math.hypot(s.pos.x - st.pos.x, s.pos.z - st.pos.z) < 90) s.hp = Math.min(s.maxHp, s.hp + s.maxHp * 0.03 * 0.25);
        }
      }
    }
    // First sighting of points of interest.
    for (const st of S.structures) {
      if (!st.sector || st.discovered) continue;
      if (SR.fog && SR.fog.isExplored(st.pos.x, st.pos.z)) {
        st.discovered = true;
        const d = deltas.get(st.sector);
        if (d && d.seen && d.seen[st.fid]) continue;
        if (d) (d.seen = d.seen || {})[st.fid] = 1;
        const what = { ruins: `Ancient ${SR.SKINS[st.livery] ? SR.SKINS[st.livery].name + ' ' : ''}ruins detected! Park a ship beside them to decode.`, outpost: `Pirate outpost sighted: ${SR.SKINS[SR.skins.clanAt(st.pos.x, st.pos.z)].name} territory.`, hive: `Void hive sighted: ${SR.SKINS[st.strain] ? SR.SKINS[st.strain].name : 'unknown'} strain. Expect swarmers.`, station: `Discovered: Free Trade Station (${SR.SKINS[st.livery] ? SR.SKINS[st.livery].name : 'independent'}). It buys ore and repairs ships.`, derelict: `Derelict detected: ${SR.SKINS[st.livery] ? SR.SKINS[st.livery].name.toLowerCase() : 'unknown'} wreck. Fly a ship close to salvage it.` }[st.type];
        if (what) SR.hud.alert(st.pos, what);
      }
    }
  }

  // Known things in sectors that aren't loaded right now (for the minimap).
  function knownMarkers() {
    const out = [];
    for (const [k, d] of deltas) {
      if (loaded.has(k)) continue;
      const [sx, sz] = k.split(',').map(Number);
      const fl = features(sx, sz);
      for (const f of fl) {
        if (f.kind === 'field' || f.kind === 'storm') { out.push({ kind: f.kind, x: f.x, z: f.z, r: f.kind === 'field' ? f.spread * 1.3 : f.r }); continue; }
        const s = d.structs ? d.structs.find((x) => x.fid === f.fid) : {};
        if (!s) continue; // destroyed
        out.push({ kind: f.kind, x: f.x, z: f.z, looted: s.looted });
      }
    }
    return out;
  }

  function loadedFeatures() {
    const out = [];
    for (const L of loaded.values()) for (const f of features(L.sx, L.sz)) if (f.kind === 'field' || f.kind === 'storm') out.push({ kind: f.kind, x: f.x, z: f.z, r: f.kind === 'field' ? f.spread * 1.3 : f.r });
    return out;
  }

  function serialize() {
    for (const k of loaded.keys()) snapshot(k);
    const o = {};
    for (const [k, d] of deltas) o[k] = d;
    return o;
  }

  function restore(o) {
    deltas.clear();
    for (const k of Object.keys(o || {})) deltas.set(k, o[k]);
  }

  SR.sectors = { SIZE, update, features, knownMarkers, loadedFeatures, serialize, restore, isLoaded: (k) => loaded.has(k), loadedCount: () => loaded.size, stream };
})();
