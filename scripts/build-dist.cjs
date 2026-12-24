#!/usr/bin/env node
// Builds the public copy of this site into dist/: minified HTML, CSS and JavaScript only.
// The readable source stays in this (private) repository; dist/ is what gets published.
//
// Runs in GitHub Actions (see .github/workflows/publish.yml), which installs the minifiers with:
//   npm install --prefix "$RUNNER_TEMP/minify" terser@5 clean-css@5 html-minifier-terser@7
// and runs this script with NODE_PATH pointing at them.

const fs = require('fs');
const path = require('path');
const { minify: minifyJs } = require('terser');
const CleanCSS = require('clean-css');
const { minify: minifyHtml } = require('html-minifier-terser');

const ROOT = path.resolve(__dirname, '..');
const OUT = path.join(ROOT, 'dist');
const CONFIG = require('./publish.config.cjs');

const walk = (dir) =>
  fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full) : [full];
  });

const isExcluded = (rel) => CONFIG.exclude.some((x) => rel === x || rel.startsWith(x + '/'));
const isCopiedAsIs = (rel) => CONFIG.copyAsIs.some((x) => rel === x || rel.startsWith(x + '/'));

async function main() {
  fs.rmSync(OUT, { recursive: true, force: true });
  const files = CONFIG.include
    .flatMap((p) => {
      const full = path.join(ROOT, p);
      return fs.statSync(full).isDirectory() ? walk(full) : [full];
    })
    .map((f) => path.relative(ROOT, f).split(path.sep).join('/'))
    .filter((rel) => !isExcluded(rel));

  let before = 0;
  let after = 0;
  for (const rel of files) {
    const src = fs.readFileSync(path.join(ROOT, rel));
    let out = src;
    const ext = path.extname(rel).toLowerCase();
    if (!isCopiedAsIs(rel)) {
      const text = src.toString('utf8');
      if (ext === '.js' || ext === '.mjs') {
        const result = await minifyJs(text, {
          module: CONFIG.jsModules,
          ecma: 2020,
          compress: { passes: 2 },
          mangle: true,
          format: { comments: false },
          sourceMap: false,
        });
        out = Buffer.from(result.code, 'utf8');
      } else if (ext === '.css') {
        const result = new CleanCSS({ level: 1, returnPromise: false }).minify(text);
        if (result.errors.length) throw new Error(`${rel}: ${result.errors.join('; ')}`);
        out = Buffer.from(result.styles, 'utf8');
      } else if (ext === '.html') {
        out = Buffer.from(
          await minifyHtml(text, {
            collapseWhitespace: true,
            conservativeCollapse: true,
            removeComments: true,
            minifyCSS: true,
            minifyJS: false,
          }),
          'utf8'
        );
      }
    }
    const dest = path.join(OUT, rel);
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.writeFileSync(dest, out);
    before += src.length;
    after += out.length;
    console.log(`${rel.padEnd(40)} ${String(src.length).padStart(9)} -> ${String(out.length).padStart(9)}`);
  }
  fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
  console.log(`\n${files.length} files, ${before} -> ${after} bytes`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
