// Set dressing for the prototype sector: a command station, an asteroid
// cluster with glowing ore, and a planet far below the play plane.
(function () {
  'use strict';
  const U = SR.util;

  function rockGeometry(rand, detail) {
    const geo = new THREE.IcosahedronGeometry(1, detail);
    const p = geo.attributes.position;
    // Displace shared corner positions consistently so faces stay closed.
    const cache = new Map();
    for (let i = 0; i < p.count; i++) {
      const key = `${p.getX(i).toFixed(3)},${p.getY(i).toFixed(3)},${p.getZ(i).toFixed(3)}`;
      let k = cache.get(key);
      if (k === undefined) { k = 0.7 + rand() * 0.55; cache.set(key, k); }
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.8, p.getZ(i) * k);
    }
    geo.computeVertexNormals();
    return geo;
  }

  function makeAsteroids(scene, cx, cz, count, spread, seed) {
    const rand = U.rng(seed);
    // Each field has its own geology (skins.js ROCKS), picked from its position.
    const type = SR.skins.rockAt(cx, cz), R = SR.ROCKS[type];
    const rockMat = new THREE.MeshStandardMaterial({ color: R.color, roughness: 0.95, metalness: type === 'iron' ? 0.35 : 0.05, flatShading: true });
    if (R.pattern) rockMat.userData.pattern = SR.skins.patternUniforms(R.pattern);
    const variants = [rockGeometry(rand, 0), rockGeometry(rand, 1), rockGeometry(rand, 0)];
    const rocks = [];
    const meshes = variants.map((geo) => {
      const m = new THREE.InstancedMesh(geo, rockMat, count);
      m.count = 0;
      scene.add(m);
      return m;
    });

    for (let i = 0; i < count; i++) {
      // Clumpy distribution: gaussian-ish around a few sub-centres.
      const a = rand() * Math.PI * 2;
      const r = Math.pow(rand(), 0.7) * spread;
      const x = cx + Math.cos(a) * r * 1.4, z = cz + Math.sin(a) * r * 0.8;
      const size = 0.8 + Math.pow(rand(), 4) * 9;
      const v = (rand() * variants.length) | 0;
      const rock = {
        mesh: meshes[v], index: meshes[v].count++,
        x, y: -1 - rand() * 3, z, size,
        rot: new THREE.Euler(rand() * 6, rand() * 6, rand() * 6),
        spin: new THREE.Vector3((rand() - 0.5) * 0.3, (rand() - 0.5) * 0.3, (rand() - 0.5) * 0.3).multiplyScalar(2 / size),
      };
      rocks.push(rock);
    }
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    function update(dt) {
      for (const r of rocks) {
        r.rot.x += r.spin.x * dt; r.rot.y += r.spin.y * dt; r.rot.z += r.spin.z * dt;
        q.setFromEuler(r.rot);
        s.set(r.size, r.size, r.size);
        m4.compose(p.set(r.x, r.y, r.z), q, s);
        r.mesh.setMatrixAt(r.index, m4);
      }
      for (const m of meshes) m.instanceMatrix.needsUpdate = true;
    }
    update(0);
    for (const m of meshes) m.computeBoundingSphere();
    function dispose() {
      for (const m of meshes) { scene.remove(m); m.geometry.dispose(); m.dispose(); }
    }
    return { update, rocks, dispose, type };
  }

  function planetTexture(seed) {
    const W = 512, H = 256;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    const g = c.getContext('2d');
    const img = g.createImageData(W, H);
    const rand = U.rng(seed);
    const perm = Array.from({ length: 512 }, () => rand());
    const n1 = (x) => { const i = Math.floor(x), f = x - i, u = f * f * (3 - 2 * f); return U.lerp(perm[i & 511], perm[(i + 1) & 511], u); };
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const lat = y / H;
        // Gas giant: turbulent latitude bands.
        const wob = n1(x * 0.03 + lat * 40) * 0.04 + n1(x * 0.11 + lat * 90) * 0.015;
        const b = lat + wob;
        const band = 0.5 + 0.5 * Math.sin(b * 38) * 0.6 + 0.4 * Math.sin(b * 11 + 1.3) * 0.5;
        const t = U.clamp(band, 0, 1);
        const r = U.lerp(70, 205, t), gg = U.lerp(60, 140, t * t), bb = U.lerp(95, 110, t);
        const i = (y * W + x) * 4;
        img.data[i] = r; img.data[i + 1] = gg; img.data[i + 2] = bb; img.data[i + 3] = 255;
      }
    }
    g.putImageData(img, 0, 0);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makePlanet(scene, x, y, z, radius) {
    const g = new THREE.Group();
    g.position.set(x, y, z);
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(radius, 64, 32),
      new THREE.MeshStandardMaterial({ map: planetTexture(7), roughness: 1, metalness: 0 })
    );
    body.rotation.z = 0.35;
    g.add(body);
    const atmo = new THREE.Mesh(
      new THREE.SphereGeometry(radius * 1.06, 64, 32),
      new THREE.ShaderMaterial({
        uniforms: { uSun: { value: new THREE.Vector3(1, 0.6, 0.3).normalize() } },
        vertexShader: `varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main(){ vec4 wp = modelMatrix*vec4(position,1.0); vW = normalize(mat3(modelMatrix)*normal);
          vN = normalize(normalMatrix*normal); vV = normalize(-(viewMatrix*wp).xyz); gl_Position = projectionMatrix*viewMatrix*wp; }`,
        fragmentShader: `uniform vec3 uSun; varying vec3 vN; varying vec3 vV; varying vec3 vW;
          void main(){ float rim = pow(max(0.0, 1.0 - abs(dot(vN, vV))), 3.0);
          float lit = smoothstep(-0.3, 0.6, dot(vW, uSun));
          gl_FragColor = vec4(vec3(0.35, 0.55, 1.2) * rim * (0.15 + 1.4*lit), 1.0); }`,
        blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, side: THREE.FrontSide,
      })
    );
    g.add(atmo);
    scene.add(g);
    return { update: (dt) => (body.rotation.y += dt * 0.004) };
  }

  // Asteroid fields double as the ore fields (see economy.js for the ore itself).
  SR.FIELDS = [
    { x: 170, z: -120, count: 120, spread: 60, seed: 42 },
    { x: -330, z: -280, count: 150, spread: 75, seed: 77 },
    { x: 400, z: 240, count: 140, spread: 70, seed: 91 },
  ];

  SR.makeAsteroidField = makeAsteroids;

  // The world keeps a live list of asteroid fields: the home fields plus
  // whatever sector fields are currently streamed in.
  SR.makeScenery = function (scene) {
    const fields = SR.FIELDS.map((f) => makeAsteroids(scene, f.x, f.z, f.count, f.spread, f.seed));
    const planet = makePlanet(scene, -3400, -2600, -5200, 1000);
    const world = {
      fields,
      // Only bigger rocks block construction; pebbles are just dressing.
      rocks: [],
      refreshRocks() { this.rocks = this.fields.flatMap((f) => f.rocks).filter((r) => r.size > 2.5); },
      addField(f) { this.fields.push(f); this.refreshRocks(); },
      removeField(f) { f.dispose(); this.fields = this.fields.filter((x) => x !== f); this.refreshRocks(); },
      update(dt) {
        for (const f of this.fields) f.update(dt);
        planet.update(dt);
      },
    };
    world.refreshRocks();
    return world;
  };
})();
