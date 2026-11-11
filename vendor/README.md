# vendor/

`three.bundle.js` is Three.js r170 plus the post-processing addons we use
(EffectComposer, RenderPass, UnrealBloomPass, OutputPass), bundled into one
classic script that sets `window.THREE`. This lets the game open straight from
`file://` with no server and no internet.

To rebuild (only needed when upgrading Three.js or adding addons):

    mkdir /tmp/tb && cd /tmp/tb && npm init -y && npm i three@0.170.0 esbuild
    cp <project>/vendor/three.entry.js entry.js   # add new addon imports here
    npx esbuild entry.js --bundle --minify --format=iife --outfile=<project>/vendor/three.bundle.js
