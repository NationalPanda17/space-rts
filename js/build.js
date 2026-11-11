// Build mode: a hologram ghost follows the cursor, snaps nothing (free
// placement), turns red when out of range or blocked. R rotates.
(function () {
  'use strict';
  const S = SR.state;
  const U = SR.util;

  const OK = new THREE.Color(0.15, 0.9, 0.45);
  const BAD = new THREE.Color(1.0, 0.18, 0.12);

  class BuildMode {
    constructor() {
      this.type = null;
      this.ghost = null;
      this.rot = Math.PI; // face the camera's "down" by default
      this.valid = { ok: false };
      this.pos = new THREE.Vector3();
      this.mat = SR.holoMaterial(OK.clone());
      this.mat.opacity = 0.45;
      this.reasonEl = document.getElementById('build-reason');
    }

    get active() { return !!this.type; }

    start(type) {
      this.cancel();
      const def = SR.STRUCTURES[type];
      if (S.credits < def.cost) { SR.hud.radio('Insufficient credits.'); return; }
      this.type = type;
      this.ghost = SR.buildStructure(type, this.mat).group;
      const foot = new THREE.Mesh(
        new THREE.RingGeometry(def.radius, def.radius + 0.6, 64).rotateX(-Math.PI / 2),
        this.mat
      );
      foot.position.y = 1;
      this.ghost.add(foot);
      S.scene.add(this.ghost);
      SR.structures.showRanges(true);
      SR.hud.setBuildActive(type);
    }

    cancel() {
      if (!this.type) return;
      S.scene.remove(this.ghost);
      this.ghost = null;
      this.type = null;
      SR.structures.showRanges(false);
      this.reasonEl.style.display = 'none';
      SR.hud.setBuildActive(null);
    }

    rotate(dir) { this.rot += dir * (Math.PI / 12); }

    update(mx, my) {
      if (!this.type) return;
      const p = U.screenToGround(mx, my, S.camera, this.pos);
      if (!p) return;
      this.ghost.position.set(p.x, -1, p.z);
      this.ghost.rotation.y = this.rot;
      this.valid = SR.structures.canPlace(this.type, p.x, p.z);
      if (this.valid.ok && S.credits < SR.STRUCTURES[this.type].cost) this.valid = { ok: false, reason: 'Insufficient credits' };
      this.mat.color.copy(this.valid.ok ? OK : BAD);
      this.mat.opacity = 0.35 + 0.12 * Math.sin(performance.now() / 160);
      const r = this.reasonEl;
      if (this.valid.ok) r.style.display = 'none';
      else {
        r.style.display = 'block';
        r.textContent = this.valid.reason;
        r.style.left = mx + 16 + 'px';
        r.style.top = my + 16 + 'px';
      }
    }

    // Returns true if placed. Shift keeps build mode on for another copy.
    place(keep) {
      if (!this.type || !this.valid.ok) {
        if (this.valid.reason) SR.hud.radio(`Cannot build: ${this.valid.reason.toLowerCase()}.`);
        return false;
      }
      const def = SR.STRUCTURES[this.type];
      if (!SR.econ.spend(def.cost)) return false;
      SR.structures.add(this.type, this.pos.x, this.pos.z, this.rot, { progress: 0 });
      SR.hud.radio(`Constructing ${def.name}.`);
      if (SR.audio) SR.audio.ui('place');
      if (!keep || S.credits < def.cost) this.cancel();
      return true;
    }
  }

  SR.BuildMode = BuildMode;
})();
