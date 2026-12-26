// Crimson Bastion — browser shell: input, HUD, panels, audio, loop.
import { loadCore } from "./wasm.js";
import { createAudio } from "./audio.js";
import { Renderer, W, H, TOWER_INFO, ENEMY_INFO } from "./render.js";

const canvas = document.getElementById("game");
const renderer = new Renderer(canvas);
const audio = createAudio();

const $ = (id) => document.getElementById(id);
const ui = {
  gold: $("stat-gold"), lives: $("stat-lives"), wave: $("stat-wave"), score: $("stat-score"),
  panel: $("panel"), overlay: $("overlay"), ovTitle: $("ov-title"), ovSub: $("ov-sub"),
  ovStats: $("ov-stats"), ovActions: $("ov-actions"), banner: $("banner"),
  pause: $("btn-pause"), mute: $("btn-mute"), restart: $("btn-restart"),
  speedBtns: [...document.querySelectorAll(".seg-btn")],
};

const BEST_KEY = "crimson-bastion.best.v1";
const COST = { 1: 70, 2: 110, 3: 90, 4: 130 };
const UPCOST = { 1: [60, 110], 2: [90, 165], 3: [80, 140], 4: [105, 185] };
const STATS = {
  1: { dmg: [12, 22, 38], range: [152, 172, 196], rate: [1.55, 1.85, 2.2] },
  2: { dmg: [34, 62, 105], range: [216, 240, 268], rate: [0.5, 0.55, 0.6], splash: [60, 76, 92] },
  3: { dmg: [1.5, 2.4, 3.8], range: [120, 140, 162], rate: [4, 4, 4], slow: [30, 42, 55] },
  4: { dmg: [24, 42, 72], range: [140, 162, 184], rate: [0.85, 0.95, 1.05], chains: [2, 3, 4] },
};

let core = null;
let state = null;
let stateRaw = "";
let actions = [];
let running = false;
let paused = false;
let speed = 1;
let selPad = -1;
let hoverPad = -1;
let lastFrame = 0;
let ended = false;
let panelKey = "";
let sfxAt = {};

/* ------------------------------------------------------------ helpers */

function best() {
  const v = Number(localStorage.getItem(BEST_KEY) || 0);
  return Number.isFinite(v) ? v : 0;
}
function saveBest(score) {
  if (score > best()) {
    try { localStorage.setItem(BEST_KEY, String(score)); } catch (_) {}
    return true;
  }
  return false;
}

function showBanner(text, cls = "") {
  ui.banner.textContent = text;
  ui.banner.className = "banner show " + cls;
  clearTimeout(showBanner.t);
  showBanner.t = setTimeout(() => { ui.banner.className = "banner " + cls; }, 1700);
}

function fmt(n) { return Math.round(n).toLocaleString("en-US"); }

function throttle(name, ms) {
  const now = performance.now();
  if (now - (sfxAt[name] || 0) < ms) return true;
  sfxAt[name] = now;
  return false;
}

/* ------------------------------------------------------------ loop */

function handleEvents(events) {
  if (!events || !events.length) return;
  renderer.processEvents(events, state);
  for (const e of events) {
    switch (e.k) {
      case 1: if (!throttle("shot", 55)) audio.play("shot"); break;
      case 3: if (!throttle("boom", 70)) audio.play("boom"); break;
      case 6: if (!throttle("zap", 60)) audio.play("zap"); break;
      case 9: if (!throttle("frost", 120)) audio.play("frost"); break;
      case 4: if (e.b > 0.5) audio.play("bossKill"); else if (!throttle("kill", 50)) audio.play("kill"); break;
      case 5: audio.play("leak"); break;
      case 10: audio.play("build"); break;
      case 11: audio.play("upgrade"); break;
      case 12: audio.play("sell"); break;
      case 7: audio.play("wave"); showBanner(`Wave ${Math.round(e.a)}`, ""); break;
      case 8: audio.play("clear"); showBanner(`Wave ${Math.round(e.a)} cleared`, "gold"); break;
      case 13: audio.play("lose"); break;
      case 14: audio.play("win"); break;
    }
  }
}

function stepSim(total) {
  let left = total;
  let guard = 0;
  while (left > 0.0001 && guard < 6) {
    const d = Math.min(left, 0.05);
    const acts = actions;
    actions = [];
    try {
      stateRaw = core.step(stateRaw, d, acts);
    } catch (err) {
      console.error(err);
      left = 0;
      break;
    }
    state = JSON.parse(stateRaw);
    handleEvents(state.events);
    left -= d;
    guard += 1;
  }
}

