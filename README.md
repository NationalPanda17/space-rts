# Space RTS

Open `index.html` in Chrome or Safari (double-click it). No server and no internet are needed.
Press **H** in-game for controls.

The game autosaves every 30 seconds (and when the tab closes) to IndexedDB, mirrored to
localStorage. Use **Export** in the top bar to download a backup file and **Import** to load one.

## Layout
- `index.html`: the page and HUD markup
- `css/style.css`: HUD styling
- `vendor/three.bundle.js`: Three.js r170 plus the bloom addons, as one offline script (see `vendor/README.md`)
- `js/`: game code as classic scripts on the `window.SR` namespace (ES modules don't load from `file://`)
  - `style.js`: art styles (Classic, Comic Cel, Ink Wash, Synthwave): cel-shading patch on every
    MeshStandardMaterial, an outline + colour-grading post pass, and per-team palettes. Add a style by adding
    an entry to `STYLES`; tune live from the console with `SR.style.uniforms` and `SR.style.set(key)`
  - `skins.js`: ship paint schemes (colours by material role, engine colour, procedural pattern). Patterns are
    drawn in the shader from hull object-space position (no textures/UVs); the GLSL lives in `style.js`.
    Skins are picked per design in the designer, or repainted on selected ships from the selection panel
    Pirate clans (Rust Raiders, Blood Fang, Black Sun, Scrapjaw, Jackals, Green Vipers) are skins flagged
    `pirate: true`: `SR.skins.clanAt(x, z)` picks an outpost's clan from its position and the world seed,
    and every ship it launches wears it. Outposts are built in their clan's materials too (`structure.clan`;
    `buildStructure(type, override, { skin })`). Clans never appear in the player's paint menus
    Monster strains (Ember Brood, Rime Swarm, Blight, Abyssal, Bloodmaw, Prism) are skins flagged `monster: true`
    that recolour the flesh/bio roles; `SR.skins.strainAt(x, z)` gives a hive its strain (`structure.strain`),
    swarmers inherit it, leviathans take the strain of where they surface. Patterns `spots` and `veins` can glow
    (`pattern.glow`), and acid spit and bite sparks use the strain's glow colour
    Neutral liveries (`neutral: 'guild'` / `'wreck'`): stations belong to a trade guild (`guildAt`), derelicts
    keep a former owner's faded paint (`wreckAt`); stored as `structure.livery`. `SR.skins.liveryMats(base, key, id)`
    recolours any role-keyed material set, which is how stations and wrecks get their own copies
    Ancient ruins belong to a civilisation (`neutral: 'ruins'`, `civAt`): Velari, Ochrith, Seraph, Verdant Ones,
    Aurelian, each with its own stone, glyph light, halo and carved pattern
    Your base structures use the player skins too (`structure.skin`, `structure.setSkin(id)`; `S.baseSkin` is the
    paint new construction gets, saved as `baseSkin`). Painted structure materials are registered in
    `structureModels.js` (`PAINTED`) so low-power flicker reaches them
    Asteroid fields have geology (`SR.ROCKS`, `SR.skins.rockAt(x, z)`): rock colour and pattern, plus the ore that
    grows there. Ore crystals are one InstancedMesh; each crystal's instance colour tints its body and glow
    (the fragment shader sees instance colour as `USE_COLOR`, not `USE_INSTANCING_COLOR`)
  - `perf.js`: rendering performance: merges static model parts per material, instanced drawing of every
    ship hull, one batched mesh for all engine trails and one point cloud for all engine glows
  - `audio.js`: WebAudio synth score (gets more intense in combat), positional sound effects, radio voice callouts
  - `settings.js`: volume and graphics-quality settings panel (stored in localStorage)
  - `core.js`: shared state, math helpers, seeded RNG
  - `camera.js`: tilted RTS camera (pan, zoom to cursor, rotate)
  - `background.js`: procedural nebulae, tactical grid, wrapping parallax star layers
  - `shipModels.js`: low-poly preset hulls (stubs for the later ship designer)
  - `modules.js`: ship modules, hull slot layouts, stock designs, `SR.shipSpec` (hull + modules + research = stats).
    A hull's listed price includes its stock loadout; module changes are charged as a difference
  - `research.js`: research tree (labs), salvage-only tech (derelicts, pirate outposts, monsters, ancient ruins)
  - `designer.js`: ship designer (B) and research tree (U) overlay
  - `ships.js`: ship movement, banking, engine glow, ribbon trails, separation
  - `structureModels.js`: structure definitions (cost, power, build radius) and low-poly models
  - `structures.js`: construction, power budget, shipyard production, placement rules, selling
  - `economy.js`: credits, ore nodes (deplete and regrow), harvester AI
  - `combat.js`: weapons, projectiles, beams, shields, damage, explosions and particles
  - `ai.js`: unit AI (stances, attack, attack-move, patrol, escort) and the pirate/monster directors
  - `helm.js`: manual flight of a single ship
  - `sectors.js`: endless procedural sectors (800 units): generation from the seed, streaming in/out,
    per-sector deltas (only visited sectors are stored), derelicts, trade stations, ion storms
  - `fog.js`: fog of war (explored memory in 512-unit chunks, live sensor visibility, fog overlay)
  - `minimap.js`: zoomable, camera-following minimap with explored space and points of interest
  - `gates.js`: jump gate linking/routing and Pioneer hub deployment
  - `build.js`: free-placement build mode (ghost, range check, rotate)
  - `save.js`: autosave, load, export/import backup
  - `scenery.js`: asteroid fields, planet
  - `controls.js`: selection, context right-click, formations, waypoints, control groups
  - `hud.js`: resources bar, build sidebar, selection/shipyard panel, radio log, floating text
  - `main.js`: renderer, bloom pipeline, new game / load, main loop

