# Crimson Bastion

A blood-and-iron tower defense that runs entirely in your browser. Thirty waves march the crimson road toward the gate: raise towers on stone sockets, upgrade them, and hold the walls. The simulation core is written in [Blood](https://github.com/anomalyco/blood) and compiled to WebAssembly; the browser shell is plain HTML, CSS and ES modules with no frameworks and no build step.

**Play:** https://silver-haven-nt7x.here.now/ · **Repo:** https://github.com/Javierkaiser/crimson-bastion

## The game

- **30 waves**, with a boss on waves 10, 20 and 30 — the Crimson Baron, the Iron Colossus and the Blood Wyrm.
- **17 stone sockets** beside a 3,000 px serpentine road that ends at the bastion gate.
- **4 towers, 3 levels each**
  - **Arbalest** — cheap, fast single-target bolts.
  - **Mortar** — lobbed shells with a blast radius (92 px at level 3).
  - **Frost Spire** — pulses chill in a radius: slows and chips everything inside.
  - **Tesla Coil** — chain lightning that hops between up to 4 enemies.
- **5 enemy kinds** — Crawlers, Runners, Brutes (armoured, resist slow), Wraiths (fast, mostly immune to slow) and Tyrants.
- **Economy** — gold from kills and wave clears, 70 % refund on sell, 20 starting lives.
- **Controls** — click a socket to build, click a tower to upgrade/sell, `Space` pause, `1`/`2`/`3` speed, `Enter` sends the next wave early, `Esc` deselects. Works with touch.
- **Extras** — synthesized WebAudio effects, screen shake, particle bursts, damage floaters, boss health bar, best score in `localStorage`.

## Architecture

```
main.blood            Blood simulation core (~900 lines, 8 tests)
package.blood         package metadata + FFI symbol list
site/                 browser shell: index.html, css/, js/{wasm,audio,render,main}.js
dist/                 built output: app.wasm + the site files
scripts/build.sh      compile wasm, assemble dist, run the headless sim
scripts/sim.mjs       Node harness that plays full games against the wasm
scripts/publish.sh    publish dist/ to here.now
```

The wasm module exports two functions and needs no imports:

```
cb_new(seed)  -> state JSON
cb_step(req)  -> new state JSON      req = {"s": <state>, "dt": <seconds>, "a": [<action>...]}
```

Every frame the shell hands the previous state back with the frame time and any queued actions (`{a:1,p:pad,k:kind}` build, `{a:2}` upgrade, `{a:3}` sell, `{a:4}` send wave). The core advances spawning, movement, targeting, shells, damage, leaks and wave transitions, and returns the new state plus the events produced during the tick (shots, explosions, kills, zaps, leaks…). The shell only renders and makes noise — there is no game logic in JavaScript.

The core is deterministic for a given seed and action sequence, which is what makes the Node harness in `scripts/sim.mjs` able to play full games headlessly and check balance.

## Build

Requirements: [Blood](https://github.com/anomalyco/blood) (tested with 0.0.23) and Node 22+.

```bash
./scripts/build.sh
```

Compiles `main.blood` to `dist/app.wasm`, copies `site/` into `dist/`, and runs `node scripts/sim.mjs` — a scripted commander that builds, upgrades and plays all 30 waves, reporting the result, timing and memory.

```bash
blood test           # unit tests for the simulation core
node scripts/sim.mjs dist/app.wasm --full   # full game report, wave by wave
./scripts/publish.sh <slug>                 # publish dist/ to here.now
```

## Publish

```bash
./scripts/publish.sh <slug>
```

Uses the here.now API key in `~/.herenow/credentials`.

## License

MIT
