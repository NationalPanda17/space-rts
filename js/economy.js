// Economy: credits, ore nodes in the asteroid fields, and harvester AI.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;

  // ---------- credits ----------
  SR.econ = {
    spend(n) {
      if (S.credits < n) { SR.hud.radio('Insufficient credits.'); return false; }
      S.credits -= n;
      return true;
    },
    earn(n) { S.credits += n; },
  };

  // ---------- ore ----------
  // Each node is a cluster of glowing crystals. Nodes shrink as they're mined
  // and slowly regrow, so fields recover if left alone.
  const REGROW = 1.5; // ore / second / node
  const MAX_CRYSTALS = 2000;

  // Ore colour for a field, from the geology at its centre (skins.js ROCKS).
  const oreOf = (f) => new THREE.Color(SR.ROCKS[SR.skins.rockAt(f.x, f.z)].ore.color);

  class OreField {
    constructor(scene, seed) {
      const rand = U.rng(seed * 7 + 3);
      this.nodes = [];
      this.byId = new Map();
      this.nextId = 0;
      // Ore colour comes per crystal (instance colour) from its field's geology, and
      // tints the glow as well as the body.
      const mat = new THREE.MeshStandardMaterial({
        color: 0x5a5a5a, emissive: 0xffffff, emissiveIntensity: 1.25, roughness: 0.3, metalness: 0.2, flatShading: true,
      });
      const styled = mat.onBeforeCompile;
      mat.onBeforeCompile = function (shader, r) {
        styled.call(this, shader, r);
        shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>',
          '#include <emissivemap_fragment>\n#ifdef USE_COLOR\ntotalEmissiveRadiance *= vColor.rgb;\n#endif');
      };
      mat.customProgramCacheKey = () => 'ore-glow-v2'; // fragment side sees instance colour as USE_COLOR
      this.mesh = new THREE.InstancedMesh(new THREE.OctahedronGeometry(1, 0), mat, MAX_CRYSTALS);
      this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_CRYSTALS * 3), 3);
      this.mesh.count = 0;
      this.mesh.frustumCulled = false;
      scene.add(this.mesh);

      for (const f of SR.FIELDS) {
        const n = 10 + ((rand() * 6) | 0);
        for (let i = 0; i < n; i++) {
          const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * f.spread * 0.9;
          const max = Math.round(1500 + rand() * 2500);
          const node = { id: this.nextId++, home: true, x: f.x + Math.cos(a) * r * 1.3, z: f.z + Math.sin(a) * r * 0.8, amount: max, max, crystals: [], ore: oreOf(f) };
          const k = 4 + ((rand() * 5) | 0);
          for (let c = 0; c < k && this.mesh.count < MAX_CRYSTALS; c++) {
            node.crystals.push({
              index: this.mesh.count++,
              dx: (rand() - 0.5) * 7, dz: (rand() - 0.5) * 7, y: -1 + rand() * 1.5,
              s: 0.8 + rand() * 1.6, tilt: (rand() - 0.5) * 0.8, spin: rand() * 6,
            });
          }
          this.nodes.push(node);
          this.byId.set(node.id, node);
        }
      }
      this.dirty = true;
      this._m = new THREE.Matrix4();
      this._q = new THREE.Quaternion();
      this._e = new THREE.Euler();
      this._p = new THREE.Vector3();
      this._s = new THREE.Vector3();
      this._t = 0;
      this.relayout(); // assigns slots and per-field ore colours
    }

    get(id) { return id == null ? null : this.byId.get(id) || null; }

    // Sector streaming: add a field's nodes (deterministic from `rand`), or drop them.
    addField(f, rand, keyPrefix, amounts) {
      const n = f.nodes;
      const added = [];
      for (let i = 0; i < n; i++) {
        const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * f.spread * 0.9;
        const max = Math.round(f.rich * (1500 + rand() * 2500));
        const key = `${keyPrefix}n${i}`;
        const node = { id: this.nextId++, key, x: f.x + Math.cos(a) * r * 1.3, z: f.z + Math.sin(a) * r * 0.8, max, crystals: [], ore: oreOf(f) };
        node.amount = amounts && amounts[key] != null ? amounts[key] : max;
        const k = 4 + ((rand() * 5) | 0);
        for (let c = 0; c < k; c++) {
          node.crystals.push({
            dx: (rand() - 0.5) * 7, dz: (rand() - 0.5) * 7, y: -1 + rand() * 1.5,
            s: 0.8 + rand() * 1.6, tilt: (rand() - 0.5) * 0.8, spin: rand() * 6,
          });
        }
        this.nodes.push(node);
        this.byId.set(node.id, node);
        added.push(node);
      }
      this.relayout();
      return added;
    }

    removeNodes(pred) {
      const gone = this.nodes.filter(pred);
      for (const n of gone) this.byId.delete(n.id);
      this.nodes = this.nodes.filter((n) => !pred(n));
      this.relayout();
      return gone;
    }

    // Reassign instance slots after nodes come and go.
    relayout() {
      let i = 0;
      const col = this.mesh.instanceColor.array;
      for (const n of this.nodes) {
        for (const c of n.crystals) {
          c.index = i < MAX_CRYSTALS ? i++ : -1;
          if (c.index >= 0) { col[c.index * 3] = n.ore.r; col[c.index * 3 + 1] = n.ore.g; col[c.index * 3 + 2] = n.ore.b; }
        }
      }
      this.mesh.instanceColor.needsUpdate = true;
      this.mesh.count = i;
      this.dirty = true;
      this._t = 1;
    }

    update(dt) {
      for (const n of this.nodes) {
        if (n.amount < n.max) { n.amount = Math.min(n.max, n.amount + REGROW * dt); this.dirty = true; }
      }
      // Rebuilding a few hundred matrices is cheap, but no need to do it every frame.
      this._t += dt;
      if (!this.dirty || this._t < 0.25) return;
      this._t = 0;
      this.dirty = false;
      for (const n of this.nodes) {
        const f = n.amount / n.max;
        const k = f <= 0.002 ? 0 : 0.25 + 0.75 * Math.sqrt(f);
        for (const c of n.crystals) {
          if (c.index < 0) continue;
          this._e.set(c.tilt, c.spin, c.tilt * 0.5);
          this._q.setFromEuler(this._e);
          const s = c.s * k;
          this._s.set(s * 0.6, s * 1.7, s * 0.6);
          this._m.compose(this._p.set(n.x + c.dx, c.y + s * 0.6, n.z + c.dz), this._q, this._s);
          this.mesh.setMatrixAt(c.index, this._m);
        }
      }
      this.mesh.instanceMatrix.needsUpdate = true;
    }

    nearest(x, z, minAmount = 30, exclude = null) {
      let best = null, bd = Infinity;
      for (const n of this.nodes) {
        if (n.amount < minAmount || n === exclude) continue;
        const d = (n.x - x) ** 2 + (n.z - z) ** 2;
        if (d < bd) { bd = d; best = n; }
      }
      return best;
    }

    // How many harvesters already work a node, so they spread out.
    load(node) {
      let c = 0;
      for (const s of S.ships) if (s.harv && s.harv.node === node.id && s.harv.auto) c++;
      return c;
    }

    pickFor(ship) {
      // Prefer close nodes, but avoid piling every harvester onto one.
      let best = null, bs = Infinity;
      for (const n of this.nodes) {
        if (n.amount < 30) continue;
        const d = Math.hypot(n.x - ship.pos.x, n.z - ship.pos.z);
        const score = d + this.load(n) * 60 - (ship.harv.node === n.id ? 60 : 0);
        if (score < bs) { bs = score; best = n; }
      }
      return best;
    }
  }

  SR.OreField = OreField;

  // ---------- harvester AI ----------
  const beamMat = () => (SR._beamMat ||= new THREE.LineBasicMaterial({
    color: new THREE.Color(1.6, 1.1, 0.35), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));

  function ensureBeam(ship) {
    if (ship.beam) return ship.beam;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6 * 3), 3));
    const line = new THREE.LineSegments(geo, beamMat());
    line.frustumCulled = false;
    line.visible = false;
    const spark = new THREE.Sprite(new THREE.SpriteMaterial({
      map: U.glowTexture(), color: new THREE.Color(1.8, 1.0, 0.3), blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    spark.visible = false;
    ship.scene.add(line, spark);
    ship.beam = { line, spark };
    return ship.beam;
  }

  function setBeam(ship, node, t) {
    const b = ensureBeam(ship);
    if (!node) { b.line.visible = b.spark.visible = false; return; }
    const P = b.line.geometry.attributes.position.array;
    const fx = Math.sin(ship.heading), fz = Math.cos(ship.heading);
    const ox = ship.pos.x + fx * 5, oz = ship.pos.z + fz * 5;
    // Three jittery strands make it read as an active beam.
    for (let i = 0; i < 3; i++) {
      const j = i * 6;
      P[j] = ox; P[j + 1] = 0; P[j + 2] = oz;
      P[j + 3] = node.x + Math.sin(t * 13 + i * 2.1) * 2.2;
      P[j + 4] = 0.5 + Math.sin(t * 17 + i) * 0.6;
      P[j + 5] = node.z + Math.cos(t * 11 + i * 1.7) * 2.2;
    }
    b.line.geometry.attributes.position.needsUpdate = true;
    b.line.visible = Math.sin(t * 40) > -0.6;
    b.spark.visible = true;
    b.spark.position.set(node.x, 1, node.z);
    b.spark.scale.setScalar(4 + Math.random() * 3);
  }

  function approach(ship, x, z, dist) {
    // Stop short of the target, on our side of it.
    let dx = ship.pos.x - x, dz = ship.pos.z - z;
    const d = Math.hypot(dx, dz) || 1;
    dx /= d; dz /= d;
    ship.orderMove(x + dx * dist, z + dz * dist, Math.atan2(-dx, -dz), false);
  }

  SR.harvest = {
    // Point a harvester at a node (player right-click or automatic).
    mine(ship, node) {
      const h = ship.harv;
      h.auto = true;
      h.node = node ? node.id : null;
      h.state = 'seek';
      h.ordered = false;
    },
    // Send a harvester to unload at a specific drop-off.
    returnTo(ship, structure) {
      const h = ship.harv;
      h.auto = true;
      h.dropoff = structure ? structure.id : null;
      h.state = 'return';
      h.ordered = false;
    },

    update(ship, dt, t) {
      const h = ship.harv;
      const def = ship.def.harvester;
      if (!h.auto) { setBeam(ship, null); return; }
      let node = SR.ore.get(h.node);

      switch (h.state) {
        case 'idle':
        case 'seek': {
          if (h.cargo >= def.cargo) { h.state = 'return'; h.ordered = false; break; }
          if (!node || node.amount < 30) {
            node = SR.ore.pickFor(ship);
            h.node = node ? node.id : null;
            h.ordered = false;
            if (!node) {
              if (h.state !== 'idle') SR.hud.radio('Harvester: no ore in range.');
              h.state = h.cargo > 0 ? 'return' : 'idle';
              break;
            }
          }
          h.state = 'seek';
          const reach = 5 + ship.radius + 3;
          const d = Math.hypot(node.x - ship.pos.x, node.z - ship.pos.z);
          if (d < reach + 3 && ship.orders.length === 0) { h.state = 'mining'; break; }
          if (!h.ordered || ship.orders.length === 0) { approach(ship, node.x, node.z, reach); h.ordered = true; }
          break;
        }
        case 'mining': {
          if (!node || node.amount <= 0) { h.state = 'seek'; h.node = null; break; }
          const d = Math.hypot(node.x - ship.pos.x, node.z - ship.pos.z);
          if (d > 5 + ship.radius + 10) { h.state = 'seek'; h.ordered = false; break; }
          ship.face = Math.atan2(node.x - ship.pos.x, node.z - ship.pos.z);
          const take = Math.min(def.rate * dt, node.amount, def.cargo - h.cargo);
          node.amount -= take;
          h.cargo += take;
          SR.ore.dirty = true;
          if (h.cargo >= def.cargo - 0.01) { h.state = 'return'; h.ordered = false; }
          break;
        }
        case 'return': {
          let drop = h.dropoff != null ? S.structures.find((s) => s.id === h.dropoff && s.built && s.def.dropoff) : null;
          if (!drop) {
            drop = SR.structures.nearestDropoff(ship.pos.x, ship.pos.z);
            h.dropoff = drop ? drop.id : null;
            h.ordered = false;
          }
          if (!drop) { break; } // wait for a refinery to exist
          const dock = drop.worldPoint(drop.def.dropoff.dock);
          const d = Math.hypot(dock.x - ship.pos.x, dock.z - ship.pos.z);
          if (d < 8 && ship.orders.length === 0) { h.state = 'unload'; h.unloaded = 0; break; }
          if (!h.ordered || ship.orders.length === 0) {
            ship.orderMove(dock.x, dock.z, drop.rot + Math.PI, false);
            h.ordered = true;
          }
          break;
        }
        case 'unload': {
          const drop = S.structures.find((s) => s.id === h.dropoff);
          if (!drop) { h.state = 'return'; h.ordered = false; break; }
          const n = Math.min(h.cargo, drop.def.dropoff.rate * (1 + (SR.research.bonus.mineMul || 0)) * Math.max(0.25, S.power.factor) * dt);
          h.cargo -= n;
          h.unloaded += n;
          SR.econ.earn(n);
          if (h.cargo <= 0.01) {
            h.cargo = 0;
            SR.hud.floatText(ship.pos, `+${Math.round(h.unloaded)}`, 'credit');
            h.dropoff = null; // re-pick nearest next trip (new refineries get used)
            h.state = 'seek';
            h.ordered = false;
          }
          break;
        }
      }
      setBeam(ship, h.state === 'mining' ? node : null, t);
    },
  };
})();
