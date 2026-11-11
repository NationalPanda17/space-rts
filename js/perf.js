// Rendering performance helpers.
//  - bake(): merges a model's static parts into one mesh per material
//    (a ship went from 9-48 draw calls to ~6). Animated parts stay separate:
//    we find them by running the model's animator and seeing what moves.
//  - TrailBatch: every engine trail in one dynamic mesh (one draw call).
//  - GlowBatch: every engine glow as one point cloud (one draw call).
(function () {
  'use strict';

  // ---------- static mesh baking ----------
  const MOVING = new Map(); // cache key -> Set of moving object indices (traversal order)
  const MERGED = new Map(); // cache key -> [{ geo, slot }] shared merged geometry
  const _inv = new THREE.Matrix4(), _m = new THREE.Matrix4();
  const TS = [0.37, 1.91, 4.3, 7.7];

  function findMoving(all, anim, ctxs) {
    const moving = new Set();
    if (!anim) return moving;
    const snap = all.map((o) => [o.position.clone(), o.quaternion.clone(), o.scale.clone(), o.visible, o.material]);
    let ok = true;
    try {
      for (const c of ctxs) for (const t of TS) anim(0.11, t, c);
    } catch (e) {
      ok = false; // the animator needs real state: leave this model alone
    }
    all.forEach((o, i) => {
      const s = snap[i];
      if (!o.position.equals(s[0]) || !o.quaternion.equals(s[1]) || !o.scale.equals(s[2]) || o.visible !== s[3] || o.material !== s[4]) moving.add(i);
      o.position.copy(s[0]); o.quaternion.copy(s[1]); o.scale.copy(s[2]); o.visible = s[3]; o.material = s[4];
    });
    return ok ? moving : null;
  }

  function mergeGeos(list) {
    // list: [{ geo, matrix }] -> one non-indexed geometry with position + normal.
    let n = 0;
    const parts = list.map(({ geo, matrix }) => {
      let g = geo.index ? geo.toNonIndexed() : geo.clone();
      if (!g.attributes.normal) g.computeVertexNormals();
      g.applyMatrix4(matrix);
      n += g.attributes.position.count;
      return g;
    });
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3);
    let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position.array, o * 3);
      nor.set(g.attributes.normal.array, o * 3);
      o += g.attributes.position.count;
      g.dispose();
    }
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    out.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    out.computeBoundingSphere();
    out.userData.shared = true;
    return out;
  }

  // Replace the static meshes of `group` with merged ones. `ctxs` are fake
  // states handed to the animator so state-dependent parts move during the test.
  function bake(group, anim, ctxs, key, opts = {}) {
    const all = [];
    group.traverse((o) => { if (o !== group) all.push(o); });
    let moving = key && MOVING.get(key);
    if (!moving) {
      moving = findMoving(all, anim, ctxs);
      if (key) MOVING.set(key, moving);
    }
    if (!moving) return group;
    group.updateMatrixWorld(true);
    _inv.copy(group.matrixWorld).invert();

    // Static meshes: the mesh and every ancestor below the group must be still.
    const idx = new Map(all.map((o, i) => [o, i]));
    const still = (o) => { for (let p = o; p && p !== group; p = p.parent) if (moving.has(idx.get(p))) return false; return true; };
    const byMat = new Map();
    for (const o of all) {
      if (!o.isMesh || o.isInstancedMesh || o.isSkinnedMesh || !still(o)) continue;
      if (!byMat.has(o.material)) byMat.set(o.material, []);
      byMat.get(o.material).push(o);
    }
    let cached = key && MERGED.get(key);
    const mats = [...byMat.keys()];
    if (!cached || cached.length !== mats.length) {
      cached = mats.map((mat) => mergeGeos(byMat.get(mat).map((o) => ({ geo: o.geometry, matrix: _m.multiplyMatrices(_inv, o.matrixWorld).clone() }))));
      if (key) MERGED.set(key, cached);
    }
    const keepGeo = new Set();
    for (const o of all) if (o.isMesh && !byMat.has(o.material)) keepGeo.add(o.geometry);
    for (const o of all) if (o.isMesh && byMat.has(o.material) && !still(o)) keepGeo.add(o.geometry);
    mats.forEach((mat, i) => {
      for (const o of byMat.get(mat)) {
        o.parent.remove(o);
        if (!keepGeo.has(o.geometry)) o.geometry.dispose();
      }
      if (opts.instance) {
        // An empty marker rides along in the model; the pool draws every marker of
        // this hull/team/material in one instanced call.
        const ph = new THREE.Object3D();
        ph.userData.owner = opts.instance;
        group.add(ph);
        // One pool per material: skins get their own pools sharing the same geometry.
        const pk = `${key}|${opts.pool || ''}|${i}`;
        instancePool(pk, cached[i], mat).members.add(ph);
        (group.userData.instanced ||= []).push([pk, ph]);
      } else {
        const m = new THREE.Mesh(cached[i], mat);
        m.userData.baked = true;
        group.add(m);
      }
    });
    return group;
  }

  // ---------- instancing ----------
  const POOLS = new Map();
  let poolScene = null;
  function instancePool(key, geo, mat) {
    let p = POOLS.get(key);
    if (!p) { p = { geo, mat, members: new Set(), mesh: null, cap: 0 }; POOLS.set(key, p); }
    return p;
  }
  function releaseInstances(group) {
    for (const [key, ph] of group.userData.instanced || []) POOLS.get(key).members.delete(ph);
    group.userData.instanced = null;
  }
  const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sphere = new THREE.Sphere();
  function drawInstances(camera) {
    camera.updateMatrixWorld();
    _frustum.setFromProjectionMatrix(_pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const p of POOLS.values()) {
      if (p.cap < p.members.size) {
        let cap = Math.max(32, p.cap);
        while (cap < p.members.size) cap *= 2;
        if (p.mesh) { poolScene.remove(p.mesh); p.mesh.dispose(); }
        p.mesh = new THREE.InstancedMesh(p.geo, p.mat, cap);
        p.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        p.mesh.frustumCulled = false;
        p.cap = cap;
        poolScene.add(p.mesh);
      }
      if (!p.mesh) continue;
      let n = 0;
      for (const ph of p.members) {
        const u = ph.userData.owner; // the ship
        if (!u.root.visible || !ph.parent.visible) continue;
        _sphere.center.copy(u.pos); _sphere.radius = u.radius * 1.8;
        if (!_frustum.intersectsSphere(_sphere)) continue;
        p.mesh.setMatrixAt(n++, ph.matrixWorld);
      }
      p.mesh.count = n;
      p.mesh.instanceMatrix.clearUpdateRanges();
      p.mesh.instanceMatrix.addUpdateRange(0, n * 16);
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------- trails ----------
  const P = 48; // points per trail
  class TrailBatch {
    constructor(scene) {
      this.scene = scene;
      this.cap = 0;
      this.used = 0;
      this.free = [];
      this.mesh = null;
      this._grow(256);
    }

    _grow(cap) {
      const pos = new Float32Array(cap * P * 2 * 3), col = new Float32Array(cap * P * 2 * 3);
      if (this.pos) { pos.set(this.pos); col.set(this.col); }
      const idx = new Uint32Array(cap * (P - 1) * 6);
      let k = 0;
      for (let s = 0; s < cap; s++) {
        const base = s * P * 2;
        for (let i = 0; i < P - 1; i++) {
          const a = base + i * 2, b = a + 1, c = a + 2, d = a + 3;
          idx[k++] = a; idx[k++] = b; idx[k++] = c; idx[k++] = b; idx[k++] = d; idx[k++] = c;
        }
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
      geo.setIndex(new THREE.BufferAttribute(idx, 1));
      if (!this.mesh) {
        this.mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.DoubleSide,
        }));
        this.mesh.frustumCulled = false;
        this.mesh.renderOrder = 1;
        this.scene.add(this.mesh);
      } else {
        this.mesh.geometry.dispose();
        this.mesh.geometry = geo;
      }
      this.pos = pos; this.col = col; this.cap = cap;
    }

    acquire() {
      if (this.free.length) return this.free.pop();
      if (this.used >= this.cap) this._grow(this.cap * 2);
      return this.used++;
    }

    release(slot) {
      this.col.fill(0, slot * P * 6, (slot + 1) * P * 6);
      this.free.push(slot);
    }

    finish() {
      const g = this.mesh.geometry;
      g.setDrawRange(0, this.used * (P - 1) * 6);
      for (const name of ['position', 'color']) {
        const a = g.attributes[name];
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.used * P * 6);
        a.needsUpdate = true;
      }
    }
  }

  // Same interface as the old per-ship Trail; `mesh.visible` is kept for fog code.
  class Trail {
    constructor(batch, width, color) {
      this.batch = batch;
      this.slot = batch.acquire();
      this.life = 1.3;
      this.width = width;
      this.color = color;
      this.points = [];
      this.mesh = { visible: true };
    }

    update(head, time, intensity) {
      if (!(intensity >= 0) || !this.mesh.visible) intensity = 0;
      const pts = this.points;
      const last = pts[1];
      if (!pts.length) pts.push({ x: head.x, y: head.y, z: head.z, t: time, k: intensity });
      pts[0].x = head.x; pts[0].y = head.y; pts[0].z = head.z; pts[0].t = time; pts[0].k = intensity;
      const ref = last || pts[0];
      const dx = head.x - ref.x, dz = head.z - ref.z;
      if (!last || dx * dx + dz * dz > 1.4) {
        pts.splice(1, 0, { x: head.x, y: head.y, z: head.z, t: time, k: intensity });
        if (pts.length > P) pts.length = P;
      }
      while (pts.length > 1 && time - pts[pts.length - 1].t > this.life) pts.pop();

      const B = this.batch, Pa = B.pos, C = B.col, col = this.color, base = this.slot * P * 6;
      const n = pts.length;
      const vis = this.mesh.visible ? 1 : 0;
      for (let i = 0; i < P; i++) {
        const j = base + i * 6;
        if (i >= n) { // collapse the unused tail onto the last point, dark
          const p = pts[n - 1];
          Pa[j] = Pa[j + 3] = p.x; Pa[j + 1] = Pa[j + 4] = p.y; Pa[j + 2] = Pa[j + 5] = p.z;
          C[j] = C[j + 1] = C[j + 2] = C[j + 3] = C[j + 4] = C[j + 5] = 0;
          continue;
        }
        const p = pts[i];
        const q = pts[Math.min(i + 1, n - 1)], o = pts[Math.max(i - 1, 0)];
        let tx = o.x - q.x, tz = o.z - q.z;
        const len = Math.hypot(tx, tz) || 1;
        tx /= len; tz /= len;
        const age = Math.min(1, Math.max(0, (time - p.t) / this.life));
        const fade = (1 - age) * (1 - age) * p.k * vis;
        const w = this.width * (0.25 + 0.75 * (1 - age));
        const nx = -tz * w, nz = tx * w;
        Pa[j] = p.x + nx; Pa[j + 1] = p.y; Pa[j + 2] = p.z + nz;
        Pa[j + 3] = p.x - nx; Pa[j + 4] = p.y; Pa[j + 5] = p.z - nz;
        const hot = 1 + 1.6 * (1 - age) * (1 - age);
        C[j] = C[j + 3] = col.r * fade * hot;
        C[j + 1] = C[j + 4] = col.g * fade * hot;
        C[j + 2] = C[j + 5] = col.b * fade;
      }
    }

    dispose() {
      if (this.slot < 0) return;
      this.batch.release(this.slot);
      this.slot = -1;
      this.update = () => {};
    }
  }

  // ---------- engine glows ----------
  class GlowBatch {
    constructor(scene, cap = 2048) {
      this.cap = cap;
      this.n = 0;
      const g = new THREE.BufferGeometry();
      this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 3); this.size = new Float32Array(cap);
      g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
      this.mat = new THREE.ShaderMaterial({
        uniforms: { uScale: { value: 1 }, map: { value: SR.util.glowTexture() } },
        vertexShader: `attribute vec3 color; attribute float size; varying vec3 vC; uniform float uScale;
          void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = clamp(size * uScale / -mv.z, 0.0, 512.0); gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `varying vec3 vC; uniform sampler2D map;
          void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC * t.rgb * t.a, 1.0); }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
      });
      this.points = new THREE.Points(g, this.mat);
      this.points.frustumCulled = false;
      this.points.renderOrder = 2;
      scene.add(this.points);
    }
    begin() { this.n = 0; }
    add(p, size, c, k) {
      if (this.n >= this.cap) return;
      const i = this.n++;
      this.pos[i * 3] = p.x; this.pos[i * 3 + 1] = p.y; this.pos[i * 3 + 2] = p.z;
      this.col[i * 3] = c.r * k; this.col[i * 3 + 1] = c.g * k; this.col[i * 3 + 2] = c.b * k;
      this.size[i] = size;
    }
    finish(camera, renderer) {
      // Pixel size of a 1-unit sprite at distance 1, matching THREE.Sprite.
      const h = renderer.getDrawingBufferSize(_v2).y;
      this.mat.uniforms.uScale.value = h / (2 * Math.tan((camera.fov * Math.PI) / 360));
      const g = this.points.geometry;
      g.setDrawRange(0, this.n);
      for (const a of [g.attributes.position, g.attributes.color, g.attributes.size]) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.n * a.itemSize);
        a.needsUpdate = true;
      }
    }
  }
  const _v2 = new THREE.Vector2();

  SR.perf = {
    bake,
    releaseInstances,
    init(scene) {
      poolScene = scene;
      this.trails = new TrailBatch(scene);
      this.glows = new GlowBatch(scene);
    },
    trail(width, color) { return new Trail(this.trails, width, color); },
    begin() { this.glows.begin(); },
    finish(camera, renderer) { this.trails.finish(); this.glows.finish(camera, renderer); drawInstances(camera); },
  };
})();