function frame(now) {
  requestAnimationFrame(frame);
  const raw = lastFrame ? (now - lastFrame) / 1000 : 0;
  lastFrame = now;
  const dt = Math.min(raw, 0.05);
  if (running && !paused && state) {
    stepSim(dt * speed);
    if ((state.phase === 2 || state.phase === 3) && !ended) finishGame();
  }
  renderer.selPad = selPad;
  renderer.hoverPad = hoverPad;
  renderer.draw(state, paused ? 0 : dt);
  updateHud();
  refreshPanel();
}

/* ------------------------------------------------------------ HUD */

function updateHud() {
  if (!state) return;
  ui.gold.textContent = fmt(state.gold);
  ui.lives.textContent = state.lives;
  ui.wave.textContent = `${Math.min(state.wave, state.waves)}/${state.waves}`;
  ui.score.textContent = fmt(state.score);
}

/* ------------------------------------------------------------ panel */

function towerAt(pad) {
  return state ? state.towers.find((t) => t.pad === pad) : null;
}

function pips(lv) {
  return `<span class="pips">${[1, 2, 3].map((i) => `<i class="pip ${i <= lv ? "on" : ""}"></i>`).join("")}</span>`;
}

function panelHTML() {
  if (!state) return `<p class="p-empty">Loading…</p>`;
  const sel = selPad >= 0 ? towerAt(selPad) : null;

  if (sel) {
    const info = TOWER_INFO[sel.kind];
    const s = STATS[sel.kind];
    const i = sel.lv - 1;
    const maxed = sel.lv >= 3;
    const upCost = maxed ? 0 : UPCOST[sel.kind][sel.lv - 1];
    const canUp = !maxed && state.gold >= upCost;
    const refund = Math.floor((sel.spent * 7) / 10);
    let rows = `
      <dt>Damage</dt><dd>${s.dmg[i]}${maxed ? "" : ` <span class="up">→ ${s.dmg[i + 1]}</span>`}</dd>
      <dt>Range</dt><dd>${s.range[i]}${maxed ? "" : ` <span class="up">→ ${s.range[i + 1]}</span>`}</dd>
      <dt>Rate</dt><dd>${s.rate[i]}/s</dd>`;
    if (s.splash) rows += `<dt>Blast</dt><dd>${s.splash[i]}${maxed ? "" : ` <span class="up">→ ${s.splash[i + 1]}</span>`}</dd>`;
    if (s.slow) rows += `<dt>Slow</dt><dd>${s.slow[i]}%${maxed ? "" : ` <span class="up">→ ${s.slow[i + 1]}%</span>`}</dd>`;
    if (s.chains) rows += `<dt>Chains</dt><dd>${s.chains[i]}${maxed ? "" : ` <span class="up">→ ${s.chains[i + 1]}</span>`}</dd>`;
    rows += `<dt>Invested</dt><dd>${sel.spent}g</dd>`;

    return `
      <p class="p-title">Tower</p>
      <div class="detail">
        <div class="detail-head">
          <div class="glyph">${glyph(sel.kind)}</div>
          <div><h3>${info.name} ${pips(sel.lv)}</h3><small>Level ${sel.lv} of 3 · socket ${sel.pad + 1}</small></div>
        </div>
        <dl class="kv">${rows}</dl>
        <div class="row">
          <button class="btn-block primary" data-act="upgrade" ${canUp ? "" : "disabled"}>
            ${maxed ? "Max level" : `Upgrade <span class="c">${upCost}g</span>`}
          </button>
          <button class="btn-block danger" data-act="sell">Sell <span class="c">+${refund}g</span></button>
        </div>
      </div>`;
  }

  if (selPad >= 0) {
    const cards = [1, 2, 3, 4].map((k) => {
      const info = TOWER_INFO[k];
      const cost = COST[k];
      const afford = state.gold >= cost;
      return `<button class="tcard" data-act="build" data-kind="${k}" ${afford ? "" : "disabled"}>
        <span class="glyph">${glyph(k)}</span>
        <span><span class="name">${info.name}</span><span class="desc">${info.desc}</span></span>
        <span class="cost">${cost}</span>
      </button>`;
    }).join("");
    return `
      <p class="p-title">Socket ${selPad + 1} · build</p>
      <div class="card-list">${cards}</div>`;
  }

  let next = "";
  if (state.phase === 0) {
    next = `<div class="next-wave"><button class="btn-block primary" data-act="send">Send wave ${state.wave + 1} now</button></div>`;
  }
  const legend = Object.entries(ENEMY_INFO).map(([k, v]) =>
    `<div><span class="dot" style="background:${v.color}"></span>${v.name}</div>`).join("");
  return `
    <p class="p-title">Command</p>
    <p class="p-hint">Pick a <strong>socket</strong> on the board to raise a tower. Select a tower to upgrade or sell it. Enemies march the crimson road to the gate — stop them before they reach it.</p>
    ${next}
    <div class="legend">
      <b>Controls</b><br>
      Click a socket · Space pause · 1/2/3 speed · Enter send wave<br><br>
      <b>Best score</b> · ${fmt(best())}<br><br>
      <b>Enemies</b>
      ${legend}
    </div>`;
}

