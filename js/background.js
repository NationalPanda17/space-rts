// Deep-space backdrop: procedural nebulae + faint tactical grid (one fullscreen
// shader that ray-casts virtual planes far below the play plane, so it has true
// parallax and is endless), plus wrapping star layers at several depths.
(function () {
  'use strict';

  const NOISE = /* glsl */ `
    float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
    float vnoise(vec2 p){
      vec2 i = floor(p), f = fract(p);
      vec2 u = f*f*(3.0-2.0*f);
      return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y);
    }
    float fbm(vec2 p){
      float v = 0.0, a = 0.5;
      mat2 r = mat2(0.8, -0.6, 0.6, 0.8);
      for (int i = 0; i < 6; i++){ v += a*vnoise(p); p = r*p*2.03 + 17.1; a *= 0.5; }
      return v;
    }
  `;

  // The nebula is expensive (dozens of noise lookups per pixel) but soft, so it
  // is rendered at 1/3 resolution into its own target, and only when the camera
  // moves. A cheap full-screen backdrop then upsamples it and draws the sharp
  // tactical grid at full resolution.
  const NEB_DIV = 3;
  const RAY = /* glsl */ `
    uniform mat4 uInvViewProj; uniform vec3 uCamPos;
    varying vec2 vNdc;
    vec3 rayDir(){
      vec4 a = uInvViewProj * vec4(vNdc, -1.0, 1.0); a /= a.w;
      vec4 b = uInvViewProj * vec4(vNdc,  1.0, 1.0); b /= b.w;
      return normalize(b.xyz - a.xyz);
    }
    vec2 hitPlane(vec3 d, float y){ float t = (y - uCamPos.y) / min(d.y, -1e-4); return (uCamPos + d*t).xz; }
  `;
  const VERT = /* glsl */ `varying vec2 vNdc; void main(){ vNdc = position.xy; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

  function createNebula() {
    // Offscreen: nebula colour only.
    const nebMat = new THREE.ShaderMaterial({
      uniforms: { uInvViewProj: { value: new THREE.Matrix4() }, uCamPos: { value: new THREE.Vector3() }, uTime: { value: 0 } },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        ${RAY}
        ${NOISE}
        vec3 nebulaLayer(vec2 p, vec3 c1, vec3 c2, float seed){
          vec2 q = vec2(fbm(p + seed), fbm(p + seed + 5.2));
          float n = fbm(p + 3.0*q + uTime*0.003);
          float dust = fbm(p*2.7 - q*1.5 + seed*2.0);
          float d = smoothstep(0.35, 0.95, n);
          vec3 col = mix(c1, c2, smoothstep(0.2, 0.8, q.x));
          col *= d * d * 1.2;
          col *= mix(0.35, 1.0, smoothstep(0.3, 0.65, dust)); // dark dust lanes
          return col;
        }
        void main(){
          vec3 d = rayDir();
          vec3 col = vec3(0.004, 0.006, 0.014); // void
          vec2 far = hitPlane(d, -9000.0) * 0.00018;
          vec2 mid = hitPlane(d, -4200.0) * 0.00032;
          col += nebulaLayer(far, vec3(0.10, 0.03, 0.22), vec3(0.02, 0.10, 0.22), 1.7) * 0.55;
          col += nebulaLayer(mid, vec3(0.30, 0.07, 0.10), vec3(0.05, 0.22, 0.28), 9.3) * 0.32;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      depthTest: false, depthWrite: false,
    });
    const nebScene = new THREE.Scene();
    const nebQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), nebMat);
    nebQuad.frustumCulled = false;
    nebScene.add(nebQuad);
    const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, depthBuffer: false });
    target.texture.minFilter = target.texture.magFilter = THREE.LinearFilter;

    // In the scene: upsampled nebula plus the full-resolution grid.
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        tNeb: { value: target.texture },
        uInvViewProj: nebMat.uniforms.uInvViewProj, uCamPos: nebMat.uniforms.uCamPos,
        uGrid: { value: 1 },
      },
      vertexShader: VERT,
      fragmentShader: /* glsl */ `
        uniform sampler2D tNeb; uniform float uGrid;
        ${RAY}
        void main(){
          vec3 col = texture2D(tNeb, vNdc * 0.5 + 0.5).rgb;
          // Faint tactical grid on the play plane (y = 0).
          if (uGrid > 0.0) {
            vec3 d = rayDir();
            vec2 g = hitPlane(d, 0.0);
            float dist = length(g - uCamPos.xz);
            vec2 cell = abs(fract(g / 50.0 - 0.5) - 0.5) / max(fwidth(g / 50.0), vec2(1e-6));
            float line = 1.0 - min(min(cell.x, cell.y), 1.0);
            vec2 big = abs(fract(g / 500.0 - 0.5) - 0.5) / max(fwidth(g / 500.0), vec2(1e-6));
            float bigLine = 1.0 - min(min(big.x, big.y), 1.0);
            float fade = exp(-dist * 0.0016) * uGrid;
            col += vec3(0.05, 0.16, 0.22) * (line * 0.22 + bigLine * 0.4) * fade;
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), mat);
    mesh.frustumCulled = false;
    mesh.renderOrder = -1000;
    mesh.userData = { nebMat, nebScene, target, cam: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
    return mesh;
  }

  // A star layer is a tile of random points that wraps around a moving centre,
  // so it never runs out no matter how far the camera travels.
  function createStarLayer(rand, count, depth, tile, sizeRange, brightness) {
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const size = new Float32Array(count);
    const tint = [
      [0.75, 0.85, 1.0], [1.0, 1.0, 1.0], [1.0, 0.9, 0.75], [0.7, 0.8, 1.0], [1.0, 0.75, 0.6],
    ];
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rand() * tile;
      pos[i * 3 + 1] = -depth - rand() * depth * 0.2;
      pos[i * 3 + 2] = rand() * tile;
      const t = tint[(rand() * tint.length) | 0];
      // Mostly dim, a few bright enough to bloom.
      const b = brightness * (0.35 + Math.pow(rand(), 6) * 3.2);
      col[i * 3] = t[0] * b; col[i * 3 + 1] = t[1] * b; col[i * 3 + 2] = t[2] * b;
      size[i] = sizeRange[0] + Math.pow(rand(), 3) * (sizeRange[1] - sizeRange[0]);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(size, 1));
    const mat = new THREE.ShaderMaterial({
      uniforms: {
        uCenter: { value: new THREE.Vector2() },
        uTile: { value: tile },
        uPixelRatio: { value: Math.min(devicePixelRatio, 2) },
        uTime: { value: 0 },
      },
      vertexShader: /* glsl */ `
        uniform vec2 uCenter; uniform float uTile; uniform float uPixelRatio; uniform float uTime;
        attribute vec3 color; attribute float size;
        varying vec3 vColor;
        void main(){
          vec3 p = position;
          p.xz = uCenter + mod(p.xz - uCenter, uTile) - uTile * 0.5;
          float tw = 0.85 + 0.15 * sin(uTime * (1.0 + fract(position.x) * 3.0) + position.z);
          vColor = color * tw;
          gl_PointSize = size * uPixelRatio;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        void main(){
          vec2 c = gl_PointCoord - 0.5;
          float r = length(c) * 2.0;
          float a = 1.0 - smoothstep(0.0, 1.0, r); // (reversed edges are undefined in GLSL: square sprites on some GPUs)
          a = a * a;
          gl_FragColor = vec4(vColor * a, 1.0);
        }
      `,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      transparent: true,
    });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.renderOrder = -900;
    pts.userData = { depth, tile };
    return pts;
  }

  class Background {
    constructor(scene, seed) {
      const rand = SR.util.rng(seed);
      this.nebula = createNebula();
      scene.add(this.nebula);
      this.layers = [
        createStarLayer(rand, 5000, 6000, 30000, [1.0, 2.6], 0.9),
        createStarLayer(rand, 2600, 2200, 12000, [1.2, 3.0], 1.0),
        createStarLayer(rand, 1100, 700, 5000, [1.4, 3.4], 1.1),
      ];
      this.layers.forEach((l) => scene.add(l));
      this._m = new THREE.Matrix4();
      this._fwd = new THREE.Vector3();
      this._sz = new THREE.Vector2();
      this._last = new Float32Array(16);
      this._nebT = -99;
    }

    update(camera, time) {
      const N = this.nebula.userData, u = N.nebMat.uniforms;
      u.uInvViewProj.value.multiplyMatrices(camera.matrixWorld, this._m.copy(camera.projectionMatrixInverse));
      u.uCamPos.value.copy(camera.position);
      u.uTime.value = time;
      // Re-render the low-res nebula only when the view changed (or slowly, for its drift).
      const r = SR.state.renderer;
      r.getDrawingBufferSize(this._sz);
      const w = Math.max(4, Math.ceil(this._sz.x / NEB_DIV)), h = Math.max(4, Math.ceil(this._sz.y / NEB_DIV));
      let dirty = N.target.width !== w || N.target.height !== h || time - this._nebT > 2;
      if (N.target.width !== w || N.target.height !== h) N.target.setSize(w, h);
      const e = u.uInvViewProj.value.elements;
      for (let i = 0; i < 16 && !dirty; i++) if (Math.abs(e[i] - this._last[i]) > 1e-7 * (1 + Math.abs(e[i]))) dirty = true;
      if (dirty) {
        this._last.set(e);
        this._nebT = time;
        const prev = r.getRenderTarget();
        r.setRenderTarget(N.target);
        r.render(N.nebScene, N.cam);
        r.setRenderTarget(prev);
      }

      // Centre each star tile on where the view ray hits that layer's depth.
      camera.getWorldDirection(this._fwd);
      for (const l of this.layers) {
        const t = (-l.userData.depth - camera.position.y) / Math.min(this._fwd.y, -1e-3);
        const cx = camera.position.x + this._fwd.x * t;
        const cz = camera.position.z + this._fwd.z * t;
        l.material.uniforms.uCenter.value.set(cx, cz);
        l.material.uniforms.uTime.value = time;
        l.material.uniforms.uPixelRatio.value = r.getPixelRatio();
      }
    }
  }

  SR.Background = Background;
})();
