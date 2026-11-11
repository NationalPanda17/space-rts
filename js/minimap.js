// Smart minimap: follows the camera over an endless map, zooms (wheel or
// buttons), "fits" to everything you own, shows explored space, sensor
// coverage, known points of interest, units, gate links, the camera view and
// pulsing alerts. Left-click/drag moves the camera; right-click sends the
// selected ships there.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;
  const ZOOMS = [700, 1400, 2800, 5600, 11200, 22400];
  const COLORS = { player: '#45e0ff', pirate: '#ff5a3c', monster: '#e040fb', neutral: '#ffd34d' };

  class Minimap {
    constructor() {
      this.wrap = document.getElementById('minimap');
      this.cv = this.wrap.querySelector('canvas');
      this.g = this.cv.getContext('2d');
      this.zoom = 2;
      this.center = { x: 0, z: 0 };
      this.chunkCanvases = new Map();
      this.drag = false;
      this.t = 0;
      this._resize();
      addEventListener('resize', () => this._resize());
      this._bind();
    }

    _resize() {
      const pr = Math.min(devicePixelRatio, 2);
      const r = this.cv.getBoundingClientRect();
      this.w = r.width || 200;
      this.h = r.height || 200;
      this.cv.width = this.w * pr;
      this.cv.height = this.h * pr;
      this.g.setTransform(pr, 0, 0, pr, 0, 0);
    }

    get span() { return ZOOMS[this.zoom]; }
    // World <-> minimap. The minimap is "north up" in camera-yaw space so it
    // matches the main view's orientation.
    toMap(x, z) {
      const yaw = S.rtsCamera.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
      const dx = x - this.center.x, dz = z - this.center.z;
      const rx = dx * c - dz * s, rz = dx * s + dz * c;
      const k = this.w / this.span;
      return [this.w / 2 + rx * k, this.h / 2 + rz * k];
    }
    toWorld(px, py) {
      const yaw = S.rtsCamera.yaw, c = Math.cos(yaw), s = Math.sin(yaw);
      const k = this.span / this.w;
      const rx = (px - this.w / 2) * k, rz = (py - this.h / 2) * k;
      return { x: this.center.x + rx * c + rz * s, z: this.center.z - rx * s + rz * c };
    }

    _bind() {
      const cv = this.cv;
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      const local = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      cv.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        const [x, y] = local(e);
        const w = this.toWorld(x, y);
        if (e.button === 2 || e.ctrlKey) {
          const ships = SR.controls.selectedShips();
          if (ships.length) SR.controls.issueMove(ships, new THREE.Vector3(w.x, 0, w.z), e.shiftKey);
          return;
        }
        this.drag = true;
        S.rtsCamera.focus(w.x, w.z);
      });
      addEventListener('mousemove', (e) => {
        if (!this.drag) return;
        const [x, y] = local(e);
        const w = this.toWorld(x, y);
        S.rtsCamera.focus(w.x, w.z);
      });
      addEventListener('mouseup', () => (this.drag = false));
      cv.addEventListener('wheel', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.setZoom(this.zoom + (e.deltaY > 0 ? 1 : -1));
      }, { passive: false });
      this.wrap.querySelector('[data-mm="in"]').addEventListener('click', () => this.setZoom(this.zoom - 1));
      this.wrap.querySelector('[data-mm="out"]').addEventListener('click', () => this.setZoom(this.zoom + 1));
      this.wrap.querySelector('[data-mm="fit"]').addEventListener('click', () => this.fit());
    }

    setZoom(z) { this.zoom = Math.max(0, Math.min(ZOOMS.length - 1, z)); }

    // Zoom out until everything the player owns fits, centred on it.
    fit() {
      const all = [...S.ships, ...S.structures].filter((e) => e.team === 'player');
      if (!all.length) return;
      let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
      for (const e of all) { x0 = Math.min(x0, e.pos.x); x1 = Math.max(x1, e.pos.x); z0 = Math.min(z0, e.pos.z); z1 = Math.max(z1, e.pos.z); }
      const need = Math.max(x1 - x0, z1 - z0) * 1.25 + 200;
      let z = 0;
      while (z < ZOOMS.length - 1 && ZOOMS[z] < need) z++;
      this.zoom = z;
      S.rtsCamera.focus((x0 + x1) / 2, (z0 + z1) / 2);
    }

    // A 64x64 bitmap per explored chunk, redrawn only when it changes.
    _chunkCanvas(k) {
      let cv = this.chunkCanvases.get(k);
      const fresh = !cv;
      if (fresh) { cv = document.createElement('canvas'); cv.width = cv.height = SR.fog.CH; this.chunkCanvases.set(k, cv); }
      if (fresh || SR.fog.dirtyChunks.has(k)) {
        const c = SR.fog.chunks.get(k);
        const g = cv.getContext('2d');
        const img = g.createImageData(SR.fog.CH, SR.fog.CH);
        for (let i = 0; i < c.length; i++) {
          if (!c[i]) continue;
          img.data[i * 4] = 18; img.data[i * 4 + 1] = 38; img.data[i * 4 + 2] = 52; img.data[i * 4 + 3] = 255;
        }
        g.putImageData(img, 0, 0);
      }
      return cv;
    }

    draw(dt) {
      this.t += dt;
      // Follow the camera smoothly.
      const cam = S.rtsCamera.target;
      this.center.x = U.damp(this.center.x, cam.x, 6, dt);
      this.center.z = U.damp(this.center.z, cam.z, 6, dt);
      const g = this.g, W = this.w, H = this.h;
      const k = W / this.span;
      g.clearRect(0, 0, W, H);
      g.fillStyle = '#02050a';
      g.fillRect(0, 0, W, H);

      // Explored space (rotated with the camera yaw).
      const yaw = S.rtsCamera.yaw;
      g.save();
      g.translate(W / 2, H / 2);
      g.rotate(yaw); // same rotation as toMap()
      g.scale(k, k);
      g.translate(-this.center.x, -this.center.z);
      g.imageSmoothingEnabled = true;
      const CHW = SR.fog.CHW;
      const reach = this.span * 0.75;
      for (const key of SR.fog.chunks.keys()) {
        const [cx, cz] = key.split(',').map(Number);
        const x = cx * CHW, z = cz * CHW;
        if (Math.abs(x + CHW / 2 - this.center.x) > reach + CHW || Math.abs(z + CHW / 2 - this.center.z) > reach + CHW) continue;
        g.drawImage(this._chunkCanvas(key), x, z, CHW, CHW);
      }
      SR.fog.dirtyChunks.clear();
      // Live sensor coverage.
      g.fillStyle = 'rgba(70, 150, 170, 0.12)';
      for (const s of SR.fog.sources) { g.beginPath(); g.arc(s.x, s.z, s.r, 0, Math.PI * 2); g.fill(); }
      g.restore();

      const dot = (x, z, r, color) => {
        const [px, py] = this.toMap(x, z);
        if (px < -10 || py < -10 || px > W + 10 || py > H + 10) return;
        g.fillStyle = color;
        g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
      };
      const square = (x, z, r, color, stroke) => {
        const [px, py] = this.toMap(x, z);
        if (px < -10 || py < -10 || px > W + 10 || py > H + 10) return;
        g.fillStyle = color;
        g.fillRect(px - r, py - r, r * 2, r * 2);
        if (stroke) { g.strokeStyle = stroke; g.strokeRect(px - r - 1, py - r - 1, r * 2 + 2, r * 2 + 2); }
      };

      // Fields and storms (home + loaded + remembered).
      const fields = [...SR.FIELDS.map((f) => ({ kind: 'field', x: f.x, z: f.z, r: f.spread * 1.3 })), ...SR.sectors.loadedFeatures()];
      const known = SR.sectors.knownMarkers();
      for (const f of [...fields, ...known.filter((m) => m.kind === 'field' || m.kind === 'storm')]) {
        if (!SR.fog.isExplored(f.x, f.z)) continue;
        const [px, py] = this.toMap(f.x, f.z);
        const r = Math.max(2, f.r * k);
        if (f.kind === 'field') {
          g.fillStyle = 'rgba(110, 90, 70, 0.45)';
          g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill();
          g.fillStyle = 'rgba(40, 230, 200, 0.8)';
          g.beginPath(); g.arc(px, py, Math.max(1.2, r * 0.25), 0, Math.PI * 2); g.fill();
        } else {
          g.strokeStyle = 'rgba(150, 110, 255, 0.7)';
          g.setLineDash([3, 3]);
          g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.stroke();
          g.setLineDash([]);
        }
      }
      // Remembered structures in sectors that aren't loaded.
      for (const m of known) {
        if (m.kind === 'field' || m.kind === 'storm' || !SR.fog.isExplored(m.x, m.z)) continue;
        const col = { outpost: COLORS.pirate, hive: COLORS.monster, station: COLORS.neutral, derelict: m.looted ? '#555' : '#aab' }[m.kind];
        square(m.x, m.z, 3, col);
      }

      // Gate links.
      g.strokeStyle = 'rgba(90, 170, 255, 0.6)';
      for (const s of S.structures) {
        if (s.type !== 'gate' || s.link == null || s.id > s.link) continue;
        const o = S.structures.find((x) => x.id === s.link);
        if (!o) continue;
        const [ax, ay] = this.toMap(s.pos.x, s.pos.z), [bx, by] = this.toMap(o.pos.x, o.pos.z);
        g.beginPath(); g.moveTo(ax, ay); g.lineTo(bx, by); g.stroke();
      }

      // Structures and ships.
      for (const s of S.structures) {
        if (!SR.fog.isShown(s)) continue;
        const col = s.type === 'derelict' ? (s.looted ? '#555' : '#aab') : COLORS[s.team] || '#fff';
        square(s.pos.x, s.pos.z, Math.max(2, Math.min(5, s.radius * k)), col, s.selected ? '#fff' : null);
      }
      for (const s of S.ships) {
        if (!SR.fog.isShown(s)) continue;
        dot(s.pos.x, s.pos.z, Math.max(1.4, Math.min(4, s.radius * k)), s.selected ? '#ffffff' : COLORS[s.team] || '#fff');
      }

      // Camera view footprint.
      const corners = [[0, 0], [innerWidth, 0], [innerWidth, innerHeight], [0, innerHeight]].map(([x, y]) => {
        const p = U.screenToGround(x, y, S.camera);
        return p ? this.toMap(p.x, p.z) : null;
      });
      if (corners.every(Boolean)) {
        g.strokeStyle = 'rgba(220, 240, 255, 0.7)';
        g.beginPath();
        corners.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
        g.closePath();
        g.stroke();
      }

      // Alert ping.
      const a = SR.hud.alertPos, at = SR.hud.alertTime;
      if (a && S.time - at < 8) {
        const [px, py] = this.toMap(a.x, a.z);
        const ph = ((S.time - at) * 1.5) % 1;
        g.strokeStyle = `rgba(255, 90, 60, ${1 - ph})`;
        g.lineWidth = 2;
        g.beginPath(); g.arc(px, py, 4 + ph * 16, 0, Math.PI * 2); g.stroke();
        g.lineWidth = 1;
      }

      // Scale bar.
      g.fillStyle = 'rgba(160, 190, 205, 0.7)';
      g.font = '10px ui-monospace, Menlo, monospace';
      g.fillText(`${this.span >= 1000 ? (this.span / 1000).toFixed(1) + 'k' : this.span}`, 6, H - 6);
    }
  }

  SR.Minimap = Minimap;
})();