function glyph(kind) {
  if (kind === 1) return `<svg width="26" height="26" viewBox="-16 -16 32 32"><path d="M-12 0h20" stroke="#efe6d8" stroke-width="3"/><path d="M8-9q11 9 0 18" fill="none" stroke="#efe6d8" stroke-width="3"/><path d="M14 0l-6-3v6z" fill="#ffdede"/></svg>`;
  if (kind === 2) return `<svg width="26" height="26" viewBox="-16 -16 32 32"><rect x="-12" y="-6" width="14" height="12" rx="4" fill="#5a3a25"/><rect x="0" y="-5" width="13" height="10" rx="4" fill="#d59a52"/><circle cx="13" cy="0" r="3" fill="#22120c"/></svg>`;
  if (kind === 3) return `<svg width="26" height="26" viewBox="-16 -16 32 32"><path d="M0-13l5 8-5 7-5-7z" fill="#6ad7e8"/><path d="M-9-3l3 5-3 4-3-4z" fill="#9fe9f5"/><path d="M9-3l3 5-3 4-3-4z" fill="#9fe9f5"/><circle cx="0" cy="1" r="3" fill="#d2faff"/></svg>`;
  return `<svg width="26" height="26" viewBox="-16 -16 32 32"><rect x="-7" y="-2" width="14" height="12" rx="3" fill="#3d2a52"/><path d="M-8-2h16M-9-6h18" stroke="#b07cff" stroke-width="2"/><circle cx="0" cy="-9" r="4" fill="#e6d4ff"/></svg>`;
}

function refreshPanel() {
  if (!state) return;
  const sel = selPad >= 0 ? towerAt(selPad) : null;
  const key = [selPad, sel ? `${sel.kind}:${sel.lv}:${sel.spent}` : "", state.gold >= 70, state.phase, state.wave].join("|");
  if (key === panelKey) return;
  panelKey = key;
  ui.panel.innerHTML = panelHTML();
}

/* ------------------------------------------------------------ flow */

function startGame() {
  const seed = (Math.random() * 1e9) | 0;
  stateRaw = core.newGame(seed);
  state = JSON.parse(stateRaw);
  actions = [];
  selPad = -1;
  hoverPad = -1;
  paused = false;
  ended = false;
  speed = 1;
  panelKey = "";
  updateSpeedButtons();
  ui.pause.textContent = "Pause";
  running = true;
  ui.overlay.classList.add("hidden");
  renderer.parts.length = 0;
  renderer.floats.length = 0;
  renderer.rings.length = 0;
  renderer.zaps.length = 0;
  renderer.tracers.length = 0;
  audio.unlock();
  showBanner("Defend the gate", "gold");
}

function finishGame() {
  ended = true;
  running = false;
  const won = state.phase === 3;
  const isBest = saveBest(state.score);
  audio.play(won ? "win" : "lose");
  setTimeout(() => {
    ui.ovTitle.textContent = won ? "The bastion holds" : "The gate has fallen";
    ui.ovSub.textContent = won
      ? "Thirty waves broken against the walls. The blood price is paid."
      : `Wave ${state.wave} of ${state.waves}. The road ran red — regroup and raise the towers again.`;
    ui.ovStats.innerHTML = `
      <div class="stat score"><span class="lbl">Score</span><span class="val">${fmt(state.score)}</span></div>
      <div class="stat"><span class="lbl">Waves</span><span class="val">${state.wave}/${state.waves}</span></div>
      <div class="stat"><span class="lbl">Kills</span><span class="val">${fmt(state.kills)}</span></div>
      <div class="stat"><span class="lbl">Earned</span><span class="val">${fmt(state.earned)}</span></div>`;
    ui.ovActions.innerHTML = `<button class="btn-block primary" data-act="again">Play again</button>`;
    ui.ovTitle.textContent += isBest ? " · new best" : "";
    ui.overlay.classList.remove("hidden");
  }, won ? 900 : 1300);
}

function welcomeHTML() {
  const legend = Object.entries(ENEMY_INFO).map(([k, v]) =>
    `<div><span class="dot" style="background:${v.color}"></span>${v.name}</div>`).join("");
  return `
    <p class="p-title">Command</p>
    <p class="p-hint">Thirty waves. One road. One gate. Pick a <strong>socket</strong> on the board to raise a tower — enemies march the crimson road toward the gate and every one that arrives takes lives.</p>
    <div class="legend">
      <b>How to play</b><br>
      1. Begin the defense, then click a stone socket.<br>
      2. Choose a tower that fits the gold you hold.<br>
      3. Select a tower to upgrade it or sell it back.<br>
      4. Send the next wave early with Enter.<br><br>
      <b>Controls</b><br>
      Click a socket · Space pause · 1/2/3 speed · Enter send wave<br><br>
      <b>Enemies</b>
      ${legend}
    </div>`;
}

