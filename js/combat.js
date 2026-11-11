// Combat: weapon fire, projectiles, beams, shields, damage, death, and the
// particle effects that sell it (impacts, explosions, shockwaves).
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;

  const TEAM_FX = {
    player: { laser: new THREE.Color(0.4, 1.6, 2.4), bolt: new THREE.Color(0.6, 1.8, 2.6) },
    pirate: { laser: new THREE.Color(2.6, 0.6, 0.25), bolt: new THREE.Color(2.8, 0.9, 0.3) },
    monster: { laser: new THREE.Color(2.2, 0.3, 2.0), bolt: new THREE.Color(0.6, 2.6, 0.4) },
  };
  const fx = (team) => TEAM_FX[team] || TEAM_FX.player;

  // ---------- unit queries ----------
  function* units() {
    for (const s of S.ships) if (s.alive) yield s;
    for (const s of S.structures) if (s.alive) yield s;
  }
  // Neutral things (stations, wrecks) are never targets and never shoot.
  const hostile = (a, b) => a.team !== b.team && a.team !== 'neutral' && b.team !== 'neutral';

  // Spatial grid of every unit, rebuilt lazily once per simulation step, so
  // target searches only look at nearby cells instead of every unit in the game.
  const GCELL = 64;
  const grid = new Map();
  let gridStamp = -1, gridMaxR = 0;
  const gkey = (cx, cz) => cx * 100003 + cz;
  function buildGrid() {
    if (gridStamp === S.time) return;
    gridStamp = S.time;
    for (const a of grid.values()) a.length = 0;
    gridMaxR = 0;
    for (const o of units()) {
      const k = gkey(Math.floor(o.pos.x / GCELL), Math.floor(o.pos.z / GCELL));
      let a = grid.get(k);
      if (!a) { a = []; grid.set(k, a); }
      a.push(o);
      if (o.radius > gridMaxR) gridMaxR = o.radius;
    }
    if (grid.size > 4000) { for (const [k, a] of grid) if (!a.length) grid.delete(k); }
  }

  function nearestHostile(u, range, from = u.pos, filter = null) {
    buildGrid();
    let best = null, bd = range;
    const reach = range + gridMaxR;
    const cx0 = Math.floor((from.x - reach) / GCELL), cx1 = Math.floor((from.x + reach) / GCELL);
    const cz0 = Math.floor((from.z - reach) / GCELL), cz1 = Math.floor((from.z + reach) / GCELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cz = cz0; cz <= cz1; cz++) {
        const a = grid.get(gkey(cx, cz));
        if (!a) continue;
        for (const o of a) {
          if (!o.alive || !hostile(u, o)) continue;
          const d = Math.hypot(o.pos.x - from.x, o.pos.z - from.z) - o.radius;
          if (d >= bd) continue;
          if (filter && !filter(o)) continue;
          bd = d; best = o;
        }
      }
    }
    return best;
  }

  // Mount point of a weapon in world space (ignores roll; good enough top-down).
  function mountWorld(u, w, out) {
    const a = u.facing, c = Math.cos(a), s = Math.sin(a), p = w.def.p;
    return out.set(u.pos.x + p[0] * c + p[2] * s, Math.max(0.5, p[1]), u.pos.z - p[0] * s + p[2] * c);
  }

  function inArc(u, w, from, target) {
    if (w.def.arc >= Math.PI) return true;
    const ang = Math.atan2(target.pos.x - from.x, target.pos.z - from.z);
    return Math.abs(U.angleDiff(ang, u.facing)) <= w.def.arc;
  }

  function inRange(w, from, t) {
    return Math.hypot(t.pos.x - from.x, t.pos.z - from.z) - t.radius <= w.def.range;
  }

  // ---------- render pools ----------
  let projMesh, beamLines, particles, flashes = [], rings = [], shields = [];
  const MAX_PROJ = 1200, MAX_BEAM = 600, MAX_PART = 6000;
  const projectiles = [];
  const beams = [];
  const parts = [];

  function init(scene) {
    // Projectiles: glowing stretched boxes, one draw call.
    projMesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshBasicMaterial({ color: 0xffffff, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false }),
      MAX_PROJ
    );
    projMesh.count = 0;
    projMesh.frustumCulled = false;
    projMesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(MAX_PROJ * 3), 3);
    scene.add(projMesh);

    // Beams: line segments with per-vertex colour.
    const bg = new THREE.BufferGeometry();
    bg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_BEAM * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    bg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_BEAM * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage));
    beamLines = new THREE.LineSegments(bg, new THREE.LineBasicMaterial({
      vertexColors: true, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    beamLines.frustumCulled = false;
    scene.add(beamLines);

    // Particles: CPU-simulated additive points.
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX_PART * 3), 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAX_PART * 3), 3).setUsage(THREE.DynamicDrawUsage));
    pg.setAttribute('size', new THREE.BufferAttribute(new Float32Array(MAX_PART), 1).setUsage(THREE.DynamicDrawUsage));
    particles = new THREE.Points(pg, new THREE.ShaderMaterial({
      uniforms: { uScale: { value: innerHeight * S.renderer.getPixelRatio() * 0.5 } },
      vertexShader: `attribute vec3 color; attribute float size; varying vec3 vC; uniform float uScale;
        void main(){ vC = color; vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = clamp(size * uScale / -mv.z, 0.0, 256.0); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: `varying vec3 vC; void main(){ float r = length(gl_PointCoord - 0.5) * 2.0;
        float a = 1.0 - smoothstep(0.0, 1.0, r); /* not smoothstep(1,0,r): reversed edges are undefined, square sprites */ gl_FragColor = vec4(vC * a * a, 1.0); }`,
      blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    }));
    particles.frustumCulled = false;
    scene.add(particles);
    addEventListener('resize', () => { particles.material.uniforms.uScale.value = innerHeight * S.renderer.getPixelRatio() * 0.5; });
  }

  // Pooled sprite / mesh helpers.
  function flash(pos, size, color, life = 0.35) {
    let f = flashes.find((x) => x.t >= x.life);
    if (!f) {
      if (flashes.length > 80) return;
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: U.glowTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true,
      }));
      S.scene.add(sp);
      f = { sp, t: 0, life: 0 };
      flashes.push(f);
    }
    f.sp.visible = true;
    f.sp.position.copy(pos);
    f.sp.material.color.copy(color);
    f.size = size; f.t = 0; f.life = life;
  }

  function shockwave(pos, radius, color) {
    let r = rings.find((x) => x.t >= x.life);
    if (!r) {
      if (rings.length > 30) return;
      const m = new THREE.Mesh(
        new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ blending: THREE.AdditiveBlending, transparent: true, depthWrite: false })
      );
      S.scene.add(m);
      r = { m, t: 0, life: 0 };
      rings.push(r);
    }
    r.m.visible = true;
    r.m.position.set(pos.x, 0.3, pos.z);
    r.m.material.color.copy(color);
    r.radius = radius; r.t = 0; r.life = 0.9;
  }

  const SHIELD_MAT = () => (SR._shieldMat ||= new THREE.ShaderMaterial({
    uniforms: { uA: { value: 1 } },
    vertexShader: `varying vec3 vN; varying vec3 vV; void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0);
      vN = normalize(normalMatrix*normal); vV = normalize(-mv.xyz); gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uA; varying vec3 vN; varying vec3 vV; void main(){
      float rim = pow(max(0.0, 1.0 - abs(dot(vN, vV))), 2.5); gl_FragColor = vec4(vec3(0.3, 0.9, 1.8) * rim * uA, 1.0); }`,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
  }));

  function shieldHit(u) {
    let b = shields.find((x) => x.u === u) || shields.find((x) => x.t >= x.life);
    if (!b) {
      if (shields.length > 40) return;
      const m = new THREE.Mesh(new THREE.IcosahedronGeometry(1, 2), SHIELD_MAT().clone());
      m.scale.set(1, 0.5, 1);
      S.scene.add(m);
      b = { m, t: 0, life: 0 };
      shields.push(b);
    }
    b.u = u; b.t = 0; b.life = 0.4;
    b.m.visible = true;
  }

  function spawn(x, y, z, vx, vy, vz, life, size, r, g, b) {
    if (parts.length >= MAX_PART) parts.shift();
    parts.push({ x, y, z, vx, vy, vz, life, max: life, size, r, g, b });
  }

  function sparks(pos, color, n = 6, speed = 18) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = speed * (0.3 + Math.random());
      spawn(pos.x, pos.y, pos.z, Math.cos(a) * v, (Math.random() - 0.3) * v * 0.5, Math.sin(a) * v,
        0.2 + Math.random() * 0.25, 0.8 + Math.random() * 0.8, color.r, color.g, color.b);
    }
  }

  function explosion(pos, radius, organic) {
    const n = Math.min(160, 18 + radius * 9);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, v = (6 + Math.random() * 22) * Math.sqrt(radius) * 0.6;
      const hot = Math.random();
      const c = organic ? [1.6 * hot + 0.4, 0.2, 1.4 + hot] : [2.4, 1.0 + hot * 1.2, 0.3 + hot * 0.6];
      spawn(pos.x, 0.5 + Math.random() * radius * 0.3, pos.z, Math.cos(a) * v, (Math.random() - 0.2) * v * 0.4, Math.sin(a) * v,
        0.5 + Math.random() * 1.0, (1 + Math.random() * 2.5) * Math.sqrt(radius), c[0], c[1], c[2]);
    }
    // Lingering embers / smoke-ish dim particles.
    for (let i = 0; i < n * 0.4; i++) {
      const a = Math.random() * Math.PI * 2, v = Math.random() * 6;
      spawn(pos.x + (Math.random() - 0.5) * radius, 0.5, pos.z + (Math.random() - 0.5) * radius,
        Math.cos(a) * v, 0, Math.sin(a) * v, 1.5 + Math.random() * 1.5, radius * 0.6, 0.35, 0.15, 0.08);
    }
    flash(pos, radius * 7, organic ? new THREE.Color(1.6, 0.4, 1.6) : new THREE.Color(2.6, 1.6, 0.8), 0.5);
    shockwave(pos, radius * 4, organic ? new THREE.Color(0.8, 0.2, 0.9) : new THREE.Color(1.2, 0.7, 0.3));
  }

  // ---------- firing ----------
  const _from = new THREE.Vector3();

  function addBeam(a, b, color, life, strands = 1, spread = 0) {
    for (let i = 0; i < strands; i++) {
      if (beams.length >= MAX_BEAM) beams.shift();
      const o = spread ? (i - (strands - 1) / 2) * spread : 0;
      // Offset perpendicular in the ground plane for thick beams.
      const dx = b.x - a.x, dz = b.z - a.z, L = Math.hypot(dx, dz) || 1;
      const px = (-dz / L) * o, pz = (dx / L) * o;
      beams.push({ ax: a.x + px, ay: a.y, az: a.z + pz, bx: b.x + px, by: b.y, bz: b.z + pz, color, life, max: life });
    }
  }

  function fire(u, w, t) {
    const d = w.def;
    const from = mountWorld(u, w, new THREE.Vector3());
    const col = fx(u.team);
    if (SR.audio) SR.audio.weapon(d.type, from, u.team);
    if (u.kind === 'structure') u.aim = Math.atan2(t.pos.x - from.x, t.pos.z - from.z);

    switch (d.type) {
      case 'ion': {
        // Crackling blue beam: devastating against shields, weak on bare hull.
        const hit = t.pos.clone().setY(0.8);
        addBeam(from, hit, new THREE.Color(0.6, 1.2, 3.2), 0.18, 3, 0.25);
        damage(t, d.dmg, u, hit, { vsShield: d.vsShield, vsHull: d.vsHull });
        sparks(hit, new THREE.Color(0.6, 1.2, 3.0), 6, 10);
        break;
      }
      case 'laser': {
        const hit = t.pos.clone().add(new THREE.Vector3((Math.random() - 0.5) * t.radius, 0.6, (Math.random() - 0.5) * t.radius));
        addBeam(from, hit, col.laser, 0.09);
        damage(t, d.dmg, u, hit);
        break;
      }
      case 'bite': {
        damage(t, d.dmg, u, t.pos);
        sparks(t.pos, (SR.skins.glowColor(u.skin) || new THREE.Color(2.4, 0.3, 2.1)).multiplyScalar(0.66), 8, 12);
        break;
      }
      case 'lance': {
        // Charge handled by the caller; here the beam lands.
        const dir = new THREE.Vector3(Math.sin(u.facing), 0, Math.cos(u.facing));
        const end = from.clone().addScaledVector(dir, d.range);
        // Hits everything hostile along the line, not just the target.
        for (const o of units()) {
          if (!hostile(u, o)) continue;
          const rx = o.pos.x - from.x, rz = o.pos.z - from.z;
          const along = rx * dir.x + rz * dir.z;
          if (along < 0 || along > d.range + o.radius) continue;
          const perp = Math.abs(rx * dir.z - rz * dir.x);
          if (perp < o.radius + 1.5) damage(o, d.dmg, u, o.pos);
        }
        addBeam(from, end, new THREE.Color(1.0, 2.4, 3.2), 0.45, 5, 0.35);
        flash(from, 14, new THREE.Color(1.2, 2.2, 3.0), 0.4);
        break;
      }
      default: {
        // Projectiles: cannon, rail, missile, acid.
        const speed = d.speed;
        const dist = Math.hypot(t.pos.x - from.x, t.pos.z - from.z);
        const tt = dist / speed;
        const aim = new THREE.Vector3(t.pos.x + t.vel.x * tt, 0.6, t.pos.z + t.vel.z * tt);
        const spread = d.type === 'rail' ? 0.004 : d.type === 'acid' ? 0.05 : d.type === 'torpedo' ? 0 : 0.025;
        const dir = aim.sub(from).normalize();
        dir.x += (Math.random() - 0.5) * spread * 2;
        dir.z += (Math.random() - 0.5) * spread * 2;
        dir.normalize();
        if (projectiles.length >= MAX_PROJ) projectiles.shift();
        const color = d.type === 'torpedo' ? new THREE.Color(2.8, 0.6, 2.4)
          : d.type === 'acid' ? (SR.skins.glowColor(u.skin) || new THREE.Color(0.6, 2.6, 0.4))
          : d.type === 'missile' ? new THREE.Color(2.6, 1.6, 0.6)
          : d.type === 'rail' ? new THREE.Color(2.0, 2.4, 3.0) : col.bolt;
        projectiles.push({
          type: d.type, team: u.team, src: u, target: t, dmg: d.dmg, splash: d.splash || 0,
          pos: from.clone(), vel: dir.multiplyScalar(d.type === 'missile' || d.type === 'torpedo' ? speed * 0.4 : speed), speed,
          life: d.range / speed * 1.4 + (d.type === 'missile' || d.type === 'torpedo' ? 2 : 0),
          len: d.type === 'rail' ? 6 : d.type === 'missile' ? 1.4 : d.type === 'torpedo' ? 2.4 : d.type === 'acid' ? 1.6 : 2.2,
          width: d.type === 'acid' ? 1.4 : d.type === 'torpedo' ? 1.8 : d.type === 'rail' ? 0.3 : 0.45, color,
        });
        if (d.type === 'rail') flash(from, 6, color, 0.15);
      }
    }
  }

  function updateWeapons(u, dt) {
    if (!u.weapons.length) return;
    if (u.kind === 'structure' && !u.built) return;
    const forced = u.cmd && u.cmd.type === 'attack' ? u.cmd.target : null;
    const holdFire = u.stance === 'hold' && !forced;
    const manual = !!u.helm;
    for (const w of u.weapons) {
      w.cd -= dt;
      const fixed = w.def.arc < Math.PI;
      if (w.def.type === 'lance' && w.charge > 0) {
        // Charging: glow at the muzzle, fire when done (if still lined up).
        w.charge -= dt;
        mountWorld(u, w, _from);
        if (Math.random() < 0.6) spawn(_from.x, _from.y, _from.z, (Math.random() - 0.5) * 6, 0, (Math.random() - 0.5) * 6, 0.2, 2.5, 0.6, 1.6, 2.4);
        if (w.charge <= 0) { fire(u, w, w.target || { pos: _from, vel: new THREE.Vector3(), radius: 1 }); w.cd = w.def.cd; }
        continue;
      }
      if (w.cd > 0) continue;
      if (holdFire && !manual) continue;
      // In manual control, fixed guns only fire on the trigger.
      if (manual && fixed && !SR.helm.trigger) continue;
      mountWorld(u, w, _from);
      let t = null;
      const prefer = forced || u.target;
      if (prefer && prefer.alive && hostile(u, prefer) && inRange(w, _from, prefer) && inArc(u, w, _from, prefer)) t = prefer;
      if (!t && !(forced && u.stance === 'hold')) {
        t = nearestHostile(u, w.def.range, _from, (o) => inArc(u, w, _from, o));
      }
      if (!t) {
        // Nothing to shoot: look again shortly rather than every frame.
        if (!manual) { w.cd = 0.12 + Math.random() * 0.1; continue; }
        if (manual && fixed && SR.helm.trigger) {
          // Fire blind down the nose.
          const dir = new THREE.Vector3(Math.sin(u.facing), 0, Math.cos(u.facing));
          t = { pos: _from.clone().addScaledVector(dir, w.def.range * 0.9), vel: new THREE.Vector3(), radius: 1, alive: true, team: '__none' };
          if (w.def.type === 'laser') { addBeam(_from, t.pos, fx(u.team).laser, 0.08); w.cd = w.def.cd; continue; }
        } else continue;
      }
      if (w.def.type === 'lance') {
        w.charge = w.def.charge;
        w.target = t;
        if (u.team === 'player' && u.selected) SR.hud.radio('Lance charging!');
        if (SR.audio) SR.audio.lanceCharge(u.pos);
        continue;
      }
      fire(u, w, t);
      w.cd = w.def.cd * (0.85 + Math.random() * 0.3);
    }
  }

  // ---------- damage ----------
  let lastAlert = -99;

  function damage(t, amount, src, at, mods) {
    if (!t || !t.alive || t.team === '__none' || t.team === 'neutral') return;
    t.lastHit = S.time;
    if (src && src.alive !== false) t.lastAttacker = src;
    const vsS = (mods && mods.vsShield) || 1, vsH = (mods && mods.vsHull) || 1;
    // Work in "shield damage" units while shields hold, then convert the rest.
    let dmg = amount;
    if (t.shield > 0) {
      const absorbed = Math.min(t.shield, dmg * vsS);
      t.shield -= absorbed;
      dmg -= absorbed / vsS;
      shieldHit(t);
      if (SR.audio) SR.audio.shield(t.pos);
    }
    if (dmg > 0) {
      dmg *= vsH * (1 - ((t.def && t.def.armor) || 0));
      t.hp -= dmg;
      if (at) sparks(at, new THREE.Color(2.4, 1.4, 0.5), 4, 14);
    }
    // Fighting involving the player drives the music's intensity.
    if (SR.audio && (t.team === 'player' || (src && src.team === 'player'))) SR.audio.combat(t.team === 'player' ? 0.02 : 0.012);
    if (t.team === 'player' && S.time - lastAlert > 10) {
      lastAlert = S.time;
      SR.hud.alert(t.pos, `${t.name} under attack!`);
    }
    if (t.hp <= 0) kill(t, src);
  }

  function kill(u, src) {
    if (!u.alive) return;
    explosion(u.pos, u.radius, u.team === 'monster');
    if (SR.audio) SR.audio.explosion(u.pos, u.radius, u.team === 'monster');
    // Big blasts near the camera shake it.
    const cam = S.rtsCamera, d = Math.hypot(u.pos.x - cam.target.x, u.pos.z - cam.target.z);
    if (d < cam.dist * 1.2) cam.addShake(Math.min(1, u.radius / 14) * (1 - d / (cam.dist * 1.2)));
    if (u.team === 'player') {
      SR.hud.radio(u.kind === 'structure' ? `${u.name} destroyed!` : `${u.name} lost.`);
    } else if (src && src.team === 'player') {
      const bounty = u.def.bounty || Math.round((u.def.cost || 0) * 0.25);
      if (bounty) { SR.econ.earn(bounty); SR.hud.floatText(u.pos, `+${bounty}`, 'credit'); }
    }
    const wasSelected = S.selected.has(u);
    if (u.kind === 'structure') u.dispose();
    else {
      u.dispose();
      const i = S.ships.indexOf(u);
      if (i >= 0) S.ships.splice(i, 1);
      S.selected.delete(u);
    }
    if (SR.directors) SR.directors.onKilled(u, src);
    if (SR.salvage) SR.salvage.onKill(u, src);
    if (wasSelected) { S.selected.delete(u); SR.hud.updateSelection(); }
    if (SR.helm && SR.helm.ship === u) SR.helm.exit();
  }

  // ---------- per-frame ----------
  const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _z = new THREE.Vector3(0, 0, 1);

  function update(dt, time) {
    for (const u of units()) {
      // Shields come back after a few quiet seconds.
      const sr = (u.def && u.def.shieldRegen) || 1;
      if (u.maxShield && u.shield < u.maxShield && time - u.lastHit > 4 / sr) u.shield = Math.min(u.maxShield, u.shield + u.maxShield * 0.08 * sr * dt);
      updateWeapons(u, dt);
    }

    // Projectiles.
    let n = 0;
    for (let i = projectiles.length - 1; i >= 0; i--) {
      const p = projectiles[i];
      p.life -= dt;
      const t = p.target;
      if ((p.type === 'missile' || p.type === 'torpedo') && t && t.alive) {
        // Accelerate and home in.
        const want = new THREE.Vector3(t.pos.x - p.pos.x, 0, t.pos.z - p.pos.z).normalize().multiplyScalar(p.speed);
        p.vel.lerp(want, Math.min(1, dt * 2.5));
        if (Math.random() < 0.7) spawn(p.pos.x, p.pos.y, p.pos.z, 0, 0.5, 0, 0.5, 1.2, 0.9, 0.5, 0.2);
      }
      p.pos.addScaledVector(p.vel, dt);
      let hit = null;
      if (t && t.alive && Math.hypot(t.pos.x - p.pos.x, t.pos.z - p.pos.z) < t.radius * 0.9 + 0.5) hit = t;
      if (hit || p.life <= 0) {
        if (hit) {
          damage(hit, p.dmg, p.src, p.pos);
          sparks(p.pos, p.color, p.type === 'rail' ? 14 : 6, 16);
          if (p.type === 'missile') flash(p.pos, 8, new THREE.Color(2.4, 1.2, 0.4), 0.25);
          if (p.type === 'torpedo') { flash(p.pos, 30, new THREE.Color(2.6, 0.8, 2.4), 0.5); shockwave(p.pos, 30, new THREE.Color(1.2, 0.4, 1.2)); }
        }
        if (p.splash && (hit || p.type === 'acid' || p.type === 'torpedo')) {
          for (const o of units()) {
            if (o === hit || o.team === p.team || o.team === 'neutral') continue;
            if (Math.hypot(o.pos.x - p.pos.x, o.pos.z - p.pos.z) < p.splash + o.radius) damage(o, p.dmg * 0.5, p.src, o.pos);
          }
          if (p.type === 'acid') flash(p.pos, p.splash * 2.5, new THREE.Color(0.6, 2.2, 0.4), 0.35);
        }
        projectiles.splice(i, 1);
        continue;
      }
      if (n < MAX_PROJ) {
        _q.setFromUnitVectors(_z, _s.copy(p.vel).normalize());
        _m.compose(p.pos, _q, _s.set(p.width, p.width, p.len));
        projMesh.setMatrixAt(n, _m);
        projMesh.setColorAt(n, p.color);
        n++;
      }
    }
    projMesh.count = n;
    projMesh.instanceMatrix.needsUpdate = true;
    if (projMesh.instanceColor) projMesh.instanceColor.needsUpdate = true;

    // Beams.
    const BP = beamLines.geometry.attributes.position.array, BC = beamLines.geometry.attributes.color.array;
    let bn = 0;
    for (let i = beams.length - 1; i >= 0; i--) {
      const b = beams[i];
      b.life -= dt;
      if (b.life <= 0) { beams.splice(i, 1); continue; }
      const k = b.life / b.max;
      const j = bn * 6;
      BP[j] = b.ax; BP[j + 1] = b.ay; BP[j + 2] = b.az; BP[j + 3] = b.bx; BP[j + 4] = b.by; BP[j + 5] = b.bz;
      BC[j] = BC[j + 3] = b.color.r * k; BC[j + 1] = BC[j + 4] = b.color.g * k; BC[j + 2] = BC[j + 5] = b.color.b * k;
      bn++;
    }
    beamLines.geometry.setDrawRange(0, bn * 2);
    beamLines.geometry.attributes.position.needsUpdate = true;
    beamLines.geometry.attributes.color.needsUpdate = true;

    // Particles.
    const PP = particles.geometry.attributes.position.array, PC = particles.geometry.attributes.color.array, PS = particles.geometry.attributes.size.array;
    let pn = 0;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      if (p.life <= 0) { parts.splice(i, 1); continue; }
      const drag = Math.exp(-2.2 * dt);
      p.vx *= drag; p.vy *= drag; p.vz *= drag;
      p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
      const k = p.life / p.max;
      PP[pn * 3] = p.x; PP[pn * 3 + 1] = p.y; PP[pn * 3 + 2] = p.z;
      PC[pn * 3] = p.r * k; PC[pn * 3 + 1] = p.g * k * k; PC[pn * 3 + 2] = p.b * k * k;
      PS[pn] = p.size * (0.5 + 0.5 * k);
      pn++;
    }
    particles.geometry.setDrawRange(0, pn);
    particles.geometry.attributes.position.needsUpdate = true;
    particles.geometry.attributes.color.needsUpdate = true;
    particles.geometry.attributes.size.needsUpdate = true;

    for (const f of flashes) {
      if (f.t >= f.life) { f.sp.visible = false; continue; }
      f.t += dt;
      const k = 1 - f.t / f.life;
      f.sp.scale.setScalar(f.size * (0.6 + 0.4 * (1 - k)));
      f.sp.material.opacity = k;
    }
    for (const r of rings) {
      if (r.t >= r.life) { r.m.visible = false; continue; }
      r.t += dt;
      const k = r.t / r.life;
      const sc = r.radius * (0.2 + k);
      r.m.scale.set(sc, 1, sc);
      r.m.material.opacity = 1 - k;
    }
    for (const b of shields) {
      if (b.t >= b.life || !b.u || !b.u.alive) { b.m.visible = false; b.t = b.life; continue; }
      b.t += dt;
      b.m.position.set(b.u.pos.x, 0.5, b.u.pos.z);
      const r = b.u.radius * 1.25;
      b.m.scale.set(r, r * 0.5, r);
      b.m.material.uniforms.uA.value = 1 - b.t / b.life;
    }
  }

  // New ship arriving from a shipyard: a bright fold-in flash and ring.
  function warpIn(ship) {
    const c = ship.team === 'player' ? new THREE.Color(0.6, 1.6, 3.0) : new THREE.Color(3.0, 1.2, 0.5);
    flash(ship.pos, ship.radius * 5, c, 0.45);
    shockwave(ship.pos, ship.radius * 3, c.clone().multiplyScalar(0.5));
    sparks(ship.pos, c, 10, 22);
    if (SR.audio) SR.audio.warp(ship.pos);
  }

  SR.combat = { init, update, units, hostile, nearestHostile, damage, kill, explosion, flash, sparks, beam: addBeam, warpIn };
})();
