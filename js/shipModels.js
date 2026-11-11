// Low-poly preset hulls. Each builder returns a Group with the ship pointing
// along +Z, plus metadata (engine nozzles, radius, handling stats).
// The full hull + module designer comes later; these are the stubs.
(function () {
  'use strict';

  // One material set per team. Builders read the module-level `M`, which
  // buildHull() points at the right team's set before building.
  const TEAM_MATS = {};
  let M = null;
  function mats(team = 'player') {
    if (TEAM_MATS[team]) return TEAM_MATS[team];
    const std = (color, extra) =>
      new THREE.MeshStandardMaterial(Object.assign({ color, metalness: 0.55, roughness: 0.45, flatShading: true }, extra));
    const pirate = team === 'pirate';
    const T = {};
    T.hull = std(pirate ? 0x6e5a52 : 0x8a94a6);
    T.hullLight = std(pirate ? 0x8f7a6a : 0xb7c0cf);
    T.hullDark = std(pirate ? 0x2e2422 : 0x3c4352);
    T.trim = std(0x1d2230, { metalness: 0.8, roughness: 0.3 });
    T.ochre = std(pirate ? 0x7a3a26 : 0xb08a3e);
    // Emissive parts push past 1.0 so the bloom pass picks them up.
    T.accent = new THREE.MeshStandardMaterial({ color: 0x0a1a20, emissive: pirate ? 0xff3a1a : 0x29d7ff, emissiveIntensity: 2.4, flatShading: true });
    T.amber = new THREE.MeshStandardMaterial({ color: 0x201505, emissive: 0xffa630, emissiveIntensity: 2.2, flatShading: true });
    T.window = new THREE.MeshStandardMaterial({ color: 0x000000, emissive: pirate ? 0xffc9a0 : 0xcfe8ff, emissiveIntensity: 1.6 });
    T.nozzle = new THREE.MeshBasicMaterial({ color: pirate ? new THREE.Color(3.2, 1.0, 0.4) : new THREE.Color(0.6, 1.4, 3.2) });
    // Monster tissue.
    T.flesh = std(0x6a4a86, { metalness: 0.15, roughness: 0.6, emissive: 0x1a0a28, emissiveIntensity: 1 });
    T.fleshDark = std(0x3e2a52, { metalness: 0.15, roughness: 0.7, emissive: 0x0e0618, emissiveIntensity: 1 });
    T.bio = new THREE.MeshStandardMaterial({ color: 0x100010, emissive: 0xff2bd6, emissiveIntensity: 2.6, flatShading: true });
    T.bioTeal = new THREE.MeshStandardMaterial({ color: 0x001010, emissive: 0x30ffc0, emissiveIntensity: 2.2, flatShading: true });
    TEAM_MATS[team] = T;
    return T;
  }

  // Part helper: add a mesh with position / rotation / scale in one line.
  function part(group, geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p[0], p[1], p[2]);
    m.rotation.set(r[0], r[1], r[2]);
    m.scale.set(s[0], s[1], s[2]);
    m.castShadow = false;
    group.add(m);
    return m;
  }
  const HALF = Math.PI / 2;
  // Cylinder/cone lying along Z (default is along Y).
  const alongZ = [HALF, 0, 0];

  function nozzle(g, x, y, z, r) {
    part(g, new THREE.CylinderGeometry(r, r * 1.25, r * 1.2, 8), M.trim, [x, y, z], alongZ);
    part(g, new THREE.CircleGeometry(r * 0.85, 10), M.nozzle, [x, y, z - r * 0.62], [0, Math.PI, 0]);
  }

  const HULLS = {
    fighter: {
      name: 'Wasp Fighter', short: 'FTR', radius: 2.2, cost: 110, buildTime: 6,
      maxSpeed: 34, accel: 42, turnRate: 4.2,
      engines: [{ p: [0, 0.05, -1.55], s: 0.32 }],
      build(g) {
        part(g, new THREE.ConeGeometry(0.55, 3.2, 4), M.hullLight, [0, 0, 0.2], [HALF, 0, Math.PI / 4], [1, 1, 0.55]);
        part(g, new THREE.BoxGeometry(3.4, 0.09, 0.9), M.hull, [0, 0, -0.55], [0, 0, 0]);
        part(g, new THREE.BoxGeometry(0.12, 0.5, 0.7), M.hullDark, [1.65, 0.18, -0.65]);
        part(g, new THREE.BoxGeometry(0.12, 0.5, 0.7), M.hullDark, [-1.65, 0.18, -0.65]);
        part(g, new THREE.BoxGeometry(0.5, 0.06, 0.12), M.accent, [1.2, 0.06, -0.12]);
        part(g, new THREE.BoxGeometry(0.5, 0.06, 0.12), M.accent, [-1.2, 0.06, -0.12]);
        part(g, new THREE.OctahedronGeometry(0.28), M.window, [0, 0.2, 0.55], [0, 0, 0], [1, 0.6, 1.6]);
        nozzle(g, 0, 0.05, -1.25, 0.3);
      },
    },

    gunship: {
      name: 'Lance Gunship', short: 'GUN', radius: 3.6, cost: 200, buildTime: 8,
      maxSpeed: 26, accel: 22, turnRate: 2.4,
      engines: [{ p: [0.95, 0, -3.05], s: 0.4 }, { p: [-0.95, 0, -3.05], s: 0.4 }],
      build(g) {
        part(g, new THREE.CylinderGeometry(0.35, 1.0, 5.6, 6), M.hull, [0, 0, 0.2], alongZ, [1, 1, 0.6]);
        part(g, new THREE.BoxGeometry(2.6, 0.35, 1.8), M.hullDark, [0, 0, -1.5]);
        for (const sx of [1, -1]) {
          part(g, new THREE.CylinderGeometry(0.42, 0.42, 3.0, 6), M.hullLight, [0.95 * sx, 0, -1.5], alongZ);
          part(g, new THREE.BoxGeometry(0.08, 0.08, 2.2), M.accent, [1.39 * sx, 0, -1.3]);
          nozzle(g, 0.95 * sx, 0, -2.8, 0.36);
        }
        part(g, new THREE.BoxGeometry(0.16, 0.16, 2.2), M.trim, [0, -0.1, 3.4]); // spinal gun
        part(g, new THREE.OctahedronGeometry(0.35), M.window, [0, 0.38, 0.9], [0, 0, 0], [1, 0.5, 1.8]);
      },
    },

    frigate: {
      name: 'Bastion Frigate', short: 'FRG', radius: 6.2, cost: 600, buildTime: 14,
      maxSpeed: 17, accel: 10, turnRate: 1.2,
      engines: [{ p: [0, 0.2, -6.0], s: 0.7 }, { p: [1.6, 0.2, -5.8], s: 0.5 }, { p: [-1.6, 0.2, -5.8], s: 0.5 }],
      build(g) {
        part(g, new THREE.CylinderGeometry(1.4, 2.2, 10.5, 8), M.hull, [0, 0, 0], alongZ, [1.2, 1, 0.5]);
        part(g, new THREE.BoxGeometry(4.6, 0.8, 4.0), M.hullDark, [0, 0, -3.2]);
        part(g, new THREE.BoxGeometry(1.6, 1.4, 2.4), M.hullLight, [0, 0.95, -1.6]); // bridge
        part(g, new THREE.BoxGeometry(1.3, 0.2, 0.4), M.window, [0, 1.3, -0.4]);
        for (const sx of [1, -1]) {
          part(g, new THREE.BoxGeometry(0.9, 0.5, 6.5), M.hull, [2.6 * sx, -0.1, -0.8]);
          part(g, new THREE.BoxGeometry(0.1, 0.12, 5.0), M.accent, [3.08 * sx, 0.05, -0.8]);
          // turrets
          part(g, new THREE.CylinderGeometry(0.55, 0.65, 0.4, 6), M.hullLight, [1.2 * sx, 0.75, 2.0]);
          part(g, new THREE.BoxGeometry(0.15, 0.15, 1.4), M.trim, [1.2 * sx, 0.95, 2.7]);
          nozzle(g, 1.6 * sx, 0.2, -5.5, 0.45);
        }
        nozzle(g, 0, 0.2, -5.6, 0.62);
        for (let i = 0; i < 5; i++) part(g, new THREE.BoxGeometry(0.12, 0.08, 0.12), M.window, [1.55, 0.5, 1 - i * 0.8]);
      },
    },

    cruiser: {
      name: 'Halberd Cruiser', short: 'CRU', radius: 12, cost: 1300, buildTime: 26,
      maxSpeed: 11, accel: 4.5, turnRate: 0.55,
      engines: [
        { p: [1.6, 0.6, -11.8], s: 1.0 }, { p: [-1.6, 0.6, -11.8], s: 1.0 },
        { p: [3.6, 0, -11.2], s: 0.7 }, { p: [-3.6, 0, -11.2], s: 0.7 },
      ],
      build(g) {
        part(g, new THREE.BoxGeometry(3.0, 1.8, 20), M.hull, [0, 0, -1]); // spine
        part(g, new THREE.CylinderGeometry(0.1, 4.2, 6, 4), M.hullLight, [0, 0, 11], [HALF, Math.PI / 4, 0], [1, 1, 0.35]); // prow
        part(g, new THREE.BoxGeometry(9.5, 0.9, 3.4), M.hullDark, [0, 0, 7.0]); // hammerhead
        part(g, new THREE.BoxGeometry(8.5, 1.3, 7.5), M.hull, [0, 0, -7.5]); // engine block
        part(g, new THREE.BoxGeometry(2.4, 2.4, 4.2), M.hullLight, [0, 1.9, -4.0]); // tower
        part(g, new THREE.BoxGeometry(2.0, 0.3, 0.5), M.window, [0, 2.6, -1.8]);
        for (const sx of [1, -1]) {
          part(g, new THREE.BoxGeometry(1.4, 1.1, 12), M.hullDark, [2.4 * sx, -0.2, 0.5]);
          part(g, new THREE.BoxGeometry(0.12, 0.14, 10), M.accent, [3.15 * sx, 0.1, 0.5]);
          part(g, new THREE.BoxGeometry(0.14, 0.14, 2.2), M.accent, [4.7 * sx, 0.5, 7.0]);
          for (let i = 0; i < 3; i++) {
            part(g, new THREE.CylinderGeometry(0.7, 0.8, 0.5, 6), M.hullLight, [1.0 * sx, 1.15, 4.5 - i * 3.0]);
            part(g, new THREE.BoxGeometry(0.18, 0.18, 1.8), M.trim, [1.0 * sx, 1.4, 5.3 - i * 3.0]);
          }
          for (let i = 0; i < 8; i++) part(g, new THREE.BoxGeometry(0.1, 0.1, 0.1), M.window, [1.52 * sx, 0.4, 3 - i * 1.0]);
          nozzle(g, 1.6 * sx, 0.6, -11.3, 0.9);
          nozzle(g, 3.6 * sx, 0, -11.3, 0.62);
        }
      },
    },

    harvester: {
      name: 'Prospector Harvester', short: 'HRV', radius: 5.2, cost: 1000, buildTime: 14,
      harvester: { cargo: 300, rate: 30 },
      maxSpeed: 13, accel: 8, turnRate: 1.1,
      engines: [{ p: [1.3, 0.3, -4.9], s: 0.55 }, { p: [-1.3, 0.3, -4.9], s: 0.55 }],
      build(g) {
        part(g, new THREE.BoxGeometry(3.4, 1.6, 6.0), M.ochre, [0, 0.2, -1.2]);
        part(g, new THREE.BoxGeometry(2.4, 1.2, 2.0), M.hullLight, [0, 0.9, 2.4]); // cab
        part(g, new THREE.BoxGeometry(1.9, 0.25, 0.3), M.window, [0, 1.25, 3.42]);
        for (const sx of [1, -1]) {
          part(g, new THREE.CylinderGeometry(0.9, 0.9, 4.5, 6), M.hullDark, [2.3 * sx, 0, -1.4], alongZ); // ore pods
          part(g, new THREE.BoxGeometry(0.35, 0.35, 3.0), M.hull, [1.0 * sx, -0.2, 3.6]); // claw arms
          part(g, new THREE.BoxGeometry(0.8, 0.3, 0.3), M.hull, [0.7 * sx, -0.2, 5.1], [0, 0.5 * sx, 0]);
          part(g, new THREE.BoxGeometry(0.1, 0.1, 3.6), M.amber, [3.22 * sx, 0, -1.4]);
          nozzle(g, 1.3 * sx, 0.3, -4.5, 0.48);
        }
        part(g, new THREE.CylinderGeometry(0.5, 0.5, 0.4, 8), M.amber, [0, 1.1, -2.5]); // beacon
      },
    },
  };

  function buildHull(type, team = 'player', skin = 'default') {
    M = skin !== 'default' && SR.skins ? SR.skins.skinMats(team, skin) : mats(team);
    const def = HULLS[type];
    const g = new THREE.Group();
    g.userData.anim = def.build(g) || null;
    return g;
  }

  HULLS.pioneer = {
    name: 'Pioneer Constructor', short: 'CON', radius: 7, cost: 3500, buildTime: 30,
    maxSpeed: 12, accel: 6, turnRate: 0.9,
    engines: [{ p: [1.6, 0, -6.2], s: 0.6 }, { p: [-1.6, 0, -6.2], s: 0.6 }],
    build(g) {
      part(g, new THREE.BoxGeometry(5, 2.4, 11), M.hull, [0, 0, -0.5]);
      part(g, new THREE.BoxGeometry(3.4, 1.8, 3), M.hullLight, [0, 1.4, 3.6]);
      part(g, new THREE.BoxGeometry(2.6, 0.3, 0.2), M.window, [0, 1.8, 5.1]);
      // The folded hub it will unpack into.
      part(g, new THREE.CylinderGeometry(2.6, 3.2, 2.2, 8), M.hullDark, [0, 2.1, -1.8]);
      part(g, new THREE.TorusGeometry(3.6, 0.35, 4, 16), M.accent, [0, 2.4, -1.8], [HALF, 0, 0]);
      for (const sx of [1, -1]) {
        part(g, new THREE.BoxGeometry(1.2, 1.8, 8), M.hullDark, [3.1 * sx, -0.3, -1]);
        part(g, new THREE.BoxGeometry(0.1, 0.12, 6), M.amber, [3.72 * sx, 0.2, -1]);
        nozzle(g, 1.6 * sx, 0, -5.9, 0.55);
      }
    },
  };

  // Salvaged pirate design: a fast, sharp-nosed raider frigate.
  HULLS.corsair = {
    name: 'Corsair', short: 'COR', radius: 5.6, cost: 700, buildTime: 14,
    maxSpeed: 27, accel: 18, turnRate: 1.9,
    engines: [{ p: [1.2, 0.3, -5.4], s: 0.6 }, { p: [-1.2, 0.3, -5.4], s: 0.6 }],
    build(g) {
      part(g, new THREE.ConeGeometry(1.8, 11, 4), M.hull, [0, 0, 0.5], [HALF, 0, Math.PI / 4], [1, 1, 0.45]);
      part(g, new THREE.BoxGeometry(6.5, 0.3, 3.2), M.hullDark, [0, 0, -2.2]);
      for (const sx of [1, -1]) {
        part(g, new THREE.BoxGeometry(0.5, 1.4, 4), M.hullLight, [3.1 * sx, 0.3, -2.4], [0, 0, 0.3 * sx]);
        part(g, new THREE.BoxGeometry(0.1, 0.1, 3.6), M.accent, [3.4 * sx, 0.9, -2.4]);
        part(g, new THREE.CylinderGeometry(0.6, 0.6, 3.4, 6), M.hullDark, [1.2 * sx, 0.3, -3.6], alongZ);
        nozzle(g, 1.2 * sx, 0.3, -5.2, 0.55);
      }
      part(g, new THREE.OctahedronGeometry(0.5), M.window, [0, 0.55, 2.4], [0, 0, 0], [1, 0.5, 2]);
    },
  };

  // Precursor hull recovered from ruins: crystalline, ancient, enormous.
  HULLS.warden = {
    name: 'Precursor Warden', short: 'PRC', radius: 14, cost: 4200, buildTime: 45,
    maxSpeed: 12, accel: 6, turnRate: 0.7,
    engines: [{ p: [3, 0.5, -13], s: 1.1 }, { p: [-3, 0.5, -13], s: 1.1 }],
    build(g) {
      const crystal = new THREE.MeshStandardMaterial({ color: 0x1b2a33, metalness: 0.9, roughness: 0.2, flatShading: true, emissive: 0x062a2a, emissiveIntensity: 1 });
      const glowM = new THREE.MeshStandardMaterial({ color: 0x001510, emissive: 0x40ffd0, emissiveIntensity: 2.4, flatShading: true });
      part(g, new THREE.OctahedronGeometry(1), crystal, [0, 0, 0], [0, 0, 0], [6, 2.8, 15]);
      for (const sx of [1, -1]) {
        part(g, new THREE.OctahedronGeometry(1), crystal, [6 * sx, 0, -2], [0, 0.25 * sx, 0], [2.2, 1.6, 9]);
        part(g, new THREE.TetrahedronGeometry(2.4), crystal, [3 * sx, 0, 11], [0.6, 0.3 * sx, 0]);
        part(g, new THREE.BoxGeometry(0.15, 0.15, 14), glowM, [4.3 * sx, 1.2, 0]);
        nozzle(g, 3 * sx, 0.5, -12.6, 1.0);
      }
      const core = part(g, new THREE.IcosahedronGeometry(1.8, 0), glowM, [0, 2.6, 0]);
      const ring = part(g, new THREE.TorusGeometry(3.4, 0.25, 4, 24), glowM, [0, 2.6, 0], [HALF, 0, 0]);
      return (dt, t) => { core.rotation.y += dt; ring.rotation.z += dt * 0.5; ring.position.y = 2.6 + Math.sin(t * 1.5) * 0.4; };
    },
  };

  // ---------- monsters ----------
  HULLS.swarmer = {
    name: 'Void Swarmer', short: 'SWM', radius: 2.6, hidden: true, organic: true,
    maxSpeed: 38, accel: 55, turnRate: 5.5, engines: [],
    build(g) {
      part(g, new THREE.OctahedronGeometry(1), M.flesh, [0, 0, 0.3], [0, 0, 0], [0.9, 0.55, 2.2]);
      part(g, new THREE.OctahedronGeometry(0.35), M.bio, [0, 0.25, 1.9], [0, 0, 0], [1, 0.6, 1.4]);
      const wings = [];
      for (const sx of [1, -1]) {
        const pivot = new THREE.Group();
        pivot.position.set(0.5 * sx, 0.1, 0.2);
        part(pivot, new THREE.ConeGeometry(0.5, 2.6, 3), M.fleshDark, [1.2 * sx, 0, -0.4], [0, 0, -HALF * sx], [1, 1, 0.25]);
        part(pivot, new THREE.BoxGeometry(1.6, 0.06, 0.12), M.bio, [1.1 * sx, 0.1, -0.2]);
        g.add(pivot);
        wings.push(pivot);
      }
      const tail = new THREE.Group();
      tail.position.z = -1.7;
      part(tail, new THREE.ConeGeometry(0.35, 2.2, 4), M.flesh, [0, 0, -1.0], [-HALF, 0, 0]);
      part(tail, new THREE.OctahedronGeometry(0.22), M.bio, [0, 0, -2.1]);
      g.add(tail);
      return (dt, t, ship) => {
        const f = Math.sin(t * 14 + ship.phase);
        wings[0].rotation.z = f * 0.5;
        wings[1].rotation.z = -f * 0.5;
        tail.rotation.y = Math.sin(t * 7 + ship.phase) * 0.5;
      };
    },
  };

  HULLS.leviathan = {
    name: 'Void Leviathan', short: 'LVT', radius: 20, hidden: true, organic: true,
    maxSpeed: 9, accel: 4, turnRate: 0.45, engines: [],
    build(g) {
      const segs = [];
      const n = 9;
      for (let i = 0; i < n; i++) {
        const seg = new THREE.Group();
        const r = 6.5 * (1 - i / (n + 2)) + 1.2;
        seg.userData.z = 8 - i * r * 1.25;
        seg.position.z = seg.userData.z;
        part(seg, new THREE.IcosahedronGeometry(r, 0), i % 2 ? M.fleshDark : M.flesh, [0, 0, 0], [0, i, 0], [1.15, 0.7, 1]);
        for (const sx of [1, -1]) part(seg, new THREE.OctahedronGeometry(r * 0.16), M.bioTeal, [r * 0.95 * sx, r * 0.25, 0]);
        if (i % 2 === 0) part(seg, new THREE.ConeGeometry(r * 0.25, r * 1.2, 4), M.fleshDark, [0, r * 0.8, 0], [-0.4, 0, 0]);
        g.add(seg);
        segs.push(seg);
      }
      // Head: mandibles and a glowing maw.
      const head = segs[0];
      part(head, new THREE.SphereGeometry(2.2, 8, 6), M.bio, [0, 0, 6.5], [0, 0, 0], [1.4, 0.7, 0.5]);
      const jaws = [];
      for (const sx of [1, -1]) {
        jaws.push(part(head, new THREE.ConeGeometry(1.2, 9, 4), M.fleshDark, [4.5 * sx, -0.5, 8.5], [HALF, 0, 0.35 * sx]));
      }
      return (dt, t, ship) => {
        const speed = ship.vel.length() / ship.maxSpeed;
        segs.forEach((s, i) => {
          s.position.x = Math.sin(t * 1.3 - i * 0.6 + ship.phase) * (1.2 + i * 0.45) * (0.4 + speed);
          s.rotation.y = Math.cos(t * 1.3 - i * 0.6 + ship.phase) * 0.18;
          s.position.y = Math.sin(t * 0.9 - i * 0.5) * 0.6;
        });
        const open = 0.35 + Math.max(0, Math.sin(t * 2.5)) * 0.25;
        jaws[0].rotation.z = open; jaws[1].rotation.z = -open;
      };
    },
  };

  // ---------- combat stats ----------
  // Weapon mounts are in hull-local space (+Z forward). `arc` is the half-angle
  // a weapon can fire across: PI = turret, small = fixed forward (needs aiming).
  const PI = Math.PI;
  const COMBAT = {
    fighter: { hp: 60, shield: 30, engage: 16, dogfight: true, weapons: [
      { type: 'laser', p: [0, 0, 1.8], arc: 0.35, range: 40, dmg: 6, cd: 0.45 },
    ] },
    gunship: { hp: 180, shield: 80, engage: 55, weapons: [
      { type: 'cannon', p: [0.95, 0.4, -1.2], arc: PI, range: 62, dmg: 14, cd: 1.1, speed: 150 },
      { type: 'cannon', p: [-0.95, 0.4, -1.2], arc: PI, range: 62, dmg: 14, cd: 1.1, speed: 150 },
      { type: 'rail', p: [0, -0.1, 4.6], arc: 0.12, range: 125, dmg: 90, cd: 5, speed: 420 },
    ] },
    frigate: { hp: 520, shield: 260, engage: 62, weapons: [
      { type: 'cannon', p: [1.2, 0.95, 2.4], arc: PI, range: 78, dmg: 22, cd: 1.4, speed: 160 },
      { type: 'cannon', p: [-1.2, 0.95, 2.4], arc: PI, range: 78, dmg: 22, cd: 1.4, speed: 160 },
      { type: 'missile', p: [0, 1.2, -1.6], arc: PI, range: 115, dmg: 45, cd: 6, speed: 75 },
    ] },
    cruiser: { hp: 1600, shield: 700, engage: 78, weapons: [
      ...[1, -1].flatMap((sx) => [4.5, 1.5, -1.5].map((z) => (
        { type: 'cannon', p: [1.0 * sx, 1.4, z], arc: PI, range: 92, dmg: 26, cd: 1.6, speed: 170 }))),
      { type: 'lance', p: [0, 0, 13], arc: 0.1, range: 165, dmg: 380, cd: 12, charge: 1.6 },
    ] },
    harvester: { hp: 420, shield: 120, engage: 0, weapons: [], vision: 140 },
    pioneer: { hp: 900, shield: 300, engage: 0, weapons: [], vision: 170 },
    corsair: { hp: 460, shield: 220, engage: 60, weapons: [] },
    warden: { hp: 2600, shield: 1600, engage: 80, weapons: [], vision: 260 },
    swarmer: { hp: 90, shield: 0, engage: 4, dogfight: true, bounty: 40, weapons: [
      { type: 'bite', p: [0, 0, 2], arc: 0.8, range: 7, dmg: 12, cd: 0.8 },
    ] },
    leviathan: { hp: 4200, shield: 0, engage: 24, bounty: 2500, weapons: [
      { type: 'acid', p: [0, 2, 9], arc: 0.9, range: 115, dmg: 120, cd: 4, speed: 60, splash: 12 },
      { type: 'bite', p: [0, 0, 12], arc: 0.7, range: 32, dmg: 85, cd: 2.4 },
    ] },
  };
  for (const [k, c] of Object.entries(COMBAT)) {
    const h = HULLS[k];
    Object.assign(h, c);
    h.range = c.weapons.reduce((m, w) => Math.max(m, w.range), 0);
    h.sensor = Math.max(h.range * 1.6, 130);
    h.vision = c.vision || Math.max(h.sensor + 30, 160);
  }

  SR.HULLS = HULLS;
  SR.buildHull = buildHull;
  SR.shipMaterials = () => mats('player');
  SR.teamMaterials = mats;
})();
