// Core namespace, shared state and small math helpers.
// All game scripts are classic <script> files that hang off window.SR so the
// game opens directly from file:// (ES module imports are blocked there).
(function () {
  'use strict';

  const SR = (window.SR = window.SR || {});

  SR.state = {
    scene: null,
    camera: null,
    renderer: null,
    rtsCamera: null,
    ships: [],
    structures: [], // also used as static obstacles: each has x, z, r
    selected: new Set(),
    credits: 0,
    power: { prod: 0, use: 0, factor: 1 },
    seed: 1337,
    time: 0,
  };

  const U = (SR.util = {});

  // Escape player-typed text (design names) before it goes into innerHTML.
  U.esc = (t) => String(t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  // One id space for ships and structures, so control groups and saves can mix them.
  let _nextId = 1;
  U.nextId = (want) => {
    if (want) { _nextId = Math.max(_nextId, want + 1); return want; }
    return _nextId++;
  };

  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  // Frame-rate independent exponential smoothing.
  U.damp = (a, b, lambda, dt) => U.lerp(a, b, 1 - Math.exp(-lambda * dt));
  // Shortest signed difference between two angles, result in (-PI, PI].
  U.angleDiff = (to, from) => {
    let d = (to - from) % (Math.PI * 2);
    if (d > Math.PI) d -= Math.PI * 2;
    if (d < -Math.PI) d += Math.PI * 2;
    return d;
  };

  // Small, fast, seedable PRNG (mulberry32). Procedural generation will lean on this.
  U.rng = (seed) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  // Soft radial gradient texture used for glows and sprites.
  let glowTex = null;
  U.glowTexture = () => {
    if (glowTex) return glowTex;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d');
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.2, 'rgba(255,255,255,0.8)');
    grad.addColorStop(0.5, 'rgba(255,255,255,0.18)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    glowTex = new THREE.CanvasTexture(c);
    return glowTex;
  };

  // Raycast helper: screen pixel -> point on the y = 0 play plane.
  const _ray = new THREE.Raycaster();
  const _ndc = new THREE.Vector2();
  const _plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
  U.screenToGround = (x, y, camera, out) => {
    const w = window.innerWidth, h = window.innerHeight;
    _ndc.set((x / w) * 2 - 1, -(y / h) * 2 + 1);
    _ray.setFromCamera(_ndc, camera);
    out = out || new THREE.Vector3();
    return _ray.ray.intersectPlane(_plane, out);
  };

  const _v = new THREE.Vector3();
  U.worldToScreen = (p, camera, out) => {
    _v.copy(p).project(camera);
    out = out || { x: 0, y: 0, behind: false };
    out.x = (_v.x * 0.5 + 0.5) * window.innerWidth;
    out.y = (-_v.y * 0.5 + 0.5) * window.innerHeight;
    out.behind = _v.z > 1;
    return out;
  };
})();
