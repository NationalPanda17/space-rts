// Tilted top-down RTS camera: smooth pan, zoom-to-cursor, rotate.
(function () {
  'use strict';
  const U = SR.util;

  class RTSCamera {
    constructor(camera, dom) {
      this.camera = camera;
      this.dom = dom;
      this.target = new THREE.Vector3(0, 0, 0);
      this.goalTarget = this.target.clone();
      this.dist = 170;
      this.goalDist = this.dist;
      this.yaw = 0;
      this.goalYaw = 0;
      this.minDist = 22;
      this.maxDist = 750;

      this.keys = new Set();
      this.mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: false };
      this.edgeScroll = true;
      this.drag = null; // { start: Vector3 } while middle/space-dragging

      this._tmp = new THREE.Vector3();
      this._bind();
      this.apply();
    }

    // Steeper when zoomed out (more map), lower when zoomed in (more drama).
    pitchFor(d) {
      const t = U.clamp((d - this.minDist) / (this.maxDist - this.minDist), 0, 1);
      return U.lerp(0.78, 1.13, Math.sqrt(t)); // ~45 deg .. ~65 deg
    }

    apply() {
      const p = this.pitchFor(this.dist);
      const c = this.camera;
      c.position.set(
        this.target.x + Math.sin(this.yaw) * Math.cos(p) * this.dist,
        this.target.y + Math.sin(p) * this.dist,
        this.target.z + Math.cos(this.yaw) * Math.cos(p) * this.dist
      );
      c.lookAt(this.target);
      if (this.shake > 0.002) {
        const k = this.shake * this.shake * this.dist * 0.012, t = performance.now() * 0.05;
        c.position.x += Math.sin(t * 1.7) * k; c.position.y += Math.sin(t * 2.3 + 1) * k * 0.6; c.position.z += Math.sin(t * 1.3 + 2) * k;
      }
      c.updateMatrixWorld();
    }

    addShake(v) { this.shake = Math.min(1, (this.shake || 0) + v); }

    // Screen-aligned ground axes.
    right(out) { return out.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw)); }
    forward(out) { return out.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw)); }

    focus(x, z, dist) {
      this.goalTarget.set(x, 0, z);
      if (dist) this.goalDist = U.clamp(dist, this.minDist, this.maxDist);
    }

    _bind() {
      const dom = this.dom;
      addEventListener('keydown', (e) => {
        if (e.target.tagName === 'INPUT') return;
        // macOS drops keyup for keys pressed while Cmd is held, so never track those.
        if (e.metaKey || e.ctrlKey) return;
        this.keys.add(e.code);
      });
      addEventListener('keyup', (e) => this.keys.delete(e.code));
      addEventListener('blur', () => this.keys.clear());

      dom.addEventListener('mousemove', (e) => {
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        this.mouse.inside = true;
      });
      dom.addEventListener('mouseleave', () => (this.mouse.inside = false));
      document.addEventListener('mouseleave', () => (this.mouse.inside = false));

      dom.addEventListener('wheel', (e) => {
        e.preventDefault();
        // Pinch on a Mac trackpad arrives as ctrl+wheel with small deltas.
        let dy = e.deltaY;
        if (e.deltaMode === 1) dy *= 16;
        const k = e.ctrlKey ? 0.012 : 0.0016;
        this.zoomAt(e.clientX, e.clientY, Math.exp(U.clamp(dy, -200, 200) * k));
      }, { passive: false });

      // Middle-drag (or Space + left-drag) grabs the map.
      dom.addEventListener('mousedown', (e) => {
        if (e.button === 1 || (e.button === 0 && this.keys.has('Space') && !(SR.helm && SR.helm.active))) {
          e.preventDefault();
          const start = U.screenToGround(e.clientX, e.clientY, this.camera);
          if (start) this.drag = { start };
        }
      });
      addEventListener('mousemove', (e) => {
        if (!this.drag) return;
        const now = U.screenToGround(e.clientX, e.clientY, this.camera, this._tmp);
        if (!now) return;
        this.goalTarget.add(this.drag.start).sub(now);
        this.target.copy(this.goalTarget);
        this.apply();
      });
      addEventListener('mouseup', () => (this.drag = null));
    }

    get dragging() { return !!this.drag; }

    zoomAt(sx, sy, factor) {
      const before = U.screenToGround(sx, sy, this.camera);
      const old = this.goalDist;
      this.goalDist = U.clamp(old * factor, this.minDist, this.maxDist);
      if (before) {
        // Pull the target toward/away from the cursor so the point under it stays put.
        const f = 1 - this.goalDist / old;
        this.goalTarget.x += (before.x - this.goalTarget.x) * f;
        this.goalTarget.z += (before.z - this.goalTarget.z) * f;
      }
    }

    update(dt) {
      // While flying a ship by hand, WASD belongs to the helm.
      const k = SR.helm && SR.helm.active ? new Set() : this.keys;
      const speed = this.goalDist * 1.4; // world units / s, scales with zoom
      let mx = 0, mz = 0;
      if (k.has('KeyW') || k.has('ArrowUp')) mz += 1;
      if (k.has('KeyS') || k.has('ArrowDown')) mz -= 1;
      if (k.has('KeyA') || k.has('ArrowLeft')) mx -= 1;
      if (k.has('KeyD') || k.has('ArrowRight')) mx += 1;

      if (this.edgeScroll && this.mouse.inside && !this.drag && document.hasFocus()) {
        const m = 6;
        if (this.mouse.x <= m) mx -= 1;
        if (this.mouse.x >= innerWidth - m) mx += 1;
        if (this.mouse.y <= m) mz += 1;
        if (this.mouse.y >= innerHeight - m) mz -= 1;
      }

      if (mx || mz) {
        const r = this.right(new THREE.Vector3());
        const f = this.forward(new THREE.Vector3());
        this.goalTarget.addScaledVector(r, mx * speed * dt);
        this.goalTarget.addScaledVector(f, mz * speed * dt);
      }

      if (k.has('KeyQ')) this.goalYaw += 1.6 * dt;
      if (k.has('KeyE')) this.goalYaw -= 1.6 * dt;
      if (k.has('Equal') || k.has('NumpadAdd')) this.goalDist = Math.max(this.minDist, this.goalDist * (1 - 1.5 * dt));
      if (k.has('Minus') || k.has('NumpadSubtract')) this.goalDist = Math.min(this.maxDist, this.goalDist * (1 + 1.5 * dt));

      this.target.x = U.damp(this.target.x, this.goalTarget.x, 9, dt);
      this.target.z = U.damp(this.target.z, this.goalTarget.z, 9, dt);
      this.dist = U.damp(this.dist, this.goalDist, 8, dt);
      this.yaw = U.damp(this.yaw, this.goalYaw, 8, dt);
      this.shake = Math.max(0, (this.shake || 0) - dt * 1.8);
      this.apply();
    }
  }

  SR.RTSCamera = RTSCamera;
})();
