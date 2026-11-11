// Manual control: take the helm of one ship. W/S throttle, A/D steer,
// Space or left mouse fires the fixed forward guns (turrets fire on their own).
// The camera follows the ship. M or Esc hands control back to the AI.
(function () {
  'use strict';
  const S = SR.state;

  const helm = {
    ship: null,
    trigger: false,
    keys: new Set(),
    get active() { return !!this.ship; },

    enter(ship) {
      if (!ship || ship.team !== 'player' || !ship.alive) return;
      if (this.ship) this.exit(true);
      this.ship = ship;
      ship.helm = { throttle: 0, turn: 0 };
      ship.orders = [];
      ship.face = null;
      if (ship.harv) ship.harv.auto = false;
      this.prevDist = S.rtsCamera.goalDist;
      S.rtsCamera.goalDist = Math.max(60, ship.radius * 7);
      document.body.classList.add('helm');
      SR.hud.radio(`${ship.name}: you have the helm.`);
      SR.hud.setHelm(ship);
    },

    exit(silent) {
      const ship = this.ship;
      if (!ship) return;
      ship.helm = null;
      if (ship.alive) SR.ai.idle(ship);
      this.ship = null;
      this.trigger = false;
      S.rtsCamera.goalDist = this.prevDist || S.rtsCamera.goalDist;
      document.body.classList.remove('helm');
      if (!silent) SR.hud.radio('Helm released. AI resuming.');
      SR.hud.setHelm(null);
    },

    update(dt) {
      const s = this.ship;
      if (!s) return;
      const k = this.keys;
      const h = s.helm;
      // Throttle ramps; S brakes then reverses gently.
      if (k.has('KeyW')) h.throttle = Math.min(1, h.throttle + dt * 0.9);
      if (k.has('KeyS')) h.throttle = Math.max(-0.35, h.throttle - dt * 1.2);
      h.turn = (k.has('KeyA') ? 1 : 0) - (k.has('KeyD') ? 1 : 0);
      this.trigger = k.has('Space') || this.mouseDown;
      // Camera chases the ship, leaning ahead in the direction of travel.
      const cam = S.rtsCamera;
      cam.goalTarget.set(s.pos.x + s.vel.x * 0.6, 0, s.pos.z + s.vel.z * 0.6);
    },
  };

  addEventListener('keydown', (e) => {
    if (!helm.ship || e.metaKey || e.ctrlKey) return;
    if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(e.code)) { helm.keys.add(e.code); e.preventDefault(); }
  });
  addEventListener('keyup', (e) => helm.keys.delete(e.code));
  addEventListener('blur', () => { helm.keys.clear(); helm.mouseDown = false; });
  addEventListener('mouseup', (e) => { if (e.button === 0) helm.mouseDown = false; });

  SR.helm = helm;
})();
