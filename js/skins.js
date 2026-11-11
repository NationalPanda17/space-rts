// Ship skins: a paint scheme (colours by material role), an optional procedural
// pattern, and an engine colour. Patterns are computed in the shader from the
// hull's own (object-space) position, so they need no textures or UVs and stay
// put on the hull as it moves. Works with every art style (outlines, cel bands).
(function () {
  'use strict';

  // Pattern ids understood by the shader (style.js).
  const PAT = { none: 0, stripes: 1, chevrons: 2, camo: 3, digital: 4, hex: 5, panels: 6, tiger: 7, specks: 8, spots: 9, veins: 10 };

  // colors: hull roles (lit) and accent/window (glow). pattern applies to the main hull panels.
  const SKINS = {
    default: { name: 'Fleet Standard', desc: 'Regulation grey. Follows the art style palette.' },
    arctic: {
      name: 'Arctic', desc: 'Snow-white plating with ice-blue panel lines.',
      colors: { hull: 0xe6edf3, hullLight: 0xffffff, hullDark: 0x8ea3b8, trim: 0x46607a, ochre: 0x9fd8ff, accent: 0x7fe8ff, window: 0xd8f6ff },
      pattern: { type: 'panels', color: 0x7f9fbf, scale: 0.9, strength: 0.55 },
      engine: [0.6, 1.2, 2.2],
    },
    crimson: {
      name: 'Crimson Racer', desc: 'White hull, twin red racing stripes.',
      colors: { hull: 0xdedfe3, hullLight: 0xf5f5f7, hullDark: 0x2b2d33, trim: 0x15161a, ochre: 0xc8102e, accent: 0xff3b3b, window: 0xffe0c0 },
      pattern: { type: 'stripes', color: 0xc8102e, scale: 1, strength: 1 },
      engine: [2.4, 0.5, 0.35],
    },
    hazard: {
      name: 'Hazard', desc: 'Industrial yellow with black chevrons.',
      colors: { hull: 0xe8b923, hullLight: 0xf7d24a, hullDark: 0x2a2a2a, trim: 0x111111, ochre: 0x111111, accent: 0xffb000, window: 0xfff3c0 },
      pattern: { type: 'chevrons', color: 0x16161a, scale: 0.55, strength: 1 },
      engine: [2.2, 1.4, 0.3],
    },
    nebula: {
      name: 'Nebula Camo', desc: 'Purple and teal blotches that melt into the nebulae.',
      colors: { hull: 0x4b3f74, hullLight: 0x6a5aa0, hullDark: 0x1d1830, trim: 0x120f1f, ochre: 0x2fb7a8, accent: 0x9b6bff, window: 0xc8b8ff },
      pattern: { type: 'camo', color: 0x2a8f8a, color2: 0x231b3d, scale: 0.35, strength: 1 },
      engine: [1.4, 0.6, 2.6],
    },
    stealth: {
      name: 'Night Raven', desc: 'Matte black with red running lights and a faint hex weave.',
      colors: { hull: 0x1d2026, hullLight: 0x2b2f37, hullDark: 0x0c0d10, trim: 0x08090b, ochre: 0x4a0d12, accent: 0xff2238, window: 0xff5a5a },
      pattern: { type: 'hex', color: 0x3a404c, scale: 0.8, strength: 0.8 },
      engine: [2.6, 0.25, 0.3],
    },
    admiral: {
      name: 'Admiral Gold', desc: 'Ivory and gold leaf, for the flagship.',
      colors: { hull: 0xeae2cf, hullLight: 0xfbf6ea, hullDark: 0x8a6a2a, trim: 0x5a4416, ochre: 0xd4a53a, accent: 0xffd27a, window: 0xfff2d0 },
      pattern: { type: 'panels', color: 0xc99a2e, scale: 0.6, strength: 0.75 },
      engine: [2.4, 1.7, 0.7],
    },
    reef: {
      name: 'Coral Reef', desc: 'Orange and teal digital camo.',
      colors: { hull: 0xe07a3f, hullLight: 0xf29a5c, hullDark: 0x1f4d52, trim: 0x123236, ochre: 0x2ec4b6, accent: 0x34f5e0, window: 0xffe8c8 },
      pattern: { type: 'digital', color: 0x1f8f88, color2: 0xf6c28b, scale: 1.1, strength: 1 },
      engine: [0.4, 2.2, 2.0],
    },
    tiger: {
      name: 'Tiger', desc: 'Burnt orange with black stripes. Aggressive.',
      colors: { hull: 0xd9701e, hullLight: 0xef8a32, hullDark: 0x2a1a10, trim: 0x140c06, ochre: 0x1a1a1a, accent: 0xff7a1a, window: 0xffd9a0 },
      pattern: { type: 'tiger', color: 0x15100c, scale: 0.7, strength: 1 },
      engine: [2.6, 0.9, 0.2],
    },
    void: {
      name: 'Deep Void', desc: 'Midnight blue scattered with tiny stars.',
      colors: { hull: 0x172447, hullLight: 0x22336a, hullDark: 0x0a1024, trim: 0x060a17, ochre: 0x3d5bd9, accent: 0x6c8cff, window: 0xd6e2ff },
      pattern: { type: 'specks', color: 0xe8f0ff, scale: 2.2, strength: 1 },
      engine: [0.7, 0.9, 2.8],
    },
  };

  // Pirate clans. Every outpost belongs to one (picked from its position), and
  // every ship it launches flies the clan's colours. Not offered to the player.
  const CLANS = {
    rust: {
      pirate: true, name: 'Rust Raiders', desc: 'Corroded hulls patched with orange scrap.',
      colors: { hull: 0x7a4a32, hullLight: 0x9a6040, hullDark: 0x2e1a12, trim: 0x1c100a, ochre: 0xd96a1a, accent: 0xff6a1a, window: 0xffb070 },
      pattern: { type: 'camo', color: 0xb8571c, color2: 0x3c2418, scale: 0.4, strength: 1 },
      engine: [2.6, 0.9, 0.25],
    },
    bloodfang: {
      pirate: true, name: 'Blood Fang', desc: 'Black hulls with red teeth painted on the bows.',
      colors: { hull: 0x1e1a1c, hullLight: 0x2e2629, hullDark: 0x0c0a0b, trim: 0x060506, ochre: 0xa3121e, accent: 0xff1a2e, window: 0xff5a5a },
      pattern: { type: 'chevrons', color: 0xa3121e, scale: 0.45, strength: 1 },
      engine: [2.8, 0.2, 0.3],
    },
    blacksun: {
      pirate: true, name: 'Black Sun', desc: 'Disciplined black-and-gold raiders.',
      colors: { hull: 0x15161a, hullLight: 0x24262c, hullDark: 0x0a0a0c, trim: 0x050506, ochre: 0xc9962a, accent: 0xffc23a, window: 0xffe08a },
      pattern: { type: 'hex', color: 0xb8892a, scale: 0.7, strength: 0.9 },
      engine: [2.6, 1.8, 0.4],
    },
    scrapjaw: {
      pirate: true, name: 'Scrapjaw', desc: 'Mismatched salvage, nothing painted the same colour twice.',
      colors: { hull: 0x6b6e5a, hullLight: 0x8a8c74, hullDark: 0x2e2f26, trim: 0x1a1b16, ochre: 0xc77a2a, accent: 0xffa030, window: 0xf0e0b0 },
      pattern: { type: 'digital', color: 0x8a4a22, color2: 0x4a5a3a, scale: 0.9, strength: 1 },
      engine: [2.4, 1.3, 0.4],
    },
    jackal: {
      pirate: true, name: 'Jackals', desc: 'Desert-tan packs with black stripes.',
      colors: { hull: 0xb8955e, hullLight: 0xd4b27a, hullDark: 0x3a2c1a, trim: 0x1e170e, ochre: 0x5a3a1a, accent: 0xff8a2a, window: 0xffd8a0 },
      pattern: { type: 'tiger', color: 0x1a140c, scale: 0.8, strength: 1 },
      engine: [2.6, 1.1, 0.3],
    },
    viper: {
      pirate: true, name: 'Green Vipers', desc: 'Toxic green stripes on gunmetal.',
      colors: { hull: 0x2c3a30, hullLight: 0x3e5244, hullDark: 0x141c16, trim: 0x0a0f0b, ochre: 0x7cff3a, accent: 0x6aff3a, window: 0xd4ffb0 },
      pattern: { type: 'stripes', color: 0x6ad42a, scale: 1, strength: 1 },
      engine: [0.8, 2.6, 0.4],
    },
  };
  Object.assign(SKINS, CLANS);

  // Monster strains. Each hive belongs to one (picked from its position); its
  // swarmers share it, and leviathans carry the strain of where they surface.
  // Roles: flesh / fleshDark (lit, with a dim inner glow), bio / bioTeal (glowing).
  const STRAINS = {
    ember: {
      monster: true, name: 'Ember Brood', desc: 'Charred chitin split by glowing lava veins.',
      colors: { flesh: 0x2a1c18, fleshDark: 0x140c0a, bio: 0xff6a10, bioTeal: 0xffb020 },
      emissive: { flesh: 0x2a0800, fleshDark: 0x180400 },
      pattern: { type: 'veins', color: 0xff5a0a, scale: 0.55, strength: 1, glow: 2.2 },
    },
    rime: {
      monster: true, name: 'Rime Swarm', desc: 'Pale frozen carapace with ice-blue spots.',
      colors: { flesh: 0xc8d8e8, fleshDark: 0x7890a8, bio: 0x7fe8ff, bioTeal: 0xc8f8ff },
      emissive: { flesh: 0x0a1a28, fleshDark: 0x04101c },
      pattern: { type: 'spots', color: 0x4a8ab8, color2: 0x9fd8ff, scale: 0.7, strength: 1, glow: 0.4 },
    },
    blight: {
      monster: true, name: 'Blight', desc: 'Sickly yellow-green flesh, dark rot spots, acid glow.',
      colors: { flesh: 0x8a9a3a, fleshDark: 0x4a5a1e, bio: 0xa8ff2a, bioTeal: 0xe0ff4a },
      emissive: { flesh: 0x101a00, fleshDark: 0x081000 },
      pattern: { type: 'spots', color: 0x2a3010, color2: 0x3a2a10, scale: 0.6, strength: 1 },
    },
    abyssal: {
      monster: true, name: 'Abyssal', desc: 'Lightless black-blue hide with bioluminescent dots.',
      colors: { flesh: 0x101828, fleshDark: 0x060a14, bio: 0x2affd8, bioTeal: 0x4ad8ff },
      emissive: { flesh: 0x020610, fleshDark: 0x010308 },
      pattern: { type: 'spots', color: 0x2affd8, color2: 0x4a9aff, scale: 1.1, strength: 0.9, glow: 2.6 },
    },
    bloodmaw: {
      monster: true, name: 'Bloodmaw', desc: 'Raw red flesh laced with pulsing pink veins.',
      colors: { flesh: 0x6a1a1e, fleshDark: 0x3a0a0e, bio: 0xff2a5a, bioTeal: 0xff7a9a },
      emissive: { flesh: 0x200006, fleshDark: 0x100003 },
      pattern: { type: 'veins', color: 0xff4a7a, scale: 0.7, strength: 0.9, glow: 1.2 },
    },
    prism: {
      monster: true, name: 'Prism', desc: 'Iridescent violet and teal banding.',
      colors: { flesh: 0x5a3a9a, fleshDark: 0x2a1a5a, bio: 0x6affe8, bioTeal: 0xff6af0 },
      emissive: { flesh: 0x10061e, fleshDark: 0x080310 },
      pattern: { type: 'tiger', color: 0x2ad8c8, scale: 0.9, strength: 0.85, glow: 0.6 },
    },
  };
  Object.assign(SKINS, STRAINS);

  // Trade guilds that run the neutral stations.
  const GUILDS = {
    union: {
      neutral: 'guild', name: "Free Traders' Union", desc: 'White hulls, teal panel lines, warm lights.',
      colors: { hull: 0xe8ecef, hullLight: 0xf7f9fa, hullDark: 0x2a6e72, trim: 0x1a3a3e, window: 0xd8fff4, amber: 0xffb84a },
      pattern: { type: 'panels', color: 0x3aa8a8, scale: 0.35, strength: 0.7 },
      glow: [1.4, 1.1, 0.5],
    },
    helios: {
      neutral: 'guild', name: 'Helios Combine', desc: 'Gold and ivory, sunburst stripes.',
      colors: { hull: 0xefe6d0, hullLight: 0xfffaf0, hullDark: 0xb8862a, trim: 0x5a4416, window: 0xfff0c0, amber: 0xffcc40 },
      pattern: { type: 'stripes', color: 0xd4a53a, scale: 4, strength: 1 },
      glow: [1.8, 1.4, 0.5],
    },
    kestrel: {
      neutral: 'guild', name: 'Kestrel Orbital', desc: 'Navy hulls with orange safety chevrons.',
      colors: { hull: 0x1e2c4a, hullLight: 0x2e4270, hullDark: 0xe0702a, trim: 0x0e1424, window: 0xbfe0ff, amber: 0xff7a2a },
      pattern: { type: 'chevrons', color: 0xe0702a, scale: 0.18, strength: 0.9 },
      glow: [1.6, 0.8, 0.4],
    },
    jade: {
      neutral: 'guild', name: 'Jade Exchange', desc: 'Jade green and cream, hex-tiled hull.',
      colors: { hull: 0x3a8a6a, hullLight: 0xe8e2cc, hullDark: 0x1e4a3a, trim: 0x0e2a20, window: 0xd8ffe8, amber: 0x8aff9a },
      pattern: { type: 'hex', color: 0x2a6a50, scale: 0.4, strength: 0.8 },
      glow: [0.6, 1.5, 0.9],
    },
    nomad: {
      neutral: 'guild', name: 'Nomad Caravan', desc: 'Patchwork of rust, teal and cream.',
      colors: { hull: 0xb8774a, hullLight: 0xe8d8b8, hullDark: 0x2a5a5a, trim: 0x2a1e14, window: 0xffe8c0, amber: 0xffa040 },
      pattern: { type: 'digital', color: 0x3a8a8a, color2: 0xe8d8b8, scale: 0.35, strength: 1 },
      glow: [1.6, 1.0, 0.5],
    },
  };
  Object.assign(SKINS, GUILDS);

  // Faded paint on derelicts: who flew them before they died.
  const WRECKS = {
    navy: {
      neutral: 'wreck', name: 'Old Navy', desc: 'A decommissioned warship, blue paint faded to grey.',
      colors: { dead: 0x5d7398, burnt: 0x1a1c22, amber: 0xff9a3a },
      pattern: { type: 'panels', color: 0xc8ccd4, scale: 0.6, strength: 0.55 },
    },
    colony: {
      neutral: 'wreck', name: 'Colony Freighter', desc: 'Yellow hazard chevrons, mostly scorched off.',
      colors: { dead: 0x8a7a42, burnt: 0x1e1a14, amber: 0xffc040 },
      pattern: { type: 'chevrons', color: 0x24201a, scale: 0.4, strength: 0.65 },
    },
    miner: {
      neutral: 'wreck', name: 'Mining Barge', desc: 'Orange striped ore hauler.',
      colors: { dead: 0x8a5a3a, burnt: 0x201812, amber: 0xff8a2a },
      pattern: { type: 'stripes', color: 0x3a2a20, scale: 2.2, strength: 0.7 },
    },
    corp: {
      neutral: 'wreck', name: 'Corporate Yacht', desc: 'White luxury hull with a peeling gold trim.',
      colors: { dead: 0xb8b8b4, burnt: 0x2a2622, amber: 0xffe08a },
      pattern: { type: 'panels', color: 0x9a7a3a, scale: 0.9, strength: 0.6 },
    },
    alien: {
      neutral: 'wreck', name: 'Unknown Origin', desc: 'Not built by anyone we know. Faint glowing seams.',
      colors: { dead: 0x3a2e4a, burnt: 0x140e1c, amber: 0x8a6aff },
      pattern: { type: 'veins', color: 0x7a5aff, scale: 0.5, strength: 0.8, glow: 1.2 },
    },
  };
  Object.assign(SKINS, WRECKS);

  // Ancient civilisations that left the ruins: stone, glyph glow, carved pattern.
  const CIVS = {
    velari: {
      neutral: 'ruins', name: 'Velari', desc: 'White marble pillars inlaid with gold, teal glyphs.',
      stone: 0xd8d4cc, glyph: 0x40ffd0, glow: [0.3, 1.6, 1.2],
      pattern: { type: 'panels', color: 0xc9a14a, scale: 0.5, strength: 0.8, glow: 0.4 },
    },
    ochrith: {
      neutral: 'ruins', name: 'Ochrith', desc: 'Red sandstone carved in stepped bands, amber glyphs.',
      stone: 0x9a4a2e, glyph: 0xffa020, glow: [1.8, 0.9, 0.2],
      pattern: { type: 'stripes', color: 0x5a2414, scale: 1.4, strength: 0.8 },
    },
    seraph: {
      neutral: 'ruins', name: 'Seraph', desc: 'Black obsidian threaded with living violet light.',
      stone: 0x16131c, glyph: 0xb46aff, glow: [1.2, 0.5, 2.2],
      pattern: { type: 'veins', color: 0x9a4aff, scale: 0.45, strength: 1, glow: 2.4 },
    },
    verdant: {
      neutral: 'ruins', name: 'Verdant Ones', desc: 'Moss-eaten green stone, lime glyphs.',
      stone: 0x4a5a42, glyph: 0x9aff4a, glow: [0.8, 1.8, 0.4],
      pattern: { type: 'spots', color: 0x2e4a1e, color2: 0x6a8a3a, scale: 0.8, strength: 1 },
    },
    aurelian: {
      neutral: 'ruins', name: 'Aurelian', desc: 'Bronze-gold metal plates in a hex lattice, sun-yellow glyphs.',
      stone: 0x8a6a3a, glyph: 0xffe060, glow: [2.0, 1.6, 0.5],
      pattern: { type: 'hex', color: 0x4a3418, scale: 0.9, strength: 0.9 },
    },
  };
  Object.assign(SKINS, CIVS);

  // Pick from a list by position and seed; `salt` keeps different lists independent.
  function pickAt(ids, x, z, salt) {
    let h = (Math.round(x / 16) * 374761393) ^ (Math.round(z / 16) * 668265263) ^ ((SR.state.seed || 0) * 2654435761) ^ salt;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    h ^= h >>> 16;
    return ids[Math.abs(h) % ids.length];
  }
  const guildAt = (x, z) => pickAt(Object.keys(GUILDS), x, z, 0x51a7);
  const wreckAt = (x, z) => pickAt(Object.keys(WRECKS), x, z, 0x2e9c);
  // Asteroid field geology: rock colour and texture, and the ore that grows there.
  // Pattern scale is per rock (rocks are unit-sized before scaling).
  const ROCKS = {
    basalt: {
      name: 'Basalt', color: 0x5b534c, pattern: { type: 'camo', color: 0x463f3a, color2: 0x6e665c, scale: 2.2, strength: 0.6 },
      ore: { name: 'Cryst', color: 0x1fe0c8 },
    },
    iron: {
      name: 'Iron-rich', color: 0x7a4a36, pattern: { type: 'spots', color: 0x4a2a1e, color2: 0x9a5a3a, scale: 3, strength: 0.8 },
      ore: { name: 'Bloodspar', color: 0xff3050 },
    },
    ice: {
      name: 'Ice', color: 0xb8cfe0, pattern: { type: 'veins', color: 0xeaf6ff, scale: 1.6, strength: 0.7 },
      ore: { name: 'Glacite', color: 0x8fd8ff },
    },
    carbon: {
      name: 'Carbonaceous', color: 0x26262a, pattern: { type: 'specks', color: 0x9aa0b0, scale: 3.5, strength: 1 },
      ore: { name: 'Cryst', color: 0x1fe0c8 },
    },
    sulfur: {
      name: 'Sulfur', color: 0x9a8a3e, pattern: { type: 'spots', color: 0xd8c84a, color2: 0x6a5a22, scale: 2.6, strength: 0.8 },
      ore: { name: 'Verdite', color: 0x7aff30 },
    },
    magma: {
      name: 'Magma', color: 0x2a1e1a, pattern: { type: 'veins', color: 0xff5a10, scale: 1.4, strength: 1, glow: 1.8 },
      ore: { name: 'Sunstone', color: 0xffa020 },
    },
    crystal: {
      name: 'Crystalline', color: 0x4a4258, pattern: { type: 'veins', color: 0xa070ff, scale: 1.5, strength: 0.9, glow: 1.2 },
      ore: { name: 'Voidglass', color: 0xa04aff },
    },
  };
  const rockAt = (x, z) => pickAt(Object.keys(ROCKS), x, z, 0x6b2f);
  const patternUniforms = (p) => ({
    uPatType: { value: PAT[p.type] || 0 },
    uPatColor: { value: new THREE.Color(p.color) },
    uPatColor2: { value: new THREE.Color(p.color2 != null ? p.color2 : p.color) },
    uPatScale: { value: p.scale || 1 },
    uPatStrength: { value: p.strength != null ? p.strength : 1 },
    uPatGlow: { value: p.glow || 0 },
  });

  const civAt = (x, z) => pickAt(Object.keys(CIVS), x, z, 0x7c31);
  const liveryGlow = (id) => (SKINS[id] && SKINS[id].glow ? new THREE.Color(...SKINS[id].glow) : null);
  const STRAIN_IDS = Object.keys(STRAINS);
  function strainAt(x, z) {
    let h = (Math.round(x / 16) * 2654435761) ^ (Math.round(z / 16) * 40503) ^ ((SR.state.seed || 0) * 2246822519);
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
    h ^= h >>> 15;
    return STRAIN_IDS[Math.abs(h) % STRAIN_IDS.length];
  }
  // Glow colour of a strain (HDR), for acid and spit effects.
  function glowColor(id) {
    const sk = SKINS[id];
    return sk && sk.monster ? new THREE.Color(sk.colors.bio).multiplyScalar(2.4) : null;
  }
  const CLAN_IDS = Object.keys(CLANS);

  // Clan of an outpost at (x, z): stable for the world seed, no save data needed.
  function clanAt(x, z) {
    let h = (Math.round(x / 16) * 73856093) ^ (Math.round(z / 16) * 19349663) ^ ((SR.state.seed || 0) * 83492791);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    h ^= h >>> 12;
    return CLAN_IDS[Math.abs(h) % CLAN_IDS.length];
  }
  // Skins the player can pick (clans excluded).
  const playerSkins = () => Object.entries(SKINS).filter(([, sk]) => !sk.pirate && !sk.monster && !sk.neutral);

  const LIT_ROLES = ['hull', 'hullLight', 'hullDark', 'trim', 'ochre', 'flesh', 'fleshDark', 'dead', 'burnt'];
  const GLOW_ROLES = ['accent', 'window', 'bio', 'bioTeal', 'amber'];
  const PATTERN_ROLES = ['hull', 'hullLight', 'flesh', 'fleshDark', 'dead'];
  const CACHE = new Map(); // `${team}|${skin}` -> material set

  // A material set for buildHull(): the team's set with this skin's roles swapped
  // for recoloured clones. Roles the skin doesn't touch stay shared with the team.
  function skinMats(team, id) { return liveryMats(SR.teamMaterials(team), team, id); }

  // The general version: any material set (by role) plus a skin -> a recoloured set.
  function liveryMats(base, baseKey, id) {
    const key = `${baseKey}|${id}`;
    if (CACHE.has(key)) return CACHE.get(key);
    const sk = SKINS[id];
    if (!sk || !sk.colors) { CACHE.set(key, base); return base; }
    const T = Object.assign({}, base);
    for (const r of LIT_ROLES) {
      if (!base[r] || (sk.colors[r] == null && !(sk.pattern && PATTERN_ROLES.includes(r)))) continue;
      const m = base[r].clone();
      m.userData = {};
      if (sk.colors[r] != null) m.color.set(sk.colors[r]);
      if (sk.emissive && sk.emissive[r] != null) m.emissive.set(sk.emissive[r]);
      if (sk.pattern && PATTERN_ROLES.includes(r)) {
        const p = sk.pattern;
        m.userData.pattern = {
          uPatType: { value: PAT[p.type] || 0 },
          uPatColor: { value: new THREE.Color(p.color) },
          uPatColor2: { value: new THREE.Color(p.color2 != null ? p.color2 : p.color) },
          uPatScale: { value: p.scale || 1 },
          uPatStrength: { value: p.strength != null ? p.strength : 1 },
          uPatGlow: { value: p.glow || 0 },
        };
      }
      T[r] = m;
    }
    for (const r of GLOW_ROLES) {
      if (sk.colors[r] == null || !base[r]) continue;
      const m = base[r].clone();
      m.userData = {};
      m.emissive.set(sk.colors[r]);
      T[r] = m;
    }
    if (sk.engine) T.nozzle = new THREE.MeshBasicMaterial({ color: new THREE.Color(...sk.engine) });
    CACHE.set(key, T);
    return T;
  }

  // CSS swatch: main hull, pattern colour, dark trim and a glow dot.
  function swatch(id) {
    const sk = SKINS[id];
    const hex = (n) => `#${new THREE.Color(n).getHexString()}`;
    if (!sk || !sk.colors) return 'linear-gradient(135deg,#8a94a6 0 55%,#b7c0cf 55% 72%,#3c4352 72%)';
    const c = sk.colors, p = sk.pattern;
    return `radial-gradient(circle at 78% 22%, ${hex(c.accent)} 0 14%, transparent 16%), `
      + `linear-gradient(135deg, ${hex(c.hull)} 0 48%, ${hex(p ? p.color : c.hullLight)} 48% 64%, ${hex(c.hullDark)} 64%)`;
  }

  const engineColor = (id) => (SKINS[id] && SKINS[id].engine ? new THREE.Color(...SKINS[id].engine) : null);
  const valid = (id) => (SKINS[id] ? id : 'default');

  SR.SKINS = SKINS;
  SR.ROCKS = ROCKS;
  SR.skins = { skinMats, liveryMats, engineColor, valid, swatch, clanAt, strainAt, guildAt, wreckAt, civAt, rockAt, patternUniforms, liveryGlow, glowColor, playerSkins, PAT };
})();
