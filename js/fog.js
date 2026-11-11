// Fog of war. The world is a grid of 8-unit cells grouped into 64x64-cell
// chunks; a chunk's bitmap remembers what has ever been seen (only chunks
// that were explored exist). Every few frames, sensor circles from player
// ships and structures are stamped into a texture around the camera that a
// full-screen-ish fog plane reads: black = unknown, dim = explored, clear = in
// sensor range. Enemy ships outside sensor range are hidden.
(function () {
  'use strict';
  const S = SR.state;

  const CELL = 8, CH = 64, CHW = CELL * CH; // chunk width in world units (512)
  const WIN = 384; // texture size in cells (3072 world units)
  const EXPLORED = 100, VISIBLE = 255;

  const chunks = new Map(); // "cx,cz" -> Uint8Array(CH*CH)
  const dirtyChunks = new Set();
  const ck = (cx, cz) => `${cx},${cz}`;

  function chunkAt(cx, cz, create) {
    const k = ck(cx, cz);
    let c = chunks.get(k);
    if (!c && create) { c = new Uint8Array(CH * CH); chunks.set(k, c); }
    return c;
  }

  function isExplored(x, z) {
    const gx = Math.floor(x / CELL), gz = Math.floor(z / CELL);
    const c = chunkAt(Math.floor(gx / CH), Math.floor(gz / CH), false);
    if (!c) return false;
    return c[((gz % CH) + CH) % CH * CH + (((gx % CH) + CH) % CH)] === 1;
  }

  // ---------- render ----------
  const data = new Uint8Array(WIN * WIN);
  let tex, plane, origin = { x: 0, z: 0 };
  let sources = [];

  function init(scene) {
    tex = new THREE.DataTexture(data, WIN, WIN, THREE.RedFormat, THREE.UnsignedByteType);
    tex.magFilter = THREE.LinearFilter;
    tex.minFilter = THREE.LinearFilter;
    tex.needsUpdate = true;
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uTex: { value: tex }, uOrigin: { value: new THREE.Vector2() }, uSize: { value: WIN * CELL }, uTime: { value: 0 },
      },
      vertexShader: `varying vec2 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: `
        uniform sampler2D uTex; uniform vec2 uOrigin; uniform float uSize; uniform float uTime;
        varying vec2 vW;
        float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
        float n(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.0-2.0*f);
          return mix(mix(h(i), h(i+vec2(1,0)), u.x), mix(h(i+vec2(0,1)), h(i+vec2(1,1)), u.x), u.y); }
        void main(){
          vec2 uv = (vW - uOrigin) / uSize;
          float v = 0.0;
          if (uv.x > 0.0 && uv.y > 0.0 && uv.x < 1.0 && uv.y < 1.0) v = texture2D(uTex, uv).r;
          // Unknown space is nearly black with a slow drifting murk; explored is dimmed.
          float murk = n(vW * 0.01 + uTime * 0.02) * 0.5 + n(vW * 0.03 - uTime * 0.03) * 0.25;
          float aUnknown = 0.91 + murk * 0.06;
          float e = 100.0 / 255.0;
          float a = v < e ? mix(aUnknown, 0.52, smoothstep(0.0, e, v)) : mix(0.52, 0.0, smoothstep(e, 1.0, v));
          vec3 col = mix(vec3(0.004, 0.008, 0.016), vec3(0.01, 0.02, 0.035), murk);
          gl_FragColor = vec4(col, a);
        }`,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    plane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), mat);
    plane.scale.set(60000, 1, 60000);
    plane.position.y = 0;
    plane.renderOrder = 999;
    plane.frustumCulled = false;
    scene.add(plane);
  }

  // ---------- sensors ----------
  function collectSources() {
    sources = [];
    for (const s of S.ships) if (s.team === 'player' && s.alive) sources.push({ x: s.pos.x, z: s.pos.z, r: s.def.vision });
    for (const s of S.structures) {
      if (s.team !== 'player' || !s.alive) continue;
      sources.push({ x: s.pos.x, z: s.pos.z, r: s.built ? s.def.vision * (1 + (SR.research.bonus.visionMul || 0)) : 60 });
    }
  }

  function canSee(x, z) {
    for (const s of sources) if ((s.x - x) ** 2 + (s.z - z) ** 2 < s.r * s.r) return true;
    return false;
  }

  // Mark explored cells (persistent) and stamp the visible texture.
  // Works a row at a time: the circle's span on each row is computed once, the
  // chunk is looked up once per run of cells, and the texture row is a fill().
  function stamp(src) {
    const r2 = src.r * src.r;
    const gz0 = Math.floor((src.z - src.r) / CELL), gz1 = Math.floor((src.z + src.r) / CELL);
    const ox = Math.round(origin.x / CELL), oz = Math.round(origin.z / CELL);
    for (let gz = gz0; gz <= gz1; gz++) {
      const dz = (gz + 0.5) * CELL - src.z;
      const rem = r2 - dz * dz;
      if (rem < 0) continue;
      const w = Math.sqrt(rem);
      const gx0 = Math.ceil((src.x - w) / CELL - 0.5), gx1 = Math.floor((src.x + w) / CELL - 0.5);
      if (gx1 < gx0) continue;
      const cz = Math.floor(gz / CH), row = (gz - cz * CH) * CH;
      for (let gx = gx0; gx <= gx1;) {
        const cx = Math.floor(gx / CH);
        const end = Math.min(gx1, cx * CH + CH - 1);
        const c = chunkAt(cx, cz, true);
        let changed = false;
        for (let x = gx; x <= end; x++) {
          const i = row + (x - cx * CH);
          if (c[i] !== 1) { c[i] = 1; changed = true; }
        }
        if (changed) dirtyChunks.add(ck(cx, cz));
        gx = end + 1;
      }
      const tz = gz - oz;
      if (tz < 0 || tz >= WIN) continue;
      const t0 = Math.max(0, gx0 - ox), t1 = Math.min(WIN - 1, gx1 - ox);
      if (t1 >= t0) data.fill(VISIBLE, tz * WIN + t0, tz * WIN + t1 + 1);
    }
  }

  // Ships in a tight formation have nearly identical sensor circles; skip any
  // circle that sits inside (or within two cells of) one already stamped.
  // The fog edge is soft, so the difference is invisible.
  function stampAll() {
    const done = [];
    sources.sort((a, b) => b.r - a.r);
    outer: for (const s of sources) {
      for (const d of done) {
        if (Math.hypot(s.x - d.x, s.z - d.z) + s.r <= d.r + CELL * 2) continue outer;
      }
      stamp(s);
      done.push(s);
    }
  }

  let t = 0;
  function update(dt, time) {
    if (plane) plane.material.uniforms.uTime.value = time;
    t -= dt;
    if (t > 0) return;
    t = 0.2;

    // Re-centre the window on the camera in whole-chunk steps.
    const cam = S.rtsCamera.target;
    origin.x = (Math.floor(cam.x / CHW) - WIN / CH / 2) * CHW;
    origin.z = (Math.floor(cam.z / CHW) - WIN / CH / 2) * CHW;
    plane.material.uniforms.uOrigin.value.set(origin.x, origin.z);

    // Explored memory first...
    data.fill(0);
    const ocx = origin.x / CHW, ocz = origin.z / CHW, n = WIN / CH;
    for (let a = 0; a < n; a++) {
      for (let b = 0; b < n; b++) {
        const c = chunkAt(ocx + a, ocz + b, false);
        if (!c) continue;
        for (let row = 0; row < CH; row++) {
          const base = (b * CH + row) * WIN + a * CH;
          for (let col = 0; col < CH; col++) if (c[row * CH + col]) data[base + col] = EXPLORED;
        }
      }
    }
    // ...then what's in sensor range right now.
    collectSources();
    stampAll();
    tex.needsUpdate = true;

    // Hide enemy ships we can't currently see; enemy structures stay once spotted.
    for (const s of S.ships) {
      if (s.team === 'player') { s.fogHidden = false; continue; }
      const hidden = !canSee(s.pos.x, s.pos.z);
      if (hidden !== s.fogHidden) {
        s.fogHidden = hidden;
        s.root.visible = !hidden;
        for (const e of s.engines) e.trail.mesh.visible = !hidden;
        if (hidden && s.selected) { s.selected = false; S.selected.delete(s); SR.hud.updateSelection(); }
      }
    }
    for (const s of S.structures) {
      if (s.team === 'player') continue;
      const hidden = !isExplored(s.pos.x, s.pos.z);
      if (hidden !== s.fogHidden) { s.fogHidden = hidden; s.root.visible = !hidden; }
    }
  }

  // ---------- save ----------
  function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]); return btoa(s); }
  function unb64(str) { const s = atob(str); const out = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i); return out; }

  function serialize() {
    const o = {};
    for (const [k, c] of chunks) {
      const packed = new Uint8Array(c.length / 8);
      for (let i = 0; i < c.length; i++) if (c[i]) packed[i >> 3] |= 1 << (i & 7);
      o[k] = b64(packed);
    }
    return o;
  }

  function restore(o) {
    chunks.clear();
    for (const k of Object.keys(o || {})) {
      const packed = unb64(o[k]);
      const c = new Uint8Array(CH * CH);
      for (let i = 0; i < c.length; i++) c[i] = (packed[i >> 3] >> (i & 7)) & 1;
      chunks.set(k, c);
      dirtyChunks.add(k);
    }
  }

  SR.fog = {
    CELL, CH, CHW, init, update, isExplored, canSee: (x, z) => canSee(x, z), serialize, restore,
    chunks, dirtyChunks, get sources() { return sources; },
    isShown: (e) => e.team === 'player' || !e.fogHidden,
    // Reveal everything already in sensor range right away (new game / load).
    prime() { t = 0; this.update(0, 0); },
  };
})();