function showIntro() {
  ui.panel.innerHTML = welcomeHTML();
  ui.ovTitle.textContent = "Crimson Bastion";
  ui.ovSub.textContent = "Thirty waves march along the crimson road toward the gate. Raise towers on the stone sockets, bleed them dry, and hold the bastion.";
  ui.ovStats.innerHTML = `<div class="stat score"><span class="lbl">Best score</span><span class="val">${fmt(best())}</span></div>`;
  ui.ovActions.innerHTML = `<button class="btn-block primary" data-act="start">Begin the defense</button>`;
  ui.overlay.classList.remove("hidden");
}

function updateSpeedButtons() {
  ui.speedBtns.forEach((b) => b.classList.toggle("is-on", Number(b.dataset.speed) === speed));
}

/* ------------------------------------------------------------ input */

function toBoard(ev) {
  const r = canvas.getBoundingClientRect();
  return { x: ((ev.clientX - r.left) / r.width) * W, y: ((ev.clientY - r.top) / r.height) * H };
}

function padNear(x, y) {
  if (!state) return -1;
  let best = -1, bd = 34 * 34;
  for (let i = 0; i < state.pads.length; i++) {
    const p = state.pads[i];
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

canvas.addEventListener("click", (ev) => {
  if (!state || !running) return;
  audio.unlock();
  const p = toBoard(ev);
  const pad = padNear(p.x, p.y);
  selPad = pad === selPad ? -1 : pad;
  panelKey = "";
});

canvas.addEventListener("mousemove", (ev) => {
  if (!state) return;
  const p = toBoard(ev);
  hoverPad = padNear(p.x, p.y);
  canvas.style.cursor = hoverPad >= 0 ? "pointer" : "crosshair";
});
canvas.addEventListener("mouseleave", () => { hoverPad = -1; });

ui.panel.addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-act]");
  if (!btn || !state) return;
  audio.unlock();
  const act = btn.dataset.act;
  if (act === "build") {
    actions.push({ a: 1, p: selPad, k: Number(btn.dataset.kind) });
  } else if (act === "upgrade") {
    actions.push({ a: 2, p: selPad, k: 0 });
  } else if (act === "sell") {
    actions.push({ a: 3, p: selPad, k: 0 });
    selPad = -1;
  } else if (act === "send") {
    actions.push({ a: 4, p: 0, k: 0 });
  }
  panelKey = "";
});

ui.ovActions.addEventListener("click", (ev) => {
  const btn = ev.target.closest("[data-act]");
  if (!btn) return;
  if (btn.dataset.act === "start" || btn.dataset.act === "again") startGame();
});

ui.pause.addEventListener("click", () => {
  if (!running) return;
  paused = !paused;
  ui.pause.textContent = paused ? "Resume" : "Pause";
  ui.pause.classList.toggle("is-on", paused);
});

ui.mute.addEventListener("click", () => {
  const m = !audio.isMuted();
  audio.setMuted(m);
  ui.mute.textContent = m ? "Sound off" : "Sound on";
  ui.mute.classList.toggle("is-on", m);
});

ui.restart.addEventListener("click", () => {
  if (!core) return;
  startGame();
});

ui.speedBtns.forEach((b) => b.addEventListener("click", () => {
  speed = Number(b.dataset.speed);
  updateSpeedButtons();
}));

window.addEventListener("keydown", (ev) => {
  if (!running) return;
  if (ev.code === "Space") {
    ev.preventDefault();
    paused = !paused;
    ui.pause.textContent = paused ? "Resume" : "Pause";
    ui.pause.classList.toggle("is-on", paused);
  } else if (ev.key === "1" || ev.key === "2" || ev.key === "3") {
    speed = Number(ev.key);
    updateSpeedButtons();
  } else if (ev.key === "Escape") {
    selPad = -1;
    panelKey = "";
  } else if (ev.key === "Enter" && state && state.phase === 0) {
    actions.push({ a: 4, p: 0, k: 0 });
  }
});

/* ------------------------------------------------------------ boot */

async function boot() {
  ui.panel.innerHTML = `<p class="p-empty">Loading the WebAssembly core…</p>`;
  try {
    core = await loadCore("app.wasm");
  } catch (err) {
    console.error(err);
    ui.panel.innerHTML = `<p class="p-empty">Could not load the WebAssembly core: ${String(err.message || err)}</p>`;
    ui.ovTitle.textContent = "Core failed to load";
    ui.ovSub.textContent = "app.wasm did not load or instantiate. Check that the file sits next to index.html and is served as application/wasm.";
    ui.ovActions.innerHTML = "";
    return;
  }
  showIntro();
  requestAnimationFrame(frame);
}

boot();