## World structure
- The home area (within ~1100 units of the origin) is hand-built: home asteroid fields, the first pirate
  outpost, the hive and the leviathan are run by `ai.js` directors and saved with the player's entities.
- Everything else comes from `SR.sectors.features(sx, sz)`, deterministic from the world seed. Entities
  in a sector are tagged `sector`, and are saved inside that sector's delta, not in the global lists.

## Performance notes
- Ships are drawn with `InstancedMesh` pools, one per hull/team/material. A ship's model holds empty
  marker objects; `SR.perf.finish()` copies their world matrices into the pools each frame. Anything that
  needs per-ship mesh changes must account for that.
- `SR.perf.bake()` finds animated parts by running a model's animator with fake state and seeing what moves.
  If an animator needs new state fields, add them to the fake states in `structures.js`.
- Quality in `main.js` (`SR.gfx.setQuality`): **Auto** (default) walks a ladder of render scales (2x down to 0.7x,
  with MSAA and bloom size) using the median *work* time per frame (simulate + render, not the gap between frames,
  so an unfocused or throttled window can't drag it down): over 20 ms it steps down, under 9 ms it steps
  back up (a step it fell from is barred for 45 s to avoid flip-flopping). High / Balanced / Performance are fixed.
- The background nebula is rendered at 1/3 resolution into its own target and only redrawn when the camera
  moves (`background.js`); drawing it per pixel every frame cost ~50 ms on integrated GPUs.
- Target searches use a per-step spatial grid in `combat.js`; idle weapons retry every ~0.15 s.

## Debugging
`SR.debug.step(seconds)` advances the simulation without the render loop (handy when the tab is hidden).
Never let NaN reach a colour: bloom spreads a single NaN pixel into large black rectangles.
Glowing squares have two known causes, both fixed: very bright HDR pixels (overlapping additive sparks or
glows, 30+) entering bloom, whose fixed-size blur kernels then show as squares (the bloom high-pass now caps
luminance at 3 and drops NaN/Inf, in `main.js`); and `smoothstep(1.0, 0.0, r)` in point-sprite shaders,
which is undefined in GLSL and leaves the sprite's corners lit on some GPUs (use `1.0 - smoothstep(0.0, 1.0, r)`).
Bloom also never renders below half the window's CSS size, or glows go blocky.
Past culprits: a zero-length frame making thrust 0/0, and `pow()` of a slightly negative fresnel
term in a shader (clamp with `max(0.0, …)`).
