// Jump gates and expansion. Two linked gates form a shortcut: move orders
// route through a gate pair automatically when it is clearly shorter. A
// Pioneer Constructor can unpack into a new Command Hub anywhere it is clear,
// which is how the base reaches distant sectors.
(function () {
  'use strict';
  const S = SR.state;
  const dist = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

  const gates = () => S.structures.filter((s) => s.type === 'gate' && s.team === 'player' && s.alive && s.built);

  SR.gates = {
    link(a, b) {
      if (!a || !b || a === b || a.type !== 'gate' || b.type !== 'gate') return false;
      for (const g of [a, b]) {
        const old = g.link != null && S.structures.find((s) => s.id === g.link);
        if (old) old.link = null;
      }
      a.link = b.id;
      b.link = a.id;
      SR.hud.radio('Gates linked. Fleets will route through them.');
      return true;
    },

    unlink(a) {
      const o = S.structures.find((s) => s.id === a.link);
      if (o) o.link = null;
      a.link = null;
    },

    // Best gate hop from (x0,z0) to (x,z), or null if walking is about as quick.
    route(x0, z0, x, z) {
      const direct = dist(x0, z0, x, z);
      if (direct < 500) return null;
      let best = null, bc = direct * 0.7;
      for (const a of gates()) {
        const b = S.structures.find((s) => s.id === a.link && s.alive && s.built);
        if (!b) continue;
        const cost = dist(x0, z0, a.pos.x, a.pos.z) + 40 + dist(b.pos.x, b.pos.z, x, z);
        if (cost < bc) { bc = cost; best = { a, b }; }
      }
      return best;
    },

    jump(ship, toId) {
      const b = S.structures.find((s) => s.id === toId && s.alive && s.built);
      if (!b) return;
      if (S.power.factor < 0.5) { SR.hud.radio('Gate offline: not enough power.'); return; }
      SR.combat.flash(ship.pos.clone().setY(2), ship.radius * 5, new THREE.Color(0.6, 1.4, 3), 0.4);
      const exit = b.worldPoint([0, 0, b.radius + ship.radius + 6]);
      ship.pos.set(exit.x + (Math.random() - 0.5) * 10, 0, exit.z + (Math.random() - 0.5) * 10);
      ship.vel.multiplyScalar(0.3);
      // Wipe trails so they don't streak across the map.
      for (const e of ship.engines) e.trail.points.length = 0;
      ship.sync(S.time);
      SR.combat.flash(ship.pos.clone().setY(2), ship.radius * 6, new THREE.Color(0.6, 1.4, 3), 0.5);
      if (ship.selected && S.time - (this._said || -99) > 5) { this._said = S.time; SR.hud.radio('Jump complete.'); }
    },

    update() {
      // Drop links to gates that no longer exist.
      for (const g of S.structures) {
        if (g.type === 'gate' && g.link != null && !S.structures.some((s) => s.id === g.link && s.alive)) g.link = null;
      }
    },
  };

  SR.deployHub = function (ship) {
    if (!ship || ship.type !== 'pioneer' || !ship.alive) return false;
    const x = ship.pos.x, z = ship.pos.z;
    const ok = SR.structures.canPlace('hub', x, z, { ignoreRange: true, ignore: ship });
    if (!ok.ok) { SR.hud.radio(`Cannot deploy here: ${ok.reason.toLowerCase()}.`); return false; }
    ship.dispose();
    S.ships.splice(S.ships.indexOf(ship), 1);
    S.selected.delete(ship);
    const hub = SR.structures.add('hub', x, z, ship.heading + Math.PI, { progress: 0.75 });
    SR.hud.radio('Pioneer deploying. New Command Hub coming online.');
    SR.controls.setSelection([hub], false);
    return true;
  };
})();
