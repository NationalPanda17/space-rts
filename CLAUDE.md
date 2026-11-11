# Space RTS: Project Brief

A super immersive, top-down, Command & Conquer-style real-time strategy game set in space. Runs locally in the browser on a Mac. Persistent, endless sandbox.

## Tech
- Local web app (static folder opened in Chrome/Safari, runs offline). No server required.
- Three.js (WebGL, WebGPU later if useful) with a tilted top-down camera.
- Saves: autosave to IndexedDB plus export/import of a backup file.

## Design decisions (confirmed with the user)
- **Look:** Low-poly 3D ships, glowing effects (bloom, particles, engine trails), parallax starfield and nebulae.
- **Camera:** Tilted top-down with smooth zoom and pan. Mouse and keyboard, C&C-style controls (drag-box select, control groups, minimap).
- **Ships:** Fully customizable. Choose a hull, then fill module slots (weapons, armor, engines, utility). No factions.
- **Combat:** Pure real-time. Heavy or bespoke weapons require positioning. Fleets have stances (aggressive, defensive, hold fire), patrol and escort orders, and the player can take manual control at any time.
- **Economy:** One main resource (mined by harvester ships) plus base power.
- **Base building:** Free placement anywhere within range of the player's structures. Huge map gives room for sprawling shipyards.
- **Tech:** Both a research tree (spend resources at research facilities) and salvage (derelicts and ruins unlock tech).
- **World:** Effectively endless, procedurally generated from a seed, only visited sectors stored. Fog of war and sensor range matter. Persistent: the world keeps evolving.
- **Enemies:** Pirates and monsters only. No rival AI empires.
- **Audio:** Atmospheric synth soundtrack plus tactical radar-style voice lines.
- **Pacing note:** Large distances need a way to travel (for example buildable jump gates). Procedural space needs reasons to explore: resource clusters, derelicts, hazards, neutral stations.

## Build order
1. **First prototype (start here):** Tilted camera, starfield, a handful of low-poly ships, box-select and move orders, smooth zoom and pan, engine trails and bloom.
2. Mining, power, and base building with free placement. Autosave.
3. Combat, pirates, monsters, fleet stances and patrol/escort orders.
4. Endless procedural map with fog of war and a smart minimap.
5. Ship designer (hull plus modules), research tree, salvage.
6. Audio, polish, effects.

## Notes
- Stub the ship designer early with preset hulls; build it properly after combat works.
- Keep simulation sector-based: only simulate and render what is near the camera or player assets, abstract the rest.
- Keep the project a plain folder (index.html plus modules) that opens locally. Prefer simple tooling.
