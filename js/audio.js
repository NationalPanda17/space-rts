// Audio: everything is synthesised with WebAudio, so the game stays offline and asset-free.
//  - Music: an ambient synth score (pads, sub bass, bell shimmer) that adds an
//    arpeggio and then drums as combat heats up ("tension").
//  - SFX: weapons, explosions, shield hits, UI, positioned by where they happen
//    on screen and how far the camera is.
//  - Voice: short tactical callouts via the system speech voice, wrapped in
//    radio squelch and static.
// Browsers only allow sound after a click or key press; we start on the first one.
(function () {
  'use strict';
  const S = SR.state;

  let ctx = null, master, musicBus, sfxBus, voiceBus, reverb, delay, noiseBuf;
  const vol = { master: 0.8, music: 0.5, sfx: 0.7, voice: 0.8 };

  // ---------- setup ----------
  function init() {
    if (ctx) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 4; comp.attack.value = 0.005; comp.release.value = 0.25;
    comp.connect(ctx.destination);
    master = gain(vol.master, comp);
    musicBus = gain(vol.music, master);
    sfxBus = gain(vol.sfx, master);
    voiceBus = gain(vol.voice, master);

    // Long, dark reverb from decaying stereo noise; a ping-pong-ish delay for the arp.
    reverb = ctx.createConvolver();
    reverb.buffer = impulse(4.5, 2.6);
    const wet = gain(0.55, master);
    reverb.connect(wet);
    delay = ctx.createDelay(2);
    delay.delayTime.value = 0.47;
    const fb = gain(0.38, delay);
    const dlp = ctx.createBiquadFilter(); dlp.type = 'lowpass'; dlp.frequency.value = 2400;
    delay.connect(dlp); dlp.connect(fb); dlp.connect(reverb); dlp.connect(musicBus);

    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const nd = noiseBuf.getChannelData(0);
    for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1;

    music.start();
  }

  function gain(v, to) { const g = ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
  function impulse(sec, decay) {
    const len = Math.floor(ctx.sampleRate * sec);
    const b = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return b;
  }
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
  function noise(t, dur) {
    const s = ctx.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
    return s;
  }
  // Envelope helper: attack to `peak`, exponential fall to silence.
  function env(param, t, a, peak, d) {
    param.setValueAtTime(0.0001, t);
    param.linearRampToValueAtTime(peak, t + a);
    param.exponentialRampToValueAtTime(0.0001, t + a + d);
  }

  // ---------- music ----------
  // A minor / dorian colours. Each chord: bass root + pad voicing (MIDI notes).
  const CHORDS = [
    { root: 45, pad: [57, 60, 64, 71] }, // Am(add9)
    { root: 41, pad: [53, 57, 60, 64] }, // Fmaj7
    { root: 48, pad: [55, 60, 62, 64] }, // Cadd9
    { root: 43, pad: [55, 59, 62, 66] }, // G6/D-ish lift
    { root: 45, pad: [57, 60, 64, 67] }, // Am7
    { root: 38, pad: [53, 57, 60, 62] }, // Dm9
    { root: 40, pad: [52, 55, 59, 62] }, // Em7
    { root: 41, pad: [53, 57, 60, 67] }, // Fmaj9
  ];
  const PENTA = [69, 72, 74, 76, 79, 81, 84, 86, 88];
  const BPM = 92, BEAT = 60 / BPM, BAR = BEAT * 4, CHORD_BARS = 4;

  const music = {
    tension: 0, target: 0,
    step: 0, nextT: 0, chordIdx: 0,
    timer: null,

    start() {
      this.nextT = ctx.currentTime + 0.3;
      this.padFilter = ctx.createBiquadFilter();
      this.padFilter.type = 'lowpass'; this.padFilter.frequency.value = 900; this.padFilter.Q.value = 0.7;
      this.padOut = gain(0.9, musicBus);
      this.padFilter.connect(this.padOut);
      this.padFilter.connect(reverb);
      // Slow filter sweep so the pads breathe.
      const lfo = ctx.createOscillator(), lfoG = gain(380);
      lfo.frequency.value = 0.045; lfo.connect(lfoG); lfoG.connect(this.padFilter.frequency); lfo.start();
      this.arpBus = gain(0, musicBus); this.arpBus.connect(delay);
      this.drumBus = gain(0, musicBus);
      this.timer = setInterval(() => this.schedule(), 60);
    },

    // Called on every 16th note inside the lookahead window.
    schedule() {
      // Tension eases toward its target; the target decays when the shooting stops.
      this.target = Math.max(0, this.target - 0.006);
      this.tension += (this.target - this.tension) * 0.02;
      const t16 = BEAT / 4;
      this.arpBus.gain.setTargetAtTime(Math.min(1, Math.max(0, (this.tension - 0.15) * 2.2)) * 0.5, ctx.currentTime, 0.8);
      this.drumBus.gain.setTargetAtTime(Math.min(1, Math.max(0, (this.tension - 0.45) * 2.5)) * 0.7, ctx.currentTime, 0.8);
      while (this.nextT < ctx.currentTime + 0.25) {
        this.note16(this.step, this.nextT);
        this.step++;
        this.nextT += t16;
      }
    },

    note16(step, t) {
      const perChord = CHORD_BARS * 16;
      if (step % perChord === 0) {
        this.chordIdx = Math.floor(step / perChord) % CHORDS.length;
        const c = CHORDS[this.chordIdx];
        this.pad(c, t, CHORD_BARS * BAR);
        this.bass(c.root, t, CHORD_BARS * BAR);
      }
      const c = CHORDS[this.chordIdx];
      // Bells: sparse random pentatonic notes, more when calm.
      if (step % 4 === 0 && Math.random() < 0.09 * (1 - this.tension * 0.6)) this.bell(PENTA[(Math.random() * PENTA.length) | 0], t);
      // Arpeggio (gain follows tension; always scheduled so it fades in smoothly).
      if (this.tension > 0.12) {
        const notes = [...c.pad, ...c.pad.map((n) => n + 12)];
        const pat = [0, 2, 4, 1, 3, 5, 2, 6];
        if (step % 2 === 0 || this.tension > 0.6) this.pluck(notes[pat[(step >> (this.tension > 0.6 ? 0 : 1)) % pat.length]], t);
      }
      if (this.tension > 0.42) {
        const s = step % 16;
        if (s === 0 || s === 10) this.kick(t);
        if (s === 8 && this.tension > 0.6) this.snare(t);
        if (s % 2 === 1 || (this.tension > 0.7 && s % 4 === 2)) this.hat(t, s % 4 === 3 ? 0.6 : 0.35);
        if (s === 14 && Math.random() < 0.5) this.tom(t, c.root + 12);
      }
    },

    pad(c, t, dur) {
      for (const n of c.pad) {
        const g = gain(0, this.padFilter);
        const a = 3.5, r = 5;
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(0.035, t + a);
        g.gain.setValueAtTime(0.035, t + dur);
        g.gain.linearRampToValueAtTime(0, t + dur + r);
        for (const det of [-7, 6]) {
          const o = ctx.createOscillator();
          o.type = 'sawtooth'; o.frequency.value = mtof(n); o.detune.value = det + (Math.random() - 0.5) * 4;
          o.connect(g); o.start(t); o.stop(t + dur + r + 0.1);
        }
      }
    },

    bass(root, t, dur) {
      const g = gain(0, musicBus);
      g.gain.setValueAtTime(0, t);
      g.gain.linearRampToValueAtTime(0.16, t + 2);
      g.gain.setValueAtTime(0.16, t + dur - 0.5);
      g.gain.linearRampToValueAtTime(0, t + dur + 1.5);
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(root - 12);
      const o2 = ctx.createOscillator(); o2.type = 'triangle'; o2.frequency.value = mtof(root);
      const g2 = gain(0.25, g);
      o.connect(g); o2.connect(g2);
      for (const x of [o, o2]) { x.start(t); x.stop(t + dur + 1.6); }
    },

    bell(n, t) {
      const g = gain(0, reverb);
      const dry = gain(0.25, musicBus); g.connect(dry);
      env(g.gain, t, 0.01, 0.06, 3.5);
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = mtof(n);
      const o2 = ctx.createOscillator(); o2.type = 'sine'; o2.frequency.value = mtof(n) * 2.76; // inharmonic partial
      const g2 = gain(0.18, g);
      o.connect(g); o2.connect(g2);
      for (const x of [o, o2]) { x.start(t); x.stop(t + 3.7); }
    },

    pluck(n, t) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 4;
      f.frequency.setValueAtTime(600 + this.tension * 2600, t);
      f.frequency.exponentialRampToValueAtTime(300, t + 0.25);
      const g = gain(0, this.arpBus);
      f.connect(g);
      env(g.gain, t, 0.004, 0.11, 0.3);
      const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = mtof(n);
      o.connect(f); o.start(t); o.stop(t + 0.36);
    },

    kick(t) {
      const o = ctx.createOscillator(); o.type = 'sine';
      o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(38, t + 0.18);
      const g = gain(0, this.drumBus); env(g.gain, t, 0.002, 0.9, 0.35);
      o.connect(g); o.start(t); o.stop(t + 0.4);
    },
    snare(t) {
      const n = noise(t, 0.25);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1800; f.Q.value = 0.8;
      const g = gain(0, this.drumBus); env(g.gain, t, 0.002, 0.35, 0.2);
      n.connect(f); f.connect(g); g.connect(reverb);
    },
    hat(t, v) {
      const n = noise(t, 0.08);
      const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
      const g = gain(0, this.drumBus); env(g.gain, t, 0.001, 0.12 * v, 0.05);
      n.connect(f); f.connect(g);
    },
    tom(t, n) {
      const o = ctx.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(mtof(n), t); o.frequency.exponentialRampToValueAtTime(mtof(n) * 0.6, t + 0.3);
      const g = gain(0, this.drumBus); env(g.gain, t, 0.003, 0.35, 0.35);
      o.connect(g); g.connect(reverb); o.start(t); o.stop(t + 0.4);
    },
  };

  // ---------- SFX ----------
  const lastPlay = {};
  let activeSfx = 0;
  const _scr = { x: 0, y: 0, behind: false };

  // How loud a world position is from the camera, and where it sits left/right.
  function place(pos) {
    if (!pos) return { g: 1, pan: 0 };
    const cam = S.rtsCamera;
    const d = Math.hypot(pos.x - cam.target.x, pos.z - cam.target.z);
    const reach = Math.max(220, cam.dist * 1.6);
    if (d > reach) return null;
    const near = Math.min(1, 260 / Math.max(80, cam.dist)); // zoomed in = louder
    const g = Math.pow(1 - d / reach, 1.6) * (0.35 + 0.65 * near);
    SR.util.worldToScreen(pos, S.camera, _scr);
    const pan = Math.max(-0.8, Math.min(0.8, (_scr.x / innerWidth) * 2 - 1));
    return { g, pan };
  }

  // Throttle per sound and globally so a 100-ship brawl doesn't turn to mush.
  function voice(kind, pos, minGap, baseGain) {
    if (!ctx || ctx.state !== 'running' || vol.sfx <= 0) return null;
    const now = ctx.currentTime;
    if (now - (lastPlay[kind] || 0) < minGap || activeSfx > 28) return null;
    const p = place(pos);
    if (!p || p.g * baseGain < 0.012) return null;
    lastPlay[kind] = now;
    activeSfx++;
    const out = gain(p.g * baseGain);
    const pan = ctx.createStereoPanner(); pan.pan.value = p.pan;
    out.connect(pan); pan.connect(sfxBus);
    return { t: now, out, done: (sec) => setTimeout(() => { activeSfx--; out.disconnect(); pan.disconnect(); }, sec * 1000 + 50) };
  }

  function osc(type, f0, f1, t, dur, to, a = 0.003, peak = 1) {
    const o = ctx.createOscillator(); o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = gain(0, to); env(g.gain, t, a, peak, dur);
    o.connect(g); o.start(t); o.stop(t + a + dur + 0.02);
  }
  function burst(t, dur, type, freq, q, to, peak = 1, sweepTo) {
    const n = noise(t, dur);
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.setValueAtTime(freq, t); f.Q.value = q;
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + dur);
    const g = gain(0, to); env(g.gain, t, 0.002, peak, dur);
    n.connect(f); f.connect(g);
  }

  const WEAPONS = {
    laser(v, team) { const f = team === 'player' ? 1900 : 1500; osc('sawtooth', f, f * 0.35, v.t, 0.09, v.out, 0.002, 0.25); return 0.12; },
    cannon(v) { burst(v.t, 0.12, 'lowpass', 1600, 0.7, v.out, 0.6, 300); osc('sine', 160, 55, v.t, 0.12, v.out, 0.002, 0.6); return 0.16; },
    rail(v) { burst(v.t, 0.05, 'highpass', 3000, 0.5, v.out, 0.8); osc('sawtooth', 3200, 400, v.t, 0.35, v.out, 0.001, 0.25); osc('sine', 90, 40, v.t, 0.3, v.out, 0.002, 0.7); return 0.4; },
    missile(v) { burst(v.t, 0.6, 'bandpass', 900, 1.2, v.out, 0.45, 2600); return 0.65; },
    torpedo(v) { burst(v.t, 0.9, 'bandpass', 500, 2, v.out, 0.6, 1800); osc('sine', 220, 660, v.t, 0.8, v.out, 0.2, 0.25); return 1; },
    ion(v) { osc('square', 700, 900, v.t, 0.14, v.out, 0.002, 0.18); burst(v.t, 0.14, 'bandpass', 4000, 3, v.out, 0.4); return 0.18; },
    lance(v) { osc('sawtooth', 70, 40, v.t, 1.2, v.out, 0.005, 0.8); burst(v.t, 1.1, 'lowpass', 6000, 0.6, v.out, 0.9, 200); osc('sine', 1400, 300, v.t, 0.9, v.out, 0.002, 0.35); return 1.3; },
    acid(v) { burst(v.t, 0.45, 'bandpass', 600, 4, v.out, 0.6, 180); osc('sine', 300, 90, v.t, 0.4, v.out, 0.02, 0.3); return 0.5; },
    bite(v) { burst(v.t, 0.12, 'lowpass', 900, 2, v.out, 0.6, 200); osc('triangle', 180, 70, v.t, 0.12, v.out, 0.003, 0.4); return 0.15; },
  };
  const WEAPON_GAP = { laser: 0.05, cannon: 0.06, rail: 0.1, missile: 0.12, torpedo: 0.2, ion: 0.08, lance: 0.15, acid: 0.15, bite: 0.08 };
  const WEAPON_GAIN = { laser: 0.5, cannon: 0.55, rail: 0.8, missile: 0.5, torpedo: 0.8, ion: 0.5, lance: 1, acid: 0.6, bite: 0.5 };

  const sfx = {
    weapon(type, pos, team) {
      const fn = WEAPONS[type];
      if (!fn) return;
      const v = voice(`w_${type}`, pos, WEAPON_GAP[type] || 0.08, WEAPON_GAIN[type] || 0.5);
      if (v) v.done(fn(v, team));
    },
    lanceCharge(pos) {
      const v = voice('lcharge', pos, 0.3, 0.6);
      if (!v) return;
      osc('sine', 120, 1200, v.t, 1.5, v.out, 1.2, 0.3);
      v.done(2.8);
    },
    explosion(pos, size, organic) {
      const big = Math.min(1, size / 14);
      const v = voice(big > 0.5 ? 'boom_big' : 'boom', pos, big > 0.5 ? 0.15 : 0.07, 0.6 + big * 0.6);
      if (!v) return;
      const dur = 0.7 + big * 2;
      burst(v.t, dur, 'lowpass', organic ? 900 : 2600, 0.8, v.out, 1, 80);
      osc('sine', 110 - big * 50, 28, v.t, dur * 0.8, v.out, 0.003, 0.9);
      if (organic) osc('sawtooth', 220, 60, v.t, 0.6, v.out, 0.05, 0.2);
      // A little of each blast goes to the reverb for depth.
      const send = gain(0.3, reverb); v.out.connect(send);
      setTimeout(() => send.disconnect(), dur * 1000 + 3000);
      v.done(dur + 0.2);
    },
    warp(pos) {
      const v = voice('warp', pos, 0.2, 0.6);
      if (!v) return;
      osc('sine', 200, 1600, v.t, 0.35, v.out, 0.01, 0.35);
      burst(v.t + 0.3, 0.5, 'bandpass', 3000, 1, v.out, 0.4, 600);
      v.done(0.9);
    },
    shield(pos) {
      const v = voice('shield', pos, 0.09, 0.22);
      if (!v) return;
      osc('sine', 2400 + Math.random() * 600, 1200, v.t, 0.18, v.out, 0.002, 0.5);
      v.done(0.25);
    },
    // UI sounds are not positional.
    ui(kind) {
      const v = voice(`ui_${kind}`, null, 0.04, 0.35);
      if (!v) return;
      const t = v.t, o = v.out;
      switch (kind) {
        case 'click': osc('sine', 1800, 1500, t, 0.04, o, 0.001, 0.25); break;
        case 'select': osc('sine', 900, 1300, t, 0.06, o, 0.002, 0.3); break;
        case 'order': osc('square', 1200, 1200, t, 0.03, o, 0.001, 0.1); osc('square', 1600, 1600, t + 0.05, 0.03, o, 0.001, 0.1); break;
        case 'place': osc('triangle', 300, 600, t, 0.15, o, 0.003, 0.5); burst(t, 0.2, 'bandpass', 2000, 2, o, 0.2); break;
        case 'built': [0, 0.09, 0.18].forEach((d, i) => osc('sine', [660, 880, 1320][i], [660, 880, 1320][i], t + d, 0.25, o, 0.004, 0.3)); break;
        case 'credit': osc('sine', 2093, 2093, t, 0.12, o, 0.002, 0.18); osc('sine', 2637, 2637, t + 0.05, 0.2, o, 0.002, 0.15); break;
        case 'error': osc('square', 220, 180, t, 0.18, o, 0.003, 0.2); break;
        case 'alert': [0, 0.18].forEach((d) => osc('square', 880, 880, t + d, 0.1, o, 0.003, 0.18)); break;
        case 'research': [0, 0.1, 0.2, 0.3].forEach((d, i) => osc('sine', mtof(72 + [0, 4, 7, 12][i]), mtof(72 + [0, 4, 7, 12][i]), t + d, 0.6, o, 0.004, 0.22)); break;
      }
      v.done(0.9);
    },
  };

  // ---------- voice ----------
  // Radio callouts for the more important radio messages. Lower-priority lines
  // are dropped while something is being said.
  const LINES = [
    [/under attack/i, (m) => (/Hub|Refinery|Shipyard|Reactor|Solar|Lab|Turret|Pylon|Gate|Sensor/.test(m) ? 'Base under attack.' : 'Unit under attack.'), 3, 10],
    [/raid inbound/i, () => 'Warning. Pirate raid inbound.', 4, 6],
    [/Massive lifeform/i, () => 'Warning. Massive lifeform detected.', 4, 6],
    [/ lost\.$/, () => 'Unit lost.', 3, 4],
    [/ destroyed!$/, () => 'Structure destroyed.', 3, 4],
    [/outpost destroyed|Hive destroyed|leviathan is dead/i, () => 'Target destroyed.', 3, 2],
    [/ online\.$/, () => 'Construction complete.', 2, 2],
    [/ ready\.$/, () => 'Unit ready.', 2, 2],
    [/Research complete/i, () => 'Research complete.', 3, 1],
    [/unlocked!/i, () => 'New technology acquired.', 3, 1],
    [/low power/i, () => 'Low power.', 3, 8],
    [/Insufficient credits/i, () => 'Insufficient funds.', 2, 4],
    [/^Cannot (build|deploy)/i, () => 'Cannot deploy here.', 1, 3],
    [/Fleet moving out|Acknowledged, moving/i, () => pick(['Acknowledged.', 'Moving out.', 'On our way.', 'Copy.', 'Affirmative.']), 1, 1.5],
    [/Engaging target|Attack-moving/i, () => pick(['Engaging.', 'Weapons hot.', 'Target locked.', 'Moving to engage.']), 1, 1.5],
    [/Weapons free/i, () => 'Weapons free.', 1, 1],
    [/Holding fire/i, () => 'Holding fire.', 1, 1],
    [/Defensive posture/i, () => 'Defensive posture.', 1, 1],
    [/Patrol route set/i, () => 'Patrol route set.', 1, 1],
    [/^Escorting/i, () => 'Escorting.', 1, 1],
    [/Harvesting\.|Returning cargo/i, () => pick(['Harvesting.', 'Copy, mining.']), 1, 2],
    [/^All stop/i, () => 'All stop.', 1, 1],
    [/Command link established/i, () => 'Command link established.', 2, 1],
    [/re-established/i, () => 'Welcome back, commander.', 2, 1],
    [/Gates linked/i, () => 'Gates linked.', 2, 1],
    [/Jump complete/i, () => 'Jump complete.', 1, 3],
    [/you have the helm/i, () => 'You have the helm.', 2, 1],
    [/Lance charging/i, () => 'Lance charging.', 1, 4],
    [/ion storm/i, () => 'Ion storm. Shields failing.', 3, 8],
    [/Salvage recovered|Salvage data|schematics|Bio-samples|Ruins decoded/i, () => 'Salvage recovered.', 2, 3],
    [/Ancient .*ruins detected/i, () => 'Anomaly detected.', 2, 3],
    [/Pirate outpost sighted|new outpost/i, () => 'Pirate outpost sighted.', 2, 4],
    [/Void hive sighted/i, () => 'Hive detected.', 2, 4],
    [/Derelict detected/i, () => 'Derelict detected.', 1, 4],
    [/Trade Station/i, () => 'Trade station in range.', 1, 4],
  ];
  const pick = (a) => a[(Math.random() * a.length) | 0];
  const lineLast = {};
  let speaking = null, chosenVoice = null;

  function pickVoice() {
    if (chosenVoice || !window.speechSynthesis) return chosenVoice;
    const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
    if (!vs.length) return null;
    const pref = ['Samantha', 'Karen', 'Moira', 'Serena', 'Daniel', 'Google UK English Female', 'Google US English'];
    chosenVoice = pref.map((n) => vs.find((v) => v.name.startsWith(n))).find(Boolean) || vs.find((v) => v.localService) || vs[0];
    return chosenVoice;
  }

  function squelch(on) {
    if (!ctx || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const g = gain(0, voiceBus);
    burst(t, on ? 0.09 : 0.14, 'bandpass', 2400, 1.5, g, 0.5);
    osc('square', on ? 1400 : 1000, on ? 1400 : 1000, t + (on ? 0 : 0.04), 0.05, g, 0.001, 0.12);
    g.gain.value = 0.5;
    setTimeout(() => g.disconnect(), 400);
  }
  function staticBed(on) {
    if (!ctx || ctx.state !== 'running') return;
    if (on && !staticBed.src) {
      const s = noise(ctx.currentTime, 30);
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 3000; f.Q.value = 0.6;
      const g = gain(0, voiceBus); g.gain.setTargetAtTime(0.025, ctx.currentTime, 0.05);
      s.connect(f); f.connect(g);
      staticBed.src = s; staticBed.g = g;
    } else if (!on && staticBed.src) {
      const { src, g } = staticBed;
      g.gain.setTargetAtTime(0, ctx.currentTime, 0.05);
      setTimeout(() => { try { src.stop(); } catch (e) {} g.disconnect(); }, 300);
      staticBed.src = null;
    }
  }

  function say(text, prio = 1) {
    if (!window.speechSynthesis || vol.voice <= 0 || vol.master <= 0 || !ctx) return;
    if (speaking) {
      if (prio <= speaking.prio) return;
      speechSynthesis.cancel();
    }
    const u = new SpeechSynthesisUtterance(text);
    const v = pickVoice();
    if (v) u.voice = v;
    u.rate = 1.12; u.pitch = 0.85; u.volume = Math.min(1, vol.voice * vol.master * 1.15);
    speaking = { prio, u };
    squelch(true);
    u.onstart = () => staticBed(true);
    u.onend = u.onerror = () => {
      if (speaking && speaking.u === u) speaking = null;
      staticBed(false);
      squelch(false);
    };
    // Some browsers drop onend; never leave the channel stuck.
    setTimeout(() => { if (speaking && speaking.u === u) { speaking = null; staticBed(false); } }, 4000);
    speechSynthesis.speak(u);
  }

  function onRadio(msg) {
    const plain = msg.replace(/<[^>]+>/g, '').replace(/\(J to view\)/, '').trim();
    for (const [re, text, prio, cooldown] of LINES) {
      if (!re.test(plain)) continue;
      const key = re.source;
      const now = performance.now() / 1000;
      if (now - (lineLast[key] || -99) < cooldown) return;
      lineLast[key] = now;
      if (prio >= 3) sfx.ui('alert');
      else if (/Insufficient|Cannot/.test(plain)) sfx.ui('error');
      else if (prio === 1) sfx.ui('order');
      say(text(plain), prio);
      return;
    }
  }

  // ---------- public ----------
  let lastAck = 0;
  SR.audio = Object.assign(sfx, {
    unlock() {
      init();
      if (ctx && ctx.state !== 'running') ctx.resume();
    },
    setVolume(k, v) {
      vol[k] = v;
      if (!ctx) return;
      const bus = { master, music: musicBus, sfx: sfxBus, voice: voiceBus }[k];
      bus.gain.setTargetAtTime(v, ctx.currentTime, 0.05);
    },
    // Combat pushes the score toward its intense layers.
    combat(amount) { if (ctx) music.target = Math.min(1, music.target + amount); },
    onRadio,
    say,
    selectAck(ships) {
      sfx.ui('select');
      const now = performance.now();
      if (now - lastAck < 2500 || !ships.length || Math.random() < 0.4) return;
      lastAck = now;
      const harv = ships.every((s) => s.harv);
      say(harv ? pick(['Harvester ready.', 'Mining crew standing by.']) : pick(['Standing by.', 'Ready.', 'Awaiting orders.', 'Reporting.', 'Go ahead.']), 0.5);
    },
  });

  // Live getters (Object.assign would have copied their values once).
  Object.defineProperties(SR.audio, {
    ready: { get: () => !!ctx && ctx.state === 'running' },
    state: { get: () => (ctx ? ctx.state : 'not started') },
    tension: { get: () => music.tension },
  });

  const unlock = () => SR.audio.unlock();
  for (const ev of ['pointerdown', 'mousedown', 'click', 'touchstart', 'keydown']) addEventListener(ev, unlock, { capture: true });
  if (window.speechSynthesis) speechSynthesis.onvoiceschanged = () => { chosenVoice = null; pickVoice(); };
})();
