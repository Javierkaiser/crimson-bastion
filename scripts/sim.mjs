// Headless check of the WebAssembly core: plays full games with a simple
// scripted commander, reports wave-by-wave results, step timing and memory.
// Usage: node scripts/sim.mjs [seed] [--full]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wasmPath = process.argv[2] && !process.argv[2].startsWith("--") ? process.argv[2] : path.join(root, "dist/app.wasm");
const seed = Number((process.argv.find((a) => /^\d+$/.test(a)) || 20261226));

const mod = await WebAssembly.compile(fs.readFileSync(wasmPath));
const { exports: ex } = await WebAssembly.instantiate(mod, {});
if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();
console.log(`wasm ${(fs.statSync(wasmPath).size / 1024).toFixed(1)} kB, exports: ${Object.keys(ex).filter((n) => !n.startsWith("blood_") && n !== "memory").join(", ")}`);

const IN_CAP = 1 << 21, OUT_CAP = 1 << 22;
const inPtr = ex.blood_alloc(IN_CAP, 16) >>> 0;
const outPtr = ex.blood_alloc(OUT_CAP, 16) >>> 0;
const enc = new TextEncoder(), dec = new TextDecoder();

function call(fn, text) {
  const b = enc.encode(text);
  new Uint8Array(ex.memory.buffer, inPtr, b.length).set(b);
  const n = ex[fn](inPtr, b.length, outPtr, OUT_CAP);
  if (n < 0) throw new Error(`${fn} -> ${n}`);
  return dec.decode(new Uint8Array(ex.memory.buffer, outPtr, n));
}

function step(raw, dt, acts = []) {
  return call("cb_step", `{"s":${raw},"dt":${dt},"a":${JSON.stringify(acts)}}`);
}

// ---------------------------------------------------------------- commander
const PLAN = [
  [0, 1], [2, 1], [5, 2], [7, 3], [9, 4], [12, 1], [14, 2], [16, 4],
  [1, 1], [3, 3], [4, 2], [6, 4], [8, 1], [10, 2], [11, 3], [13, 1], [15, 4],
];

function decide(st) {
  const acts = [];
  const occupied = new Set(st.towers.map((t) => t.pad));
  let gold = st.gold;
  // build according to plan
  for (const [pad, kind] of PLAN) {
    if (occupied.has(pad)) continue;
    const cost = [0, 70, 110, 90, 130][kind];
    if (gold >= cost) { acts.push({ a: 1, p: pad, k: kind }); gold -= cost; occupied.add(pad); }
  }
  // upgrade: lowest level first
  const towers = [...st.towers].sort((a, b) => a.lv - b.lv);
  for (const t of towers) {
    if (t.lv >= 3) continue;
    const cost = { 1: [0, 60, 110], 2: [0, 90, 165], 3: [0, 80, 140], 4: [0, 105, 185] }[t.kind][t.lv];
    if (gold >= cost) { acts.push({ a: 2, p: t.pad, k: 0 }); gold -= cost; }
  }
  if (st.phase === 0) acts.push({ a: 4, p: 0, k: 0 });
  return acts;
}

// ---------------------------------------------------------------- run
let raw = call("cb_new", String(seed));
let st = JSON.parse(raw);
const pathLen = st.path_len;
let t0 = performance.now();
let steps = 0, simTime = 0;
let lastWave = 0;
const marks = [];
let mem0 = ex.memory.buffer.byteLength;
let maxStep = 0;

while (st.phase < 2 && simTime < 4000) {
  const acts = decide(st);
  const s0 = performance.now();
  raw = step(raw, 0.05, acts);
  const ms = performance.now() - s0;
  if (ms > maxStep) maxStep = ms;
  steps += 1;
  simTime += 0.05;
  st = JSON.parse(raw);
  if (st.wave !== lastWave) {
    lastWave = st.wave;
    marks.push({ wave: st.wave, t: st.t, gold: st.gold, lives: st.lives, towers: st.towers.length, kills: st.kills });
  }
}

const wall = performance.now() - t0;
const mem1 = ex.memory.buffer.byteLength;
const out = {
  seed,
  "result": st.phase === 3 ? "VICTORY" : st.phase === 2 ? "DEFEAT" : "TIMEOUT",
  pathLen,
  wave: st.wave,
  lives: st.lives,
  gold: st.gold,
  score: st.score,
  kills: st.kills,
  towers: st.towers.map((t) => `${t.kind}:${t.lv}`).join(" "),
  steps,
  simSeconds: +simTime.toFixed(1),
  wallMs: Math.round(wall),
  avgStepMs: +(wall / steps).toFixed(2),
  maxStepMs: +maxStep.toFixed(2),
  wasmMemoryKB: [mem0 / 1024, mem1 / 1024],
};
console.log(JSON.stringify(out, null, 2));
if (process.argv.includes("--full")) {
  console.log("\nwave  time   gold  lives towers kills");
  for (const m of marks) console.log(`${String(m.wave).padStart(4)}  ${String(Math.round(m.t)).padStart(4)}s  ${String(m.gold).padStart(5)}  ${String(m.lives).padStart(4)}  ${String(m.towers).padStart(6)}  ${String(m.kills).padStart(5)}`);
}
if (st.phase === 3) console.log("\nVICTORY");
else console.log(`\nnot won: wave ${st.wave}, lives ${st.lives}`);
