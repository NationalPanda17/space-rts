// Structure definitions and low-poly models. Local +Z is the structure's
// "front" (shipyard exit, refinery dock). Builders return an optional animator.
(function () {
  'use strict';

  // Structures get their own glow materials so low power can dim them
  // without touching the ships.
  const M = {};
  function mats() {
    if (M.hull) return M;
    const ship = SR.shipMaterials();
    Object.assign(M, { hull: ship.hull, hullLight: ship.hullLight, hullDark: ship.hullDark, trim: ship.trim, ochre: ship.ochre });
    M.accent = ship.accent.clone();
    M.amber = ship.amber.clone();
    M.window = ship.window.clone();
    M.panel = new THREE.MeshStandardMaterial({
      color: 0x0c1c3a, emissive: 0x0b2a66, emissiveIntensity: 0.6, metalness: 0.9, roughness: 0.25, flatShading: true,
    });
    M.core = new THREE.MeshStandardMaterial({ color: 0x331100, emissive: 0xff7a1a, emissiveIntensity: 3.2, flatShading: true });
    M.base = { accent: M.accent.emissiveIntensity, amber: M.amber.emissiveIntensity, window: M.window.emissiveIntensity, core: M.core.emissiveIntensity, panel: M.panel.emissiveIntensity };
    return M;
  }

  // Power state drives how bright structure lights are (flicker when starved).
  function setPowerGlow(factor, time) {
    mats();
    const f = factor >= 1 ? 1 : 0.25 + 0.5 * factor * (0.7 + 0.3 * Math.sin(time * 9) * Math.sin(time * 3.3));
    for (const set of PAINTED) for (const k of ['accent', 'amber', 'window', 'core', 'panel']) if (set[k]) set[k].emissiveIntensity = M.base[k] * f;
  }

  // Player base paint: recoloured copies of the structure materials (skins.js),
  // registered so low-power flicker still reaches their lights.
  const PAINTED = [M];
  function paintedMats(id) {
    const L = SR.skins.liveryMats(M, 'struct', id);
    if (!PAINTED.includes(L)) PAINTED.push(L);
    return L;
  }

  const HALF = Math.PI / 2;
  function part(g, geo, mat, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(p[0], p[1], p[2]);
    m.rotation.set(r[0], r[1], r[2]);
    m.scale.set(s[0], s[1], s[2]);
    g.add(m);
    return m;
  }
  function glow(g, p, size, color) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({
      map: SR.util.glowTexture(), color, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
    }));
    s.position.set(p[0], p[1], p[2]);
    s.scale.setScalar(size);
    g.add(s);
    return s;
  }

  const STRUCTURES = {
    hub: {
      name: 'Command Hub', short: 'HUB', cost: 4000, power: 30, buildTime: 45, radius: 21, buildRadius: 170,
      desc: 'Base core. Big build radius, accepts ore.',
      dropoff: { rate: 50, dock: [0, 0, 30] },
      build(g) {
        part(g, new THREE.CylinderGeometry(5, 6.5, 6, 8), M.hull);
        part(g, new THREE.CylinderGeometry(2.5, 5, 2.5, 8), M.hullLight, [0, 4.2, 0]);
        const beacon = part(g, new THREE.OctahedronGeometry(0.9), M.accent, [0, 6.2, 0]);
        const ring = new THREE.Group();
        part(ring, new THREE.TorusGeometry(17, 1.5, 6, 24), M.hullDark, [0, 0, 0], [HALF, 0, 0]);
        part(ring, new THREE.TorusGeometry(17, 0.14, 4, 48), M.accent, [0, 1.3, 0], [HALF, 0, 0]);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2;
          part(ring, new THREE.BoxGeometry(12, 0.8, 1.4), M.hull, [Math.cos(a) * 11, 0, Math.sin(a) * 11], [0, -a, 0]);
          part(ring, new THREE.BoxGeometry(4, 2.6, 4), M.hullLight, [Math.cos(a + 0.4) * 17, 0, Math.sin(a + 0.4) * 17], [0, -a, 0]);
        }
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * Math.PI * 2;
          part(ring, new THREE.BoxGeometry(0.4, 0.4, 0.4), M.window, [Math.cos(a) * 18.4, 0.3, Math.sin(a) * 18.4]);
        }
        g.add(ring);
        part(g, new THREE.BoxGeometry(2, 1.2, 12), M.hullDark, [0, -1.5, 19]); // dock arm
        part(g, new THREE.BoxGeometry(6, 0.3, 4), M.trim, [0, -1.2, 26]); // dock pad
        for (const sx of [1, -1]) part(g, new THREE.BoxGeometry(0.5, 0.3, 0.5), M.amber, [2.8 * sx, -0.9, 27.5]);
        const halo = glow(g, [0, 6.2, 0], 9, new THREE.Color(0.2, 0.7, 1.0));
        return (dt, t) => {
          ring.rotation.y += dt * 0.08;
          halo.scale.setScalar(6 + (0.6 + 0.4 * Math.sin(t * 2.2)) * 6);
          beacon.rotation.y += dt;
        };
      },
    },

    solar: {
      name: 'Solar Array', short: 'SOL', cost: 300, power: 25, buildTime: 8, radius: 9, buildRadius: 60,
      desc: 'Cheap power.',
      build(g) {
        part(g, new THREE.CylinderGeometry(1.2, 1.8, 1.5, 6), M.hullDark, [0, -0.5, 0]);
        part(g, new THREE.CylinderGeometry(0.35, 0.35, 4, 6), M.hull, [0, 1.5, 0]);
        const head = new THREE.Group();
        head.position.y = 3.5;
        part(head, new THREE.BoxGeometry(16, 0.25, 0.6), M.hull);
        for (const sx of [1, -1]) {
          for (let i = 0; i < 2; i++) {
            const x = sx * (2.6 + i * 3.4);
            part(head, new THREE.BoxGeometry(3.1, 0.12, 6), M.panel, [x, 0.1, 0]);
            part(head, new THREE.BoxGeometry(0.08, 0.14, 6), M.accent, [x + 1.55, 0.1, 0]);
          }
        }
        g.add(head);
        return (dt, t) => { head.rotation.x = 0.25 + Math.sin(t * 0.1) * 0.05; };
      },
    },

    reactor: {
      name: 'Fusion Reactor', short: 'RCT', cost: 1000, power: 80, buildTime: 20, radius: 11, buildRadius: 60,
      desc: 'Lots of power, pricey.',
      build(g) {
        part(g, new THREE.CylinderGeometry(9, 10, 2, 8), M.hullDark, [0, -1, 0]);
        const core = part(g, new THREE.IcosahedronGeometry(3, 0), M.core, [0, 3, 0]);
        const cage = new THREE.Group();
        cage.position.y = 3;
        part(cage, new THREE.TorusGeometry(5, 0.4, 4, 16), M.hull, [0, 0, 0], [HALF, 0, 0]);
        part(cage, new THREE.TorusGeometry(5, 0.4, 4, 16), M.hull, [0, 0, 0], [0, 0, 0]);
        part(cage, new THREE.TorusGeometry(5, 0.4, 4, 16), M.hull, [0, 0, 0], [0, HALF, 0]);
        g.add(cage);
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
          part(g, new THREE.BoxGeometry(1.4, 6, 1.4), M.hull, [Math.cos(a) * 7.5, 1.5, Math.sin(a) * 7.5]);
          part(g, new THREE.BoxGeometry(0.4, 0.4, 0.4), M.amber, [Math.cos(a) * 7.5, 4.7, Math.sin(a) * 7.5]);
        }
        const halo = glow(g, [0, 3, 0], 14, new THREE.Color(1.4, 0.55, 0.15));
        return (dt, t) => {
          cage.rotation.y += dt * 0.6;
          cage.rotation.x += dt * 0.25;
          core.rotation.y -= dt * 0.4;
          halo.scale.setScalar(12 + Math.sin(t * 3) * 2);
        };
      },
    },

    refinery: {
      name: 'Ore Refinery', short: 'REF', cost: 1400, power: -20, buildTime: 18, radius: 13, buildRadius: 70,
      desc: 'Fast ore drop-off. Build near fields.',
      dropoff: { rate: 150, dock: [0, 0, 22] },
      build(g) {
        part(g, new THREE.BoxGeometry(14, 4, 12), M.ochre, [0, 0, -3]);
        part(g, new THREE.BoxGeometry(10, 3, 8), M.hullDark, [0, 3, -4]);
        for (const sx of [1, -1]) {
          part(g, new THREE.CylinderGeometry(2.4, 2.4, 9, 8), M.hull, [5.5 * sx, 2.5, -6], [0, 0, 0]);
          part(g, new THREE.CylinderGeometry(2.5, 2.5, 0.3, 8), M.amber, [5.5 * sx, 4.5, -6]);
        }
        part(g, new THREE.BoxGeometry(6, 1, 10), M.hull, [0, -1, 8]); // intake ramp
        part(g, new THREE.BoxGeometry(7, 0.3, 5), M.trim, [0, -1.2, 16]); // pad
        for (const sx of [1, -1]) {
          part(g, new THREE.BoxGeometry(0.4, 0.4, 9), M.amber, [3.3 * sx, -0.4, 8]);
        }
        const hopper = part(g, new THREE.CylinderGeometry(3, 1.5, 3, 6), M.hullLight, [0, 3, 4]);
        const smoke = glow(g, [0, 6, -6], 8, new THREE.Color(0.9, 0.5, 0.15));
        return (dt, t) => {
          hopper.rotation.y += dt * 0.5;
          smoke.material.opacity = 0.4 + 0.3 * Math.sin(t * 1.7);
        };
      },
    },

    shipyard: {
      name: 'Shipyard', short: 'YRD', cost: 1600, power: -25, buildTime: 24, radius: 20, buildRadius: 70,
      desc: 'Builds ships. Right-click to set rally.',
      exit: [0, 0, 30],
      build(g) {
        part(g, new THREE.BoxGeometry(18, 1, 36), M.hullDark, [0, -2, 0]); // keel slab
        part(g, new THREE.BoxGeometry(18, 6, 4), M.hull, [0, 1, -17]); // back wall
        for (const sx of [1, -1]) {
          part(g, new THREE.BoxGeometry(1.5, 8, 34), M.hull, [9 * sx, 2, 0]); // side gantries
          part(g, new THREE.BoxGeometry(0.2, 0.2, 32), M.accent, [8.2 * sx, 5.8, 0]);
          for (let i = 0; i < 5; i++) part(g, new THREE.BoxGeometry(0.6, 0.6, 0.6), M.window, [8.1 * sx, 3, -14 + i * 7]);
        }
        const cranes = [];
        for (let i = 0; i < 3; i++) {
          const c = part(g, new THREE.BoxGeometry(18.5, 0.8, 1.2), M.hullLight, [0, 6.6, -10 + i * 10]);
          cranes.push(c);
        }
        for (const sx of [1, -1]) part(g, new THREE.BoxGeometry(0.6, 0.6, 0.6), M.amber, [9 * sx, 6.5, 17.5]);
        return (dt, t, s) => {
          const busy = s && s.queue && s.queue.length && s.built;
          cranes.forEach((c, i) => {
            const target = busy ? Math.sin(t * 0.7 + i * 2) * 13 : -10 + i * 10;
            c.position.z += (target - c.position.z) * Math.min(1, dt * 2);
          });
        };
      },
    },

    pylon: {
      name: 'Relay Pylon', short: 'PYL', cost: 200, power: -3, buildTime: 6, radius: 4, buildRadius: 130,
      desc: 'Cheap. Extends build range.',
      build(g) {
        part(g, new THREE.CylinderGeometry(2, 3, 1.2, 6), M.hullDark, [0, -1, 0]);
        part(g, new THREE.CylinderGeometry(0.3, 0.9, 12, 6), M.hull, [0, 5, 0]);
        const ring = part(g, new THREE.TorusGeometry(2.2, 0.15, 4, 24), M.accent, [0, 8, 0], [HALF, 0, 0]);
        part(g, new THREE.OctahedronGeometry(0.7), M.accent, [0, 11.5, 0]);
        const halo = glow(g, [0, 11.5, 0], 6, new THREE.Color(0.2, 0.8, 1.2));
        return (dt, t) => {
          ring.position.y = 6 + Math.sin(t * 1.5) * 2.5;
          halo.scale.setScalar(5 + Math.sin(t * 2.5) * 1.5);
        };
      },
    },
  };

  // ---------- defenses and hostile structures ----------
  STRUCTURES.turret = {
    name: 'Defense Turret', short: 'DEF', cost: 650, power: -10, buildTime: 12, radius: 6, buildRadius: 40,
    desc: 'Twin cannons. Guards your base.',
    build(g) {
      part(g, new THREE.CylinderGeometry(4.5, 5.5, 2, 8), M.hullDark, [0, -0.5, 0]);
      part(g, new THREE.CylinderGeometry(2.4, 3.2, 2.4, 8), M.hull, [0, 1.6, 0]);
      const head = new THREE.Group();
      head.position.y = 3.4;
      part(head, new THREE.BoxGeometry(3.6, 1.6, 3.4), M.hullLight);
      for (const sx of [1, -1]) {
        part(head, new THREE.BoxGeometry(0.5, 0.5, 4.5), M.trim, [0.9 * sx, 0.2, 2.6]);
        part(head, new THREE.BoxGeometry(0.2, 0.2, 0.3), M.accent, [0.9 * sx, 0.2, 4.9]);
      }
      part(head, new THREE.BoxGeometry(1.2, 0.3, 0.2), M.window, [0, 0.5, 1.75]);
      g.add(head);
      return (dt, t, st) => {
        // Swing the head toward whatever the guns are shooting at (local yaw).
        const want = st && st.aim != null ? st.aim - st.rot : head.rotation.y + dt * 0.3;
        let d = (want - head.rotation.y) % (Math.PI * 2);
        if (d > Math.PI) d -= Math.PI * 2;
        if (d < -Math.PI) d += Math.PI * 2;
        head.rotation.y += Math.max(-dt * 3, Math.min(dt * 3, d));
      };
    },
  };

  STRUCTURES.outpost = {
    name: 'Pirate Outpost', short: 'PIR', hidden: true, cost: 0, power: 0, buildTime: 1, radius: 24, buildRadius: 0,
    build(g, opts = {}) {
      // Painted in the owning clan's colours (skins.js); plain pirate colours otherwise.
      const P = opts.skin ? SR.skins.skinMats('pirate', opts.skin) : SR.teamMaterials('pirate');
      const ec = (opts.skin && SR.skins.engineColor(opts.skin)) || new THREE.Color(2.6, 0.5, 0.2);
      // A gutted asteroid with bolted-on scrap.
      // The asteroid takes on the clan's hull colour, with its pattern faintly
      // weathered into the stone.
      const rockMat = new THREE.MeshStandardMaterial({ color: 0x4a403a, roughness: 0.95, flatShading: true });
      const clan = opts.skin && SR.SKINS[opts.skin];
      if (clan && clan.colors) {
        rockMat.color.lerp(new THREE.Color(clan.colors.hull), 0.5);
        const p = clan.pattern;
        if (p) {
          rockMat.userData.pattern = {
            uPatType: { value: SR.skins.PAT[p.type] || 0 },
            uPatColor: { value: new THREE.Color(p.color).lerp(rockMat.color, 0.25) },
            uPatColor2: { value: new THREE.Color(p.color2 != null ? p.color2 : p.color).lerp(rockMat.color, 0.25) },
            uPatScale: { value: (p.scale || 1) * 0.6 },
            uPatStrength: { value: (p.strength != null ? p.strength : 1) * 0.45 },
            uPatGlow: { value: 0 },
          };
        }
      }
      const rock = part(g, new THREE.IcosahedronGeometry(14, 0), rockMat, [0, -2, 0], [0.3, 0.5, 0], [1.3, 0.6, 1.1]);
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        part(g, new THREE.BoxGeometry(6, 3, 4), i % 2 ? P.hull : P.hullDark, [Math.cos(a) * 15, 2, Math.sin(a) * 13], [0, -a, 0.2]);
        part(g, new THREE.BoxGeometry(0.6, 0.6, 0.6), P.accent, [Math.cos(a) * 17, 4, Math.sin(a) * 15]);
      }
      part(g, new THREE.CylinderGeometry(0.4, 0.6, 16, 5), P.hull, [3, 10, 2], [0.2, 0, 0.15]);
      // Clan banner: painted plate with a glowing trim stripe.
      part(g, new THREE.BoxGeometry(5.5, 3.4, 0.25), P.hullLight, [3.7, 15.6, 2.8], [0, 0.6, 0]);
      part(g, new THREE.BoxGeometry(5.5, 0.5, 0.3), P.accent, [3.7, 13.7, 2.8], [0, 0.6, 0]);
      part(g, new THREE.BoxGeometry(1.4, 3.4, 0.3), P.ochre, [1.6, 15.6, 4.2], [0, 0.6, 0]);
      // Clan-coloured armour plates bolted round the rock.
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2 + 0.6;
        part(g, new THREE.BoxGeometry(7, 0.6, 5), P.ochre, [Math.cos(a) * 9, 5.5, Math.sin(a) * 8], [0.25, -a, 0]);
      }
      const dock = part(g, new THREE.TorusGeometry(7, 0.8, 4, 10), P.hullDark, [0, 6, 0], [HALF, 0, 0]);
      const halo = glow(g, [0, 8, 0], 18, ec.clone().multiplyScalar(0.5));
      return (dt, t) => {
        dock.rotation.z += dt * 0.2;
        rock.rotation.y += dt * 0.02;
        halo.material.opacity = 0.6 + 0.4 * Math.sin(t * 3);
      };
    },
  };

  STRUCTURES.hive = {
    name: 'Void Hive', short: 'HIV', hidden: true, cost: 0, power: 0, buildTime: 1, radius: 16, buildRadius: 0,
    build(g, opts = {}) {
      const T = opts.skin ? SR.skins.skinMats('monster', opts.skin) : SR.teamMaterials('monster');
      const sg = opts.skin && SR.skins.glowColor(opts.skin);
      const pods = [];
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const r = i === 0 ? 0 : 8;
        const pod = part(g, new THREE.IcosahedronGeometry(i === 0 ? 7 : 4, 0), i % 2 ? T.flesh : T.fleshDark,
          [Math.cos(a) * r, i === 0 ? 2 : 0, Math.sin(a) * r], [i, i * 2, 0], [1, 1.3, 1]);
        pods.push(pod);
        part(g, new THREE.OctahedronGeometry(i === 0 ? 1.6 : 0.8), T.bio, [Math.cos(a) * r, i === 0 ? 10 : 5, Math.sin(a) * r]);
      }
      const halo = glow(g, [0, 6, 0], 30, sg ? sg.multiplyScalar(0.45) : new THREE.Color(1.2, 0.15, 1.0));
      return (dt, t) => {
        pods.forEach((p, i) => p.scale.setScalar(1 + Math.sin(t * 1.6 + i) * 0.06));
        halo.material.opacity = 0.35 + 0.25 * Math.sin(t * 1.1);
      };
    },
  };

  STRUCTURES.radar = {
    name: 'Sensor Array', short: 'SEN', cost: 900, power: -15, buildTime: 14, radius: 8, buildRadius: 60,
    desc: 'Huge sensor range. Pierces the fog.', vision: 650,
    build(g) {
      part(g, new THREE.CylinderGeometry(3.5, 4.5, 2, 6), M.hullDark, [0, -0.5, 0]);
      part(g, new THREE.CylinderGeometry(0.5, 0.8, 7, 6), M.hull, [0, 3, 0]);
      const dish = new THREE.Group();
      dish.position.y = 7;
      part(dish, new THREE.SphereGeometry(5, 10, 4, 0, Math.PI * 2, 0, 0.9), M.hullLight, [0, 0, 0], [-1.1, 0, 0]);
      part(dish, new THREE.CylinderGeometry(0.15, 0.15, 5, 4), M.trim, [0, 0.6, 2.2], [1.1, 0, 0]);
      part(dish, new THREE.OctahedronGeometry(0.5), M.accent, [0, 1.6, 4.4]);
      g.add(dish);
      const halo = glow(g, [0, 9, 0], 5, new THREE.Color(0.2, 0.9, 1.3));
      return (dt, t) => {
        dish.rotation.y += dt * 0.6;
        halo.material.opacity = 0.5 + 0.5 * Math.max(0, Math.sin(t * 4));
      };
    },
  };

  STRUCTURES.gate = {
    name: 'Jump Gate', short: 'GTE', cost: 2500, power: -30, buildTime: 30, radius: 16, buildRadius: 60, passable: true,
    desc: 'Link two gates; fleets route through them.',
    build(g) {
      const ring = part(g, new THREE.TorusGeometry(12, 1.6, 6, 24), M.hullDark, [0, 1, 0], [HALF, 0, 0]);
      part(g, new THREE.TorusGeometry(12, 0.25, 4, 48), M.accent, [0, 2.4, 0], [HALF, 0, 0]);
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        part(g, new THREE.BoxGeometry(3, 3, 4), M.hull, [Math.cos(a) * 12, 1, Math.sin(a) * 12], [0, -a, 0]);
        part(g, new THREE.BoxGeometry(0.5, 0.5, 0.5), M.amber, [Math.cos(a) * 13.8, 2.8, Math.sin(a) * 13.8]);
      }
      // The event horizon: a flat swirling disc, bright only when linked.
      const disc = part(g, new THREE.CircleGeometry(10.5, 40), new THREE.MeshBasicMaterial({
        color: new THREE.Color(0.2, 0.6, 1.4), transparent: true, opacity: 0.0, blending: THREE.AdditiveBlending, depthWrite: false,
      }), [0, 1.2, 0], [-HALF, 0, 0]);
      const swirl = glow(g, [0, 2, 0], 22, new THREE.Color(0.3, 0.8, 1.6));
      return (dt, t, st) => {
        const on = st && st.link != null && st.built;
        disc.material.opacity += ((on ? 0.55 + 0.15 * Math.sin(t * 3) : 0.04) - disc.material.opacity) * Math.min(1, dt * 3);
        swirl.material.opacity = disc.material.opacity * 1.4;
        swirl.material.rotation += dt * 0.8;
        ring.rotation.z += dt * 0.05;
      };
    },
  };

  STRUCTURES.station = {
    name: 'Free Trade Station', short: 'NTR', hidden: true, cost: 0, power: 0, buildTime: 1, radius: 22, buildRadius: 0,
    desc: 'Neutral. Buys ore, repairs ships nearby.', vision: 0,
    dropoff: { rate: 90, dock: [0, 0, 34] },
    build(g, opts = {}) {
      // Painted in the owning guild's livery; its own copies of the light
      // materials, so a station never dims when the player's power runs low.
      const L = opts.skin ? SR.skins.liveryMats(M, 'station', opts.skin) : M;
      const lg = (opts.skin && SR.skins.liveryGlow(opts.skin)) || new THREE.Color(1.4, 1.1, 0.5);
      part(g, new THREE.CylinderGeometry(3, 3, 30, 8), L.hullLight, [0, 2, 0], [HALF, 0, 0]);
      part(g, new THREE.SphereGeometry(6, 10, 6), L.hull, [0, 2, 0], [0, 0, 0], [1, 0.7, 1]);
      const rings = [];
      for (const z of [-9, 9]) {
        const r = new THREE.Group();
        r.position.set(0, 2, z);
        part(r, new THREE.TorusGeometry(10, 1.1, 6, 20), L.hullDark);
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * Math.PI * 2;
          part(r, new THREE.BoxGeometry(0.6, 0.6, 0.6), i % 3 ? L.window : L.amber, [Math.cos(a) * 11.2, Math.sin(a) * 11.2, 0]);
        }
        g.add(r);
        rings.push(r);
      }
      part(g, new THREE.BoxGeometry(8, 0.4, 6), L.trim, [0, -0.5, 26]);
      for (const sx of [1, -1]) part(g, new THREE.BoxGeometry(0.6, 0.4, 0.6), L.amber, [3.8 * sx, 0, 28.5]);
      const halo = glow(g, [0, 4, 0], 26, lg);
      return (dt, t) => {
        rings[0].rotation.z += dt * 0.25;
        rings[1].rotation.z -= dt * 0.25;
        halo.material.opacity = 0.35 + 0.15 * Math.sin(t * 0.8);
      };
    },
  };

  // Shared base materials for wrecks (liveries clone and recolour them).
  let _wreck = null;
  function wreckBase() {
    if (_wreck) return _wreck;
    _wreck = {
      dead: new THREE.MeshStandardMaterial({ color: 0x3a3d44, metalness: 0.6, roughness: 0.6, flatShading: true }),
      burnt: new THREE.MeshStandardMaterial({ color: 0x1c1a1a, metalness: 0.3, roughness: 0.9, flatShading: true }),
      amber: M.amber.clone(),
    };
    return _wreck;
  }

  STRUCTURES.derelict = {
    name: 'Derelict Hulk', short: 'DRL', hidden: true, cost: 0, power: 0, buildTime: 1, radius: 12, buildRadius: 0, vision: 0,
    desc: 'An old wreck. Fly a ship close to salvage it.',
    build(g, opts = {}) {
      // Faded paint of whoever flew it (skins.js WRECKS).
      const W = opts.skin ? SR.skins.liveryMats(wreckBase(), 'wreck', opts.skin) : wreckBase();
      const dead = W.dead, burnt = W.burnt;
      part(g, new THREE.BoxGeometry(5, 3.2, 16), dead, [0, 0, 2], [0.15, 0.3, 0.4]);
      part(g, new THREE.BoxGeometry(9, 1.2, 5), burnt, [1, 0.5, -6], [0.3, 0.6, -0.2]);
      part(g, new THREE.CylinderGeometry(1.6, 2.4, 7, 6), dead, [-4, -0.5, -9], [1.2, 0.2, 0.6]);
      part(g, new THREE.BoxGeometry(2, 2, 2), burnt, [6, -1, 6], [0.5, 1, 0.3]);
      part(g, new THREE.BoxGeometry(1.4, 1, 1.6), burnt, [-6, 0.5, 9], [1, 0.4, 0.8]);
      const light = part(g, new THREE.BoxGeometry(0.4, 0.4, 0.4), W.amber, [1.8, 1.8, 4]);
      return (dt, t, st) => {
        // A dying beacon, until someone strips it.
        light.visible = !(st && st.looted) && Math.sin(t * 2.3) > 0.2 && Math.sin(t * 7.1) > -0.6;
        g.rotation.y += dt * 0.01;
      };
    },
  };

  STRUCTURES.lab = {
    name: 'Research Lab', short: 'LAB', cost: 1500, power: -20, buildTime: 20, radius: 10, buildRadius: 60,
    desc: 'Researches new tech. More labs = faster research.',
    build(g) {
      part(g, new THREE.CylinderGeometry(8, 9, 2, 10), M.hullDark, [0, -0.5, 0]);
      part(g, new THREE.SphereGeometry(6, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), M.hullLight, [0, 0.5, 0]);
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2;
        part(g, new THREE.BoxGeometry(0.5, 0.5, 0.5), M.window, [Math.cos(a) * 6.2, 1.6, Math.sin(a) * 6.2]);
      }
      const core = part(g, new THREE.IcosahedronGeometry(1.4, 0), M.accent, [0, 8.5, 0]);
      const rings = [0, 1].map((i) => part(g, new THREE.TorusGeometry(2.6 + i, 0.12, 4, 24), M.accent, [0, 8.5, 0]));
      part(g, new THREE.CylinderGeometry(0.25, 0.4, 3, 6), M.hull, [0, 6.6, 0]);
      const halo = glow(g, [0, 8.5, 0], 7, new THREE.Color(0.4, 1.0, 1.6));
      return (dt, t) => {
        const busy = SR.research && SR.research.current;
        const k = busy ? 1 : 0.2;
        core.rotation.y += dt * 2 * k;
        rings[0].rotation.x += dt * 1.3 * k; rings[1].rotation.y += dt * 1.1 * k;
        halo.material.opacity = busy ? 0.6 + 0.4 * Math.sin(t * 5) : 0.25;
      };
    },
  };

  STRUCTURES.ruins = {
    name: 'Ancient Ruins', short: 'ANC', hidden: true, cost: 0, power: 0, buildTime: 1, radius: 18, buildRadius: 0, vision: 0,
    desc: 'Precursor ruins. Keep a ship nearby to decode them.',
    build(g, opts = {}) {
      // Built in the stone and glyph light of the civilisation that left them (skins.js CIVS).
      const civ = opts.skin && SR.SKINS[opts.skin];
      const stone = new THREE.MeshStandardMaterial({ color: civ ? civ.stone : 0x3b3f46, metalness: 0.3, roughness: 0.8, flatShading: true });
      const glyph = new THREE.MeshStandardMaterial({ color: 0x001510, emissive: civ ? civ.glyph : 0x40ffd0, emissiveIntensity: 2, flatShading: true });
      if (civ && civ.pattern) {
        const p = civ.pattern;
        stone.userData.pattern = {
          uPatType: { value: SR.skins.PAT[p.type] || 0 },
          uPatColor: { value: new THREE.Color(p.color) },
          uPatColor2: { value: new THREE.Color(p.color2 != null ? p.color2 : p.color) },
          uPatScale: { value: p.scale || 1 },
          uPatStrength: { value: p.strength != null ? p.strength : 1 },
          uPatGlow: { value: p.glow || 0 },
        };
      }
      for (let i = 0; i < 7; i++) {
        const a = (i / 7) * Math.PI * 2;
        const h = 6 + (i * 37 % 7);
        part(g, new THREE.BoxGeometry(2.2, h, 2.2), stone, [Math.cos(a) * 13, h / 2 - 1, Math.sin(a) * 13], [0.1 * (i % 3 - 1), a, 0.12 * (i % 2)]);
        part(g, new THREE.BoxGeometry(0.4, 1.2, 0.1), glyph, [Math.cos(a) * 11.85, h * 0.6, Math.sin(a) * 11.85], [0, -a + Math.PI / 2, 0]);
      }
      part(g, new THREE.CylinderGeometry(7, 8, 1.5, 7), stone, [0, -0.8, 0]);
      const mono = part(g, new THREE.OctahedronGeometry(3), glyph, [0, 6, 0], [0, 0, 0], [0.6, 1.6, 0.6]);
      const halo = glow(g, [0, 6, 0], 20, civ && civ.glow ? new THREE.Color(...civ.glow) : new THREE.Color(0.3, 1.6, 1.2));
      return (dt, t, st) => {
        const awake = st && st.prog > 0 && !st.looted;
        mono.rotation.y += dt * (awake ? 2 : 0.2);
        mono.position.y = 6 + Math.sin(t) * 0.5;
        halo.material.opacity = st && st.looted ? 0.1 : awake ? 0.7 + 0.3 * Math.sin(t * 8) : 0.3;
      };
    },
  };

  // Durability and guns for every structure.
  const SCOMBAT = {
    hub: { hp: 5000, vision: 320 }, solar: { hp: 700 }, reactor: { hp: 1400 }, refinery: { hp: 2200 },
    shipyard: { hp: 2400 }, pylon: { hp: 400, vision: 200 }, radar: { hp: 800 }, gate: { hp: 3000 },
    station: { hp: 99999 }, derelict: { hp: 99999 }, ruins: { hp: 99999 }, lab: { hp: 1500 },
    turret: { hp: 1100, vision: 200, weapons: [
      { type: 'cannon', p: [0.9, 3.6, 5], arc: Math.PI, range: 98, dmg: 24, cd: 1.2, speed: 180 },
      { type: 'cannon', p: [-0.9, 3.6, 5], arc: Math.PI, range: 98, dmg: 24, cd: 1.2, speed: 180 },
    ] },
    outpost: { hp: 4500, bounty: 4000, weapons: [
      { type: 'cannon', p: [12, 4, 0], arc: Math.PI, range: 100, dmg: 22, cd: 1.3, speed: 160 },
      { type: 'cannon', p: [-12, 4, 0], arc: Math.PI, range: 100, dmg: 22, cd: 1.3, speed: 160 },
      { type: 'missile', p: [0, 10, 0], arc: Math.PI, range: 140, dmg: 50, cd: 5, speed: 75 },
    ] },
    hive: { hp: 3000, bounty: 2500, weapons: [
      { type: 'acid', p: [0, 10, 0], arc: Math.PI, range: 90, dmg: 70, cd: 3.5, speed: 55, splash: 10 },
    ] },
  };
  for (const [k, c] of Object.entries(SCOMBAT)) {
    Object.assign(STRUCTURES[k], { weapons: [], vision: STRUCTURES[k].vision != null ? STRUCTURES[k].vision : 130 }, c);
    STRUCTURES[k].range = STRUCTURES[k].weapons.reduce((m, w) => Math.max(m, w.range), 0);
  }

  // Build a model. With `override`, every mesh uses that one material (holograms, ghosts).
  function buildStructure(type, override, opts) {
    mats();
    const g = new THREE.Group();
    let anim;
    if (opts && opts.paint && opts.paint !== 'default') {
      // Builders read the shared M; swap the painted set in for this one build.
      const saved = Object.assign({}, M);
      Object.assign(M, paintedMats(opts.paint));
      try { anim = STRUCTURES[type].build(g, opts) || null; } finally { Object.assign(M, saved); }
    } else {
      anim = STRUCTURES[type].build(g, opts || {}) || null;
    }
    if (override) {
      g.traverse((o) => {
        if (o.isMesh) o.material = override;
        if (o.isSprite) o.visible = false;
      });
    }
    return { group: g, anim };
  }

  function holoMaterial(color) {
    return new THREE.MeshBasicMaterial({
      color, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false,
    });
  }

  SR.STRUCTURES = STRUCTURES;
  SR.buildStructure = buildStructure;
  SR.holoMaterial = holoMaterial;
  SR.setPowerGlow = setPowerGlow;
  SR.structureMaterials = mats;
})();
