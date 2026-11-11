// Art styles: a global look applied on top of the same models.
//  - Cel shading: every MeshStandardMaterial gets a patch that quantises its
//    direct lighting into bands (toggled by a shared uniform, no recompiles).
//  - One post pass (after bloom, before tone mapping): depth-based ink outlines,
//    colour-edge inking, saturation/contrast, split toning, duotone, vignette,
//    film grain, paper texture and scanlines.
//  - Palettes: recolour the shared hull/accent materials per team.
// Must load before any material is created (right after core.js).
(function () {
  'use strict';

  // ---------- cel shading for every standard material ----------
  const U = { uToon: { value: 0 }, uToonSoft: { value: 0.04 } };
  const Base = THREE.MeshStandardMaterial;
  // Procedural paint patterns for ship skins (skins.js), in hull object space.
  const PATTERN_GLSL = `
    varying vec3 vObjPos; varying vec3 vObjN;
    uniform float uPatType, uPatScale, uPatStrength, uPatGlow; uniform vec3 uPatColor, uPatColor2;
    float pHash(vec3 p) { return fract(sin(dot(p, vec3(127.1, 311.7, 74.7))) * 43758.5453); }
    float pNoise(vec3 p) {
      vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
      return mix(mix(mix(pHash(i), pHash(i + vec3(1,0,0)), f.x), mix(pHash(i + vec3(0,1,0)), pHash(i + vec3(1,1,0)), f.x), f.y),
                 mix(mix(pHash(i + vec3(0,0,1)), pHash(i + vec3(1,0,1)), f.x), mix(pHash(i + vec3(0,1,1)), pHash(i + vec3(1,1,1)), f.x), f.y), f.z);
    }
    // Returns paint colour in rgb and coverage in a.
    vec4 skinPattern(vec3 base) {
      vec3 o = vObjPos, p = o * uPatScale;
      int t = int(uPatType + 0.5);
      float m = 0.0; vec3 c = uPatColor;
      float aa = 0.04;
      if (t == 1) { // twin racing stripes along the spine
        float d = abs(abs(o.x) - 0.45 * uPatScale);
        m = 1.0 - smoothstep(0.16, 0.22, d);
      } else if (t == 2) { // forward-pointing chevrons
        m = step(0.5, fract((o.z - abs(o.x) * 0.9) * uPatScale));
      } else if (t == 3) { // two-tone blotch camo
        float n1 = pNoise(p) * 0.65 + pNoise(p * 2.3) * 0.35;
        float n2 = pNoise(p * 1.3 + 17.0) * 0.65 + pNoise(p * 2.9 + 5.0) * 0.35;
        float a = smoothstep(0.52, 0.56, n1), b = smoothstep(0.56, 0.6, n2) * (1.0 - a);
        c = mix(uPatColor, uPatColor2, b / max(a + b, 1e-3)); m = max(a, b);
      } else if (t == 4) { // digital (pixel) camo
        vec3 cell = floor(p * 1.6);
        float h = pHash(cell), h2 = pHash(floor(p * 0.8) + 3.0);
        float v = mix(h, h2, 0.55);
        c = v > 0.62 ? uPatColor2 : uPatColor; m = (v > 0.62 || v < 0.36) ? 1.0 : 0.0;
      } else if (t == 5) { // hex weave seen from above
        vec2 q = o.xz * uPatScale; q.x *= 1.1547; q.y += mod(floor(q.x), 2.0) * 0.5;
        vec2 f = abs(fract(q) - 0.5);
        float e = max(f.x * 1.5 + f.y, f.y * 2.0);
        m = smoothstep(0.86, 0.94, e);
      } else if (t == 6) { // panel lines
        vec3 f = abs(fract(p + 0.5) - 0.5);
        float l = min(min(f.x, f.z), f.y + 0.2 * step(0.5, abs(vObjN.y)));
        m = 1.0 - smoothstep(0.03, 0.07, l);
      } else if (t == 7) { // tiger stripes
        float w = pNoise(vec3(o.x, 0.0, o.z) * 0.9) * 0.9;
        m = smoothstep(0.62, 0.68, fract(o.z * uPatScale * 0.5 + w + abs(o.x) * 0.35));
      } else if (t == 8) { // tiny stars
        vec3 cell = floor(p * 2.0);
        m = step(0.965, pHash(cell)) * (1.0 - smoothstep(0.1, 0.35, length(fract(p * 2.0) - 0.5)));
      } else if (t == 9) { // organic spots (cellular)
        vec3 i = floor(p), f = fract(p);
        float best = 9.0, rr = 0.3;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) for (int z = -1; z <= 1; z++) {
          vec3 g = vec3(float(x), float(y), float(z));
          vec3 c = i + g;
          vec3 pt = g + vec3(pHash(c), pHash(c + 7.1), pHash(c + 13.7));
          float d = length(pt - f);
          if (d < best) { best = d; rr = 0.22 + 0.2 * pHash(c + 3.3); }
        }
        m = 1.0 - smoothstep(rr - 0.06, rr, best);
        c = mix(uPatColor, uPatColor2, step(0.5, rr * 2.0 - 0.4));
      } else if (t == 10) { // veins (ridged noise)
        float n = abs(pNoise(p) * 2.0 - 1.0);
        float n2 = abs(pNoise(p * 2.7 + 9.0) * 2.0 - 1.0);
        m = max(1.0 - smoothstep(0.03, 0.09, n), (1.0 - smoothstep(0.03, 0.07, n2)) * 0.6);
      }
      return vec4(c, clamp(m * uPatStrength, 0.0, 1.0));
    }`;

  function patch(shader) {
    shader.uniforms.uToon = U.uToon;
    shader.uniforms.uToonSoft = U.uToonSoft;
    const pat = this.userData && this.userData.pattern;
    if (pat) {
      Object.assign(shader.uniforms, pat);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vObjPos; varying vec3 vObjN;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvObjPos = position; vObjN = normal;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\n' + PATTERN_GLSL)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec4 skinSP = skinPattern(diffuseColor.rgb); diffuseColor.rgb = mix(diffuseColor.rgb, skinSP.rgb, skinSP.a);`)
        // Glowing patterns (lava veins, bioluminescent spots) also add light.
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          totalEmissiveRadiance += skinSP.rgb * skinSP.a * uPatGlow;`);
    }
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uToon;\nuniform float uToonSoft;')
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        if (uToon > 0.5) {
          // Direct light as a 0..1 amount, snapped to uToon bands (slightly soft edges).
          vec3 dd = reflectedLight.directDiffuse;
          float base = max(max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), 1e-3);
          float l = max(max(dd.r, max(dd.g, dd.b)), 0.0) / base * PI / 3.0;
          float x = clamp(l, 0.0, 1.0) * uToon;
          float band = floor(x);
          float q = (band + smoothstep(0.5 - uToonSoft * uToon, 0.5 + uToonSoft * uToon, fract(x) )) / uToon;
          q = max(q, 0.18);
          reflectedLight.directDiffuse = l > 1e-4 ? dd * (q * 3.0 / PI) / (l * 3.0 / PI) : diffuseColor.rgb * 0.18 / PI;
          // Hard-edged highlights.
          float s = dot(reflectedLight.directSpecular, vec3(0.333));
          reflectedLight.directSpecular = s > 0.12 ? normalize(reflectedLight.directSpecular + 1e-4) * 0.35 : vec3(0.0);
          reflectedLight.indirectDiffuse *= 0.85;
        }`);
  }
  class StyledStandardMaterial extends Base {
    constructor(p) {
      super(p);
      this.onBeforeCompile = patch;
    }
    customProgramCacheKey() { return this.userData && this.userData.pattern ? 'styled-v2-pat' : 'styled-v2'; }
  }
  THREE.MeshStandardMaterial = StyledStandardMaterial;

  // ---------- post pass ----------
  const post = {
    uniforms: {
      tDiffuse: { value: null }, tDepth: { value: null },
      uRes: { value: new THREE.Vector2(1, 1) }, uNear: { value: 1 }, uFar: { value: 30000 }, uTime: { value: 0 },
      uOutline: { value: 0 }, uOutlineWidth: { value: 1.5 }, uOutlineColor: { value: new THREE.Color(0, 0, 0) },
      uDepthThresh: { value: 0.04 }, uColorEdge: { value: 0 },
      uSat: { value: 1 }, uContrast: { value: 1 }, uExposure: { value: 1 },
      uShadowTint: { value: new THREE.Color(1, 1, 1) }, uHighTint: { value: new THREE.Color(1, 1, 1) },
      uDuotone: { value: 0 }, uDuoGamma: { value: 0.7 }, uDuoDark: { value: new THREE.Color(0, 0, 0) }, uDuoLight: { value: new THREE.Color(1, 1, 1) },
      uVignette: { value: 0 }, uGrain: { value: 0 }, uPaper: { value: 0 }, uScan: { value: 0 },
    },
    vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
    fragmentShader: `
      #include <packing>
      varying vec2 vUv;
      uniform sampler2D tDiffuse, tDepth;
      uniform vec2 uRes; uniform float uNear, uFar, uTime;
      uniform float uOutline, uOutlineWidth, uDepthThresh, uColorEdge; uniform vec3 uOutlineColor;
      uniform float uSat, uContrast, uExposure; uniform vec3 uShadowTint, uHighTint;
      uniform float uDuotone, uDuoGamma; uniform vec3 uDuoDark, uDuoLight;
      uniform float uVignette, uGrain, uPaper, uScan;

      float vz(vec2 uv) { return -perspectiveDepthToViewZ(texture2D(tDepth, uv).x, uNear, uFar); }
      float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
      float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
      float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }

      void main() {
        vec3 col = texture2D(tDiffuse, vUv).rgb;

        // Ink outlines: depth jumps (silhouettes) plus colour jumps on solid surfaces (panel edges).
        if (uOutline > 0.0) {
          vec2 px = uOutlineWidth / uRes;
          float dc = texture2D(tDepth, vUv).x;
          float zc = vz(vUv);
          float edge = 0.0, cedge = 0.0;
          float lc = luma(col);
          vec2 offs[4]; offs[0] = vec2(px.x, 0.0); offs[1] = vec2(-px.x, 0.0); offs[2] = vec2(0.0, px.y); offs[3] = vec2(0.0, -px.y);
          for (int i = 0; i < 4; i++) {
            vec2 uv = vUv + offs[i];
            float zn = vz(uv);
            edge = max(edge, abs(zn - zc) / min(zn, zc));
            float ln = luma(texture2D(tDiffuse, uv).rgb);
            cedge = max(cedge, abs(ln - lc) / (max(ln, lc) + 0.05));
          }
          float e = smoothstep(uDepthThresh, uDepthThresh * 2.5, edge);
          // Colour edges only on geometry (not on stars or nebulae).
          if (dc < 0.99999) e = max(e, smoothstep(0.35, 0.6, cedge) * uColorEdge);
          col = mix(col, uOutlineColor, clamp(e * uOutline, 0.0, 1.0));
        }

        col *= uExposure;
        float l = luma(col);
        // Split toning: tint shadows and highlights separately.
        col *= mix(uShadowTint, uHighTint, smoothstep(0.02, 0.5, l));
        // Saturation and contrast (around mid-grey, in linear HDR).
        l = luma(col);
        col = max(mix(vec3(l), col, uSat), 0.0);
        col = 0.18 * pow(col / 0.18 + 1e-5, vec3(uContrast));
        // Duotone: map brightness onto a two-colour ramp, keeping HDR glows bright.
        if (uDuotone > 0.0) {
          l = luma(col);
          vec3 duo = mix(uDuoDark, uDuoLight, smoothstep(0.0, 0.75, pow(l, uDuoGamma))) * max(1.0, l);
          col = mix(col, duo, uDuotone);
        }
        // Paper fibre texture (static) and film grain (animated).
        vec2 fc = gl_FragCoord.xy;
        if (uPaper > 0.0) col *= 1.0 - uPaper * (vnoise(fc * 0.35) * 0.6 + vnoise(fc * 0.06) * 0.4);
        if (uGrain > 0.0) col += (hash(fc + fract(uTime) * 91.7) - 0.5) * uGrain * (0.05 + luma(col));
        if (uScan > 0.0) col *= 1.0 - uScan * (0.5 + 0.5 * sin(fc.y * 3.14159));
        if (uVignette > 0.0) col *= 1.0 - uVignette * smoothstep(0.35, 1.05, length((vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0)) * 1.25);
        gl_FragColor = vec4(col, 1.0);
      }`,
  };

  class StylePass {
    constructor(camera) {
      this.enabled = true; this.needsSwap = true; this.clear = false; this.renderToScreen = false;
      this.camera = camera;
      this.material = new THREE.ShaderMaterial({
        uniforms: post.uniforms, vertexShader: post.vertexShader, fragmentShader: post.fragmentShader,
        depthTest: false, depthWrite: false,
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute([-1, 3, 0, -1, -1, 0, 3, -1, 0], 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 2, 0, 0, 2, 0], 2));
      this.quad = new THREE.Mesh(geo, this.material);
      this.quad.frustumCulled = false;
      this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    setSize(w, h) { post.uniforms.uRes.value.set(w, h); }
    render(renderer, writeBuffer, readBuffer) {
      const u = post.uniforms;
      u.tDiffuse.value = readBuffer.texture;
      u.tDepth.value = readBuffer.depthTexture;
      u.uNear.value = this.camera.near; u.uFar.value = this.camera.far;
      u.uTime.value = performance.now() / 1000;
      renderer.setRenderTarget(this.renderToScreen ? null : writeBuffer);
      renderer.render(this.quad, this.cam);
    }
    dispose() { this.material.dispose(); this.quad.geometry.dispose(); }
  }

  // ---------- presets ----------
  // Palettes recolour the shared materials by role; anything not listed keeps its original colour.
  const STYLES = {
    classic: {
      name: 'Classic',
      desc: 'Lit metal, soft glow. The original look.',
      toon: 0, outline: 0, bloom: [0.7, 0.5, 0.85],
    },
    cel: {
      name: 'Comic Cel',
      desc: 'Flat-shaded bands and bold black ink lines.',
      toon: 3, toonSoft: 0.05, outline: 1, outlineWidth: 2.2, outlineColor: 0x05070c, depthThresh: 0.02, colorEdge: 0.9,
      sat: 1.25, contrast: 1.08, exposure: 1.1, vignette: 0.25, bloom: [0.55, 0.35, 0.9],
      palette: {
        player: { hull: 0x9fb4cc, hullLight: 0xe4ecf5, hullDark: 0x3b4f6e, trim: 0x22324a, ochre: 0xf2b33d, accent: 0x2be3ff, window: 0xfff4c2 },
        pirate: { hull: 0xb0574a, hullLight: 0xe0a080, hullDark: 0x4a1d1d, trim: 0x2a1212, ochre: 0x6e2a1e, accent: 0xff4a1a, window: 0xffd38a },
      },
    },
    ink: {
      name: 'Ink Wash',
      desc: 'Sepia ink on paper: duotone, brush outlines, paper grain.',
      toon: 2, toonSoft: 0.12, outline: 0.9, outlineWidth: 2.6, outlineColor: 0x1a0f08, depthThresh: 0.02, colorEdge: 1,
      sat: 0.6, contrast: 1.05, exposure: 1.15, duotone: 0.85, duoGamma: 0.42, duoDark: 0x120d12, duoLight: 0xf1e3c6,
      shadowTint: 0xb9b0d6, highTint: 0xfff0d2, paper: 0.18, grain: 0.05, vignette: 0.55, bloom: [0.45, 0.6, 0.9],
      palette: {
        player: { hull: 0xd8cfbf, hullLight: 0xf3ecdd, hullDark: 0x6e6457, trim: 0x3a322a, ochre: 0xb8743a, accent: 0x7fe0ff, window: 0xfff0c8 },
        pirate: { hull: 0x8a5040, hullLight: 0xb57a5a, hullDark: 0x3a1c14, trim: 0x22120c, ochre: 0x8a2a1a, accent: 0xff3a1a, window: 0xffc9a0 },
      },
    },
    synth: {
      name: 'Synthwave',
      desc: 'Neon magenta and teal, banded shading, scanlines.',
      toon: 4, toonSoft: 0.04, outline: 0.85, outlineWidth: 1.8, outlineColor: 0x14002a, depthThresh: 0.025, colorEdge: 0.5,
      sat: 1.35, contrast: 1.1, exposure: 1.05, shadowTint: 0xb07cff, highTint: 0xffc2e6, scan: 0.12, vignette: 0.45, grain: 0.02,
      bloom: [0.85, 0.55, 0.78],
      palette: {
        player: { hull: 0x5a4b8f, hullLight: 0x9b8fd6, hullDark: 0x231a45, trim: 0x150f2e, ochre: 0x2fd6c6, accent: 0x2bfff0, window: 0xff6ad5 },
        pirate: { hull: 0x8f3b5e, hullLight: 0xd66a8f, hullDark: 0x3a1024, trim: 0x200814, ochre: 0xff8a3d, accent: 0xff2a6d, window: 0xffb347 },
      },
    },
  };

  // Roles: base colour for lit parts, emissive colour for glowing ones.
  const COLOR_ROLES = ['hull', 'hullLight', 'hullDark', 'trim', 'ochre'];
  const EMISSIVE_ROLES = ['accent', 'window'];
  function remember(m) {
    if (!m.userData.orig) m.userData.orig = { color: m.color.clone(), emissive: m.emissive ? m.emissive.clone() : null };
  }
  function recolor(T, pal) {
    if (!T) return;
    for (const r of COLOR_ROLES) {
      const m = T[r]; if (!m) continue;
      remember(m);
      if (pal && pal[r] != null) m.color.set(pal[r]); else m.color.copy(m.userData.orig.color);
    }
    for (const r of EMISSIVE_ROLES) {
      const m = T[r]; if (!m || !m.emissive) continue;
      remember(m);
      if (pal && pal[r] != null) m.emissive.set(pal[r]); else m.emissive.copy(m.userData.orig.emissive);
    }
  }

  let pass = null, bloomPass = null, current = null;
  const col = (v, def) => new THREE.Color(v != null ? v : def);

  SR.style = {
    STYLES,
    uniforms: post.uniforms, // for tuning from the console
    // Called by main.js once the composer exists.
    init(composer, camera, bloom) {
      pass = new StylePass(camera);
      bloomPass = bloom;
      composer.insertPass(pass, composer.passes.indexOf(bloom) + 1);
    },
    get current() { return current; },
    set(key) {
      const s = STYLES[key] || STYLES.classic;
      current = STYLES[key] ? key : 'classic';
      U.uToon.value = s.toon || 0;
      U.uToonSoft.value = s.toonSoft != null ? s.toonSoft : 0.05;
      const u = post.uniforms;
      u.uOutline.value = s.outline || 0;
      u.uOutlineWidth.value = s.outlineWidth || 1.5;
      u.uOutlineColor.value.copy(col(s.outlineColor, 0x000000));
      u.uDepthThresh.value = s.depthThresh || 0.04;
      u.uColorEdge.value = s.colorEdge || 0;
      u.uSat.value = s.sat != null ? s.sat : 1;
      u.uContrast.value = s.contrast != null ? s.contrast : 1;
      u.uExposure.value = s.exposure != null ? s.exposure : 1;
      u.uShadowTint.value.copy(col(s.shadowTint, 0xffffff));
      u.uHighTint.value.copy(col(s.highTint, 0xffffff));
      u.uDuotone.value = s.duotone || 0;
      u.uDuoGamma.value = s.duoGamma || 0.7;
      u.uDuoDark.value.copy(col(s.duoDark, 0x000000));
      u.uDuoLight.value.copy(col(s.duoLight, 0xffffff));
      u.uVignette.value = s.vignette || 0;
      u.uGrain.value = s.grain || 0;
      u.uPaper.value = s.paper || 0;
      u.uScan.value = s.scan || 0;
      // Classic skips the pass entirely (no cost).
      if (pass) pass.enabled = current !== 'classic';
      if (bloomPass && s.bloom) [bloomPass.strength, bloomPass.radius, bloomPass.threshold] = s.bloom;
      const pal = s.palette || {};
      // Structures first: their glow materials are cloned from the player's ship
      // materials on first use, so they must be created before those are recoloured.
      recolor(SR.structureMaterials && SR.structureMaterials(), pal.player);
      recolor(SR.teamMaterials && SR.teamMaterials('player'), pal.player);
      recolor(SR.teamMaterials && SR.teamMaterials('pirate'), pal.pirate);
    },
  };
})();
