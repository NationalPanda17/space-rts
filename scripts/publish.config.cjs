// What scripts/build-dist.cjs publishes for Star Commander.
module.exports = {
  // Files and folders that make up the playable game.
  include: ['index.html', 'css', 'js', 'vendor/three.bundle.js'],
  exclude: [],
  // Already minified by esbuild: copied unchanged.
  copyAsIs: ['vendor/three.bundle.js'],
  // The game loads classic <script> files that share globals, so top-level names are kept.
  jsModules: false,
};
