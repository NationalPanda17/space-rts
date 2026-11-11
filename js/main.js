// Boot: renderer, bloom pipeline, world setup (new game or autosave) and the main loop.
(async function () {
  'use strict';
  const S = SR.state;

  const canvas = document.getElementById('game');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  const pr = Math.min(devicePixelRatio, 2);
  renderer.setPixelRatio(pr);
  renderer.setSize(innerWidth, innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(45, innerWidth / innerHeight, 1, 30000);
  S.scene = scene; S.camera = camera; S.renderer = renderer;

  // Lighting: a warm distant sun plus cool fill from the nebulae.
  const sun = new THREE.DirectionalLight(0xfff1dd, 2.6);
  sun.position.set(1, 0.9, 0.35);
  scene.add(sun);
  scene.add(new THREE.HemisphereLight(0x4a6aa8, 0x1a0e24, 0.9));
  const rim = new THREE.DirectionalLight(0x6a5cff, 0.8);
  rim.position.set(-0.6, 0.3, -1);
  scene.add(rim);

  // Post: MSAA HDR scene target -> bloom -> tone map / sRGB.
  // Note: bloom spreads any NaN pixel into big black blocks, so sim code must
  // never feed NaN into colours (see the dt guards in ships.js).
  // Scene targets carry a depth texture for the art-style outline pass. It must be
  // attached before the target is first used, so quality changes build new targets.
  function makeTarget(p, samples) {
    const t = new THREE.WebGLRenderTarget(Math.round(innerWidth * p), Math.round(innerHeight * p), { type: THREE.HalfFloatType, samples });
    t.depthTexture = new THREE.DepthTexture(t.width, t.height);
    t.depthTexture.type = THREE.UnsignedIntType;
    return t;
  }
  const rt = makeTarget(pr, 4);
  const composer = new THREE.EffectComposer(renderer, rt);
  composer.addPass(new THREE.RenderPass(scene, camera));
  const bloom = new THREE.UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.7, 0.5, 0.85);
  composer.addPass(bloom);
  // Cap how bright a pixel can be on its way into bloom. Where many additive sparks
  // or engine glows overlap, values reach 30+, and the blur's fixed-size kernels then
  // show their square footprint as glowing squares. Also drop NaN/Inf, which would
  // spread into blocks.
  bloom.materialHighPassFilter.fragmentShader = bloom.materialHighPassFilter.fragmentShader.replace(
    'vec4 texel = texture2D( tDiffuse, vUv );',
    `vec4 texel = texture2D( tDiffuse, vUv );
     if (any(isnan(texel.rgb)) || any(isinf(texel.rgb))) texel.rgb = vec3(0.0);
     { float L0 = luminance(texel.rgb); if (L0 > 3.0) texel.rgb *= 3.0 / L0; }`);
  bloom.materialHighPassFilter.needsUpdate = true;
  composer.addPass(new THREE.OutputPass());

  // Quality presets. Render resolution is by far the biggest GPU cost, then bloom
  // and MSAA; bloom at reduced size looks almost identical because it's blurry anyway.
  const QUALITY = {
    high: { pr: 2, samples: 4, bloom: 1 },
    balanced: { pr: 1.5, samples: 2, bloom: 0.4 },
    performance: { pr: 1, samples: 2, bloom: 0.35 },
  };
  // Auto: a ladder of render scales it walks down when frames run slow and back
  // up when there's headroom.
  const AUTO_LADDER = [
    { pr: 2, samples: 4, bloom: 0.5 },
    { pr: 1.5, samples: 2, bloom: 0.4 },
    { pr: 1.25, samples: 2, bloom: 0.35 },
    { pr: 1, samples: 2, bloom: 0.35 },
    { pr: 0.85, samples: 2, bloom: 0.3 },
  ];
  SR.style.init(composer, camera, bloom);
  let bloomScale = 1;
  const bloomSetSize = bloom.setSize.bind(bloom);
  // Never let bloom drop below half the window's CSS size: at lower resolutions each
  // glowing pixel smears into a visible soft square once it's upsampled.
  bloom.setSize = (w, h) => bloomSetSize(
    Math.max(Math.round(w * bloomScale), Math.round(innerWidth * 0.5)),
    Math.max(Math.round(h * bloomScale), Math.round(innerHeight * 0.5)));
  SR.gfx = {
    level: null,
    autoStep: 1,
    _applied: '',
    apply(Q) {
      const p = Math.min(devicePixelRatio, Q.pr);
      const key = `${p}|${Q.samples}|${Q.bloom}`;
      if (key === this._applied) return;
      this._applied = key;
      bloomScale = Q.bloom;
      renderer.setPixelRatio(p);
      composer.reset(makeTarget(p, Q.samples)); // also disposes the old targets
      composer.setPixelRatio(p);
      dispatchEvent(new Event('resize')); // everything that sizes itself to the canvas
    },
    setQuality(level) {
      this.level = level === 'auto' || QUALITY[level] ? level : 'auto';
      if (this.level === 'auto') {
        // Start one step below the top on retina screens; the tuner moves from there.
        this.autoStep = Math.min(this.autoStep, AUTO_LADDER.length - 1);
        this.apply(AUTO_LADDER[this.autoStep]);
      } else this.apply(QUALITY[this.level]);
    },
    get scaleLabel() { return `${renderer.getPixelRatio().toFixed(2)}x`; },
  };

  // Auto-quality tuner. Uses the median of recent frame times (ignoring huge gaps
  // from a hidden or throttled tab) so one hitch never changes the resolution.
  const tuner = {
    times: [], cool: 3, banned: {},
    // `raw` is the time this frame's own work took (simulate + render, which blocks
    // when the GPU is behind), not the gap between frames: a throttled or unfocused
    // window has long gaps but light frames, and must not drag quality down.
    tick(raw) {
      if (SR.gfx.level !== 'auto' || document.hidden || raw > 0.25) return;
      this.times.push(raw);
      if (this.times.length > 90) this.times.shift();
      this.cool -= raw;
      if (this.cool > 0 || this.times.length < 60) return;
      const med = [...this.times].sort((x, y) => x - y)[this.times.length >> 1];
      const step = SR.gfx.autoStep;
      const now = performance.now();
      if (med > 0.02 && step < AUTO_LADDER.length - 1) {
        // Too slow: drop a step, and don't climb back to this one for a while.
        this.banned[step] = now + 45000;
        this.move(step + 1);
      } else if (med < 0.009 && step > 0 && !(this.banned[step - 1] > now)) {
        this.move(step - 1);
      }
    },
    move(step) {
      SR.gfx.autoStep = step;
      SR.gfx.apply(AUTO_LADDER[step]);
      this.times.length = 0;
      this.cool = 3;
      if (SR.settings && SR.settings.onAutoChange) SR.settings.onAutoChange();
    },
  };


  // World systems.
  const background = new SR.Background(scene, S.seed);
  SR.world = SR.makeScenery(scene);
  SR.ore = new SR.OreField(scene, S.seed);
  SR.perf.init(scene);
  SR.combat.init(scene);
  SR.fog.init(scene);
  const rts = (S.rtsCamera = new SR.RTSCamera(camera, canvas));
  const hud = (SR.hud = new SR.HUD());
  SR.build = new SR.BuildMode();
  const controls = (SR.controls = new SR.Controls(canvas, rts, hud, SR.build));
  SR.minimap = new SR.Minimap();

  // Load the autosave, or set up a fresh game.
  const save = await SR.save.load();
  // Designs and tech come first: ship and structure stats depend on them.
  SR.designs.init(save && save.designs);
  SR.research.init(save && save.research);
  if (save) {
    controls.groups = SR.save.apply(save);
    hud.updateGroups(controls.groups);
    hud.setSaveStatus('Loaded');
    hud.radio('Command link re-established. Welcome back.');
    hud.toggleHelp(false);
  } else {
    newGame();
    hud.radio('Command link established.');
    setTimeout(() => hud.radio('Harvesters are mining. Build power and a refinery.'), 1600);
    setTimeout(() => hud.radio('Intel: pirate activity to the north-east. Expect raids.'), 4500);
  }
  SR.sectors.stream();
  SR.fog.prime();
  SR.save.ready = true;
  hud.updateSelection();

  function newGame() {
    S.credits = 5000;
    SR.structures.add('hub', -40, 40, Math.PI);
    const fleet = [
      ['cruiser', 0, 0],
      ['frigate', -30, 18], ['frigate', 30, 18],
      ['gunship', -18, -26], ['gunship', 0, -30], ['gunship', 18, -26],
      ['fighter', -40, -45], ['fighter', -34, -50], ['fighter', -28, -45],
      ['fighter', 28, -45], ['fighter', 34, -50], ['fighter', 40, -45],
    ];
    for (const [type, x, z] of fleet) S.ships.push(new SR.Ship(scene, type, x + 40, z - 20, Math.PI));
    S.ships.push(new SR.Ship(scene, 'harvester', -55, -5, Math.PI));
    S.ships.push(new SR.Ship(scene, 'harvester', -25, -5, Math.PI));
    SR.directors.init(null); // pirate outpost, swarmer hive, leviathan timer
  }

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    composer.setSize(innerWidth, innerHeight);
  });

  const clock = new THREE.Clock();
  function simulate(dt) {
    S.time += dt;
    const t = S.time;
    SR.perf.begin();

    SR.helm.update(dt);
    rts.update(dt);
    SR.sectors.update(dt);
    SR.directors.update(dt);
    SR.gates.update();
    SR.ai.update(dt);
    SR.structures.update(dt, t);
    SR.research.update(dt);
    SR.ruins.update(dt);
    for (const s of S.ships) s.update(dt, t);
    SR.separateShips(S.ships, S.structures, dt);
    SR.combat.update(dt, t);
    SR.ore.update(dt);
    controls.update(dt, t);
    SR.world.update(dt, t);
    SR.fog.update(dt, t);
    background.update(camera, t);
    hud.tick(dt);
    if (SR.techUI) SR.techUI.tick(dt);
    SR.save.tick(dt);
    SR.perf.finish(camera, renderer);
  }
  function frame() {
    const raw = clock.getDelta();
    const t0 = performance.now();
    const dt = Math.min(raw, 0.05);
    if (dt > 0) simulate(dt);
    composer.render();
    tuner.tick((performance.now() - t0) / 1000);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  SR.debug = {
    scene, camera, renderer, composer, bloom, controls, rts,
    // Advance the game without the render loop (testing in a hidden tab).
    step(seconds, dt = 1 / 30) {
      for (let t = 0; t < seconds; t += dt) simulate(dt);
      composer.render();
    },
  };
})();
