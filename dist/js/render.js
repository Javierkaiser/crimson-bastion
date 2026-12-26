// Canvas renderer for Crimson Bastion. Everything on screen is drawn with
// vector primitives — no sprite assets. The simulation state arrives as JSON.

export const W = 1280;
export const H = 704;
const T = 64;

const WAYPOINTS = [
  [-40, 96], [288, 96], [288, 352], [96, 352], [96, 608],
  [480, 608], [480, 160], [864, 160], [864, 544], [1244, 544],
];

export const TOWER_INFO = {
  1: { name: "Arbalest", glyph: "arb", desc: "Fast bolts at a single target.", color: "#efe6d8" },
  2: { name: "Mortar", glyph: "mort", desc: "Lobbed shells with a blast radius.", color: "#d59a52" },
  3: { name: "Frost Spire", glyph: "frost", desc: "Pulses chill: slows and chips everything in range.", color: "#6ad7e8" },
  4: { name: "Tesla Coil", glyph: "tesla", desc: "Chain lightning that hops between enemies.", color: "#b07cff" },
};

export const ENEMY_INFO = {
  1: { name: "Crawler", color: "#c8384a" },
  2: { name: "Runner", color: "#ff9c4a" },
  3: { name: "Brute", color: "#9a5a6a" },
  4: { name: "Wraith", color: "#a878ff" },
  5: { name: "Tyrant", color: "#ff3355" },
};

export const BOSS_NAMES = { 1: "Crimson Baron", 2: "Iron Colossus", 3: "The Blood Wyrm" };

function path2d() {
  const p = new Path2D();
  WAYPOINTS.forEach(([x, y], i) => (i ? p.lineTo(x, y) : p.moveTo(x, y)));
  return p;
}

function rand(a, b) { return a + Math.random() * (b - a); }
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.dpr = clamp(window.devicePixelRatio || 1, 1, 2);
    canvas.width = W * this.dpr;
    canvas.height = H * this.dpr;
    this.ctx = canvas.getContext("2d");
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.bg = document.createElement("canvas");
    this.bg.width = W * this.dpr;
    this.bg.height = H * this.dpr;
    this.bgCtx = this.bg.getContext("2d");
    this.bgCtx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    this.drawBackground();

    this.parts = [];
    this.floats = [];
    this.rings = [];
    this.zaps = [];
    this.tracers = [];
    this.shake = 0;
    this.time = 0;
    this.hoverPad = -1;
    this.selPad = -1;
    this.flash = 0;
  }

  /* ---------------------------------------------------------- background */

  drawBackground() {
    const c = this.bgCtx;
    c.clearRect(0, 0, W, H);

    // deep ember gradient
    let g = c.createRadialGradient(W * 0.42, H * 0.42, 60, W * 0.45, H * 0.5, W * 0.78);
    g.addColorStop(0, "#22101d");
    g.addColorStop(0.45, "#150b14");
    g.addColorStop(1, "#070409");
    c.fillStyle = g;
    c.fillRect(0, 0, W, H);

    // faint tile grid
    c.strokeStyle = "rgba(255,255,255,0.028)";
    c.lineWidth = 1;
    for (let x = 0; x <= W; x += T) {
      c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, H); c.stroke();
    }
    for (let y = 0; y <= H; y += T) {
      c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(W, y + 0.5); c.stroke();
    }
    // scattered ash / embers
    for (let i = 0; i < 420; i++) {
      const x = Math.random() * W, y = Math.random() * H;
      c.fillStyle = `rgba(${200 + Math.random() * 55},${120 + Math.random() * 90},${110 + Math.random() * 70},${0.03 + Math.random() * 0.06})`;
      c.beginPath();
      c.arc(x, y, 0.6 + Math.random() * 1.8, 0, Math.PI * 2);
      c.fill();
    }

    const path = path2d();
    c.lineJoin = "round";
    c.lineCap = "round";

    // path shadow
    c.strokeStyle = "rgba(0,0,0,0.55)";
    c.lineWidth = 64;
    c.stroke(path);

    // path body
    c.strokeStyle = "#3b1823";
    c.lineWidth = 56;
    c.stroke(path);
    c.strokeStyle = "#2c1119";
    c.lineWidth = 46;
    c.stroke(path);

    // inner cobble specks
    c.save();
    c.clip();
    c.setLineDash([]);
    c.restore();

    // runic centre line
    c.setLineDash([3, 22]);
    c.strokeStyle = "rgba(229,56,59,0.55)";
    c.lineWidth = 3;
    c.stroke(path);
    c.setLineDash([2, 34]);
    c.strokeStyle = "rgba(255,150,120,0.35)";
    c.lineWidth = 1.5;
    c.stroke(path);
    c.setLineDash([]);

    // edge highlights along the path
    c.strokeStyle = "rgba(255,120,120,0.12)";
    c.lineWidth = 58;
    c.stroke(path);

    // ---- spawn mouth (left) ----
    c.save();
    c.translate(-30, 96);
    const sg = c.createRadialGradient(10, 0, 4, 10, 0, 90);
    sg.addColorStop(0, "rgba(255,70,80,0.55)");
    sg.addColorStop(1, "rgba(255,70,80,0)");
    c.fillStyle = sg;
    c.beginPath(); c.arc(10, 0, 90, 0, Math.PI * 2); c.fill();
    c.restore();

    // ---- the bastion gate (right) ----
    this.drawGate(c, 1218, 544);

    // ---- build pads ----
    // (positions come from state, but the stone sockets are static decoration)
    this.drawPadsStatic(c);
  }

  drawGate(c, x, y) {
    c.save();
    c.translate(x, y);
    // glow
    const gg = c.createRadialGradient(0, 0, 10, 0, 0, 150);
    gg.addColorStop(0, "rgba(229,56,59,0.30)");
    gg.addColorStop(1, "rgba(229,56,59,0)");
    c.fillStyle = gg;
    c.beginPath(); c.arc(0, 0, 150, 0, Math.PI * 2); c.fill();

    // wall block
    c.fillStyle = "#1c1017";
    c.strokeStyle = "#3d2430";
    c.lineWidth = 2;
    c.beginPath();
    c.roundRect(-52, -92, 96, 184, 8);
    c.fill(); c.stroke();

    // battlements
    for (let i = 0; i < 4; i++) {
      c.fillStyle = "#22131b";
      c.strokeStyle = "#3d2430";
      c.beginPath();
      c.roundRect(-52 + i * 26, -112, 18, 22, 3);
      c.fill(); c.stroke();
    }
    // arch
    c.fillStyle = "#08040a";
    c.beginPath();
    c.moveTo(-30, 88);
    c.lineTo(-30, 10);
    c.quadraticCurveTo(-30, -30, 0, -30);
    c.quadraticCurveTo(30, -30, 30, 10);
    c.lineTo(30, 88);
    c.closePath();
    c.fill();
    // portcullis bars
    c.strokeStyle = "#5a2a35";
    c.lineWidth = 3;
    for (let i = -2; i <= 2; i++) {
      c.beginPath(); c.moveTo(i * 11, 88); c.lineTo(i * 11, -14); c.stroke();
    }
    // blood banner
    c.fillStyle = "#e5383b";
    c.beginPath();
    c.moveTo(-14, -86); c.lineTo(14, -86); c.lineTo(14, -52); c.lineTo(0, -62); c.lineTo(-14, -52);
    c.closePath(); c.fill();
    // keep light
    c.fillStyle = "rgba(255,90,90,0.15)";
    c.beginPath(); c.roundRect(-40, -70, 76, 34, 6); c.fill();
    c.restore();
  }

  drawPadsStatic(c) {
    // 17 sockets, same layout as the core's pad table
    const cols = [3, 5, 3, 2, 2, 3, 5, 6, 8, 8, 9, 11, 12, 14, 12, 15, 17];
    const rows = [2, 3, 4, 6, 8, 8, 8, 5, 6, 8, 3, 1, 4, 5, 7, 7, 9];
    for (let i = 0; i < cols.length; i++) {
      const x = cols[i] * 64 + 32, y = rows[i] * 64 + 32;
      c.save();
      c.translate(x, y);
      c.fillStyle = "rgba(0,0,0,0.35)";
      c.beginPath(); c.arc(0, 3, 29, 0, Math.PI * 2); c.fill();
      c.fillStyle = "#180f1c";
      c.strokeStyle = "#3b2430";
      c.lineWidth = 2.5;
      c.beginPath(); c.arc(0, 0, 27, 0, Math.PI * 2); c.fill(); c.stroke();
      c.strokeStyle = "rgba(229,56,59,0.28)";
      c.lineWidth = 1.5;
      c.beginPath(); c.arc(0, 0, 21, 0, Math.PI * 2); c.stroke();
      // four rune notches
      c.strokeStyle = "rgba(229,56,59,0.45)";
      c.lineWidth = 2;
      for (let k = 0; k < 4; k++) {
        const a = k * Math.PI / 2 + Math.PI / 4;
        c.beginPath();
        c.moveTo(Math.cos(a) * 23, Math.sin(a) * 23);
        c.lineTo(Math.cos(a) * 27, Math.sin(a) * 27);
        c.stroke();
      }
      c.restore();
    }
  }

  /* ---------------------------------------------------------- events */

  processEvents(events, state) {
    for (const e of events) {
      const { k, x, y, x2, y2, a } = e;
      if (k === 1) { // single shot
        this.tracers.push({ x, y, x2, y2, t: 0, max: 0.09, kind: 1 });
      } else if (k === 2) { // mortar launch
        this.rings.push({ x, y, r: 4, to: 16, t: 0, max: 0.18, color: "rgba(255,190,120,0.5)", width: 2 });
      } else if (k === 3) { // boom
        this.rings.push({ x, y, r: 8, to: a, t: 0, max: 0.42, color: "rgba(255,150,80,0.85)", width: 5 });
        this.rings.push({ x, y, r: a * 0.35, to: a, t: 0, max: 0.55, color: "rgba(255,220,150,0.35)", width: 2 });
        this.burst(x, y, 16, "#ffb066", 150, 0.5);
        this.burst(x, y, 10, "#ff5a3c", 170, 0.45);
        this.shake = Math.min(10, this.shake + 3.4);
      } else if (k === 4) { // kill
        const col = ENEMY_INFO[state && state._ek] ? ENEMY_INFO[1].color : "#ff4d55";
        this.burst(x, y, e.b > 0.5 ? 26 : 8, "#ff4d55", e.b > 0.5 ? 230 : 130, 0.42);
        this.floats.push({ x, y: y - 10, text: `+${Math.round(a)}`, t: 0, max: 0.9, color: "#f2c14e", size: 14 });
        if (e.b > 0.5) {
          this.shake = Math.min(14, this.shake + 7);
          this.rings.push({ x, y, r: 10, to: 130, t: 0, max: 0.8, color: "rgba(255,80,90,0.7)", width: 6 });
        }
      } else if (k === 5) { // leak
        this.flash = 0.35;
        this.shake = Math.min(10, this.shake + 3);
        this.floats.push({ x: Math.min(x, 1180), y, text: `-${Math.round(a)} ♥`, t: 0, max: 1.1, color: "#ff6a6a", size: 16 });
      } else if (k === 6) { // zap
        this.zaps.push({ x, y, x2, y2, t: 0, max: 0.14 });
      } else if (k === 7) { // wave start
        this.bannerText = `Wave ${Math.round(a)}`;
      } else if (k === 8) { // wave clear
        this.floats.push({ x: 900, y: 300, text: `+${Math.round(e.b)} gold`, t: 0, max: 1.4, color: "#f2c14e", size: 20 });
      } else if (k === 9) { // frost pulse
        this.rings.push({ x, y, r: 12, to: a, t: 0, max: 0.4, color: "rgba(106,215,232,0.55)", width: 2 });
      } else if (k === 10) { // build
        this.rings.push({ x, y, r: 6, to: 46, t: 0, max: 0.35, color: "rgba(255,220,160,0.6)", width: 2 });
      } else if (k === 11) { // upgrade
        this.rings.push({ x, y, r: 10, to: 60, t: 0, max: 0.45, color: "rgba(242,193,78,0.8)", width: 3 });
        this.floats.push({ x, y: y - 30, text: `LV ${Math.round(a)}`, t: 0, max: 0.8, color: "#f2c14e", size: 13 });
      } else if (k === 12) { // sell
        this.floats.push({ x, y: y - 26, text: `+${Math.round(a)}`, t: 0, max: 0.9, color: "#f2c14e", size: 13 });
        this.rings.push({ x, y, r: 20, to: 8, t: 0, max: 0.3, color: "rgba(200,180,160,0.5)", width: 2 });
      }
    }
  }

  burst(x, y, n, color, speed, life) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = speed * (0.25 + Math.random() * 0.9);
      this.parts.push({
        x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - speed * 0.25,
        life: 0, max: life * (0.6 + Math.random() * 0.8),
        size: 1.4 + Math.random() * 2.8, color,
      });
    }
  }

  /* ---------------------------------------------------------- frame */

  draw(state, dt) {
    this.time += dt;
    const c = this.ctx;
    this.shake *= Math.pow(0.001, dt);
    this.flash = Math.max(0, this.flash - dt * 1.4);

    c.save();
    if (this.shake > 0.3) {
      c.translate(rand(-this.shake, this.shake), rand(-this.shake, this.shake));
    }
    c.drawImage(this.bg, 0, 0, W, H);
    c.restore();

    if (!state) return;
    this.drawRange(c, state);
    this.drawTowers(c, state);
    this.drawShells(c, state);
    this.drawEnemies(c, state);
    this.drawEffects(c, dt);
    this.drawBossBar(c, state);
    this.drawPrepHint(c, state);

    if (this.flash > 0) {
      c.fillStyle = `rgba(229,56,59,${this.flash * 0.5})`;
      c.fillRect(0, 0, W, H);
    }
  }

  drawRange(c, state) {
    const showPad = this.selPad >= 0 ? this.selPad : this.hoverPad;
    if (showPad >= 0 && showPad < state.pads.length) {
      const p = state.pads[showPad];
      const t = state.towers.find((t) => t.pad === showPad);
      const r = t ? RANGE[t.kind]?.[t.lv - 1] : 0;
      c.save();
      c.fillStyle = t ? "rgba(242,193,78,0.045)" : "rgba(255,255,255,0.05)";
      c.strokeStyle = t ? "rgba(242,193,78,0.5)" : "rgba(255,140,140,0.5)";
      c.lineWidth = 2;
      c.setLineDash([7, 7]);
      c.beginPath();
      c.arc(p.x, p.y, r || 27, 0, Math.PI * 2);
      c.fill(); c.stroke();
      c.setLineDash([]);
      if (!t) {
        c.strokeStyle = "rgba(255,220,220,0.9)";
        c.lineWidth = 2;
        c.beginPath(); c.arc(p.x, p.y, 32, 0, Math.PI * 2); c.stroke();
      }
      c.restore();
    }
    const selT = this.selPad >= 0 ? state.towers.find((t) => t.pad === this.selPad) : null;
    if (selT) {
      const r = RANGE[selT.kind]?.[selT.lv - 1] || 0;
      c.save();
      c.strokeStyle = "rgba(242,193,78,0.55)";
      c.fillStyle = "rgba(242,193,78,0.035)";
      c.setLineDash([7, 7]);
      c.lineWidth = 2;
      c.beginPath(); c.arc(selT.x, selT.y, r, 0, Math.PI * 2); c.fill(); c.stroke();
      c.setLineDash([]);
      c.restore();
    }
  }

  drawTowers(c, state) {
    for (const t of state.towers) {
      c.save();
      c.translate(t.x, t.y);
      // socket shadow
      c.fillStyle = "rgba(0,0,0,0.45)";
      c.beginPath(); c.ellipse(0, 14, 24, 9, 0, 0, Math.PI * 2); c.fill();

      // base
      const base = c.createRadialGradient(-8, -8, 4, 0, 0, 26);
      base.addColorStop(0, "#3a2434");
      base.addColorStop(1, "#1a101c");
      c.fillStyle = base;
      c.beginPath(); c.arc(0, 0, 23, 0, Math.PI * 2); c.fill();
      c.strokeStyle = "#4a2c38";
      c.lineWidth = 2;
      c.beginPath(); c.arc(0, 0, 23, 0, Math.PI * 2); c.stroke();

      if (t.kind === 1) {
        c.save();
        c.rotate(t.ang);
        // stock
        c.fillStyle = "#c9a886";
        c.beginPath(); c.roundRect(-12, -5, 28, 10, 4); c.fill();
        // bow arms
        c.strokeStyle = "#efe6d8";
        c.lineWidth = 3;
        c.beginPath(); c.moveTo(10, -17); c.quadraticCurveTo(24, 0, 10, 17); c.stroke();
        c.strokeStyle = "rgba(239,230,216,0.55)";
        c.lineWidth = 1.4;
        c.beginPath(); c.moveTo(10, -17); c.lineTo(6, 0); c.lineTo(10, 17); c.stroke();
        // bolt
        c.fillStyle = "#ffdede";
        c.beginPath(); c.moveTo(24, 0); c.lineTo(14, -4); c.lineTo(14, 4); c.closePath(); c.fill();
        c.restore();
      } else if (t.kind === 2) {
        c.save();
        c.rotate(t.ang);
        // carriage
        c.fillStyle = "#5a3a25";
        c.beginPath(); c.roundRect(-14, -10, 26, 20, 6); c.fill();
        // barrel
        c.fillStyle = "#d59a52";
        c.beginPath(); c.roundRect(0, -8, 26, 16, 7); c.fill();
        c.fillStyle = "#22120c";
        c.beginPath(); c.arc(26, 0, 7, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#f0b56b";
        c.beginPath(); c.arc(27, 0, 3.4, 0, Math.PI * 2); c.fill();
        c.restore();
      } else if (t.kind === 3) {
        const pulse = 0.55 + 0.45 * Math.sin(this.time * 3 + t.pad);
        c.shadowColor = "#6ad7e8";
        c.shadowBlur = 14 + pulse * 10;
        c.fillStyle = "#6ad7e8";
        const shards = t.lv + 1;
        for (let i = 0; i < shards; i++) {
          const a = -Math.PI / 2 + (i - (shards - 1) / 2) * 0.55;
          c.save();
          c.rotate(a);
          c.beginPath();
          c.moveTo(0, -26 - t.lv * 3);
          c.lineTo(7, -10);
          c.lineTo(0, 2);
          c.lineTo(-7, -10);
          c.closePath();
          c.fill();
          c.restore();
        }
        c.shadowBlur = 0;
        c.fillStyle = "rgba(210,250,255,0.75)";
        c.beginPath(); c.arc(0, -6, 5 + t.lv, 0, Math.PI * 2); c.fill();
      } else if (t.kind === 4) {
        // coil
        c.fillStyle = "#3d2a52";
        c.beginPath(); c.roundRect(-11, -6, 22, 20, 5); c.fill();
        c.strokeStyle = "#b07cff";
        c.lineWidth = 2.4;
        for (let i = 0; i < 3; i++) {
          c.beginPath();
          c.ellipse(0, -2 - i * 5, 10 - i * 1.5, 3.2, 0, 0, Math.PI * 2);
          c.stroke();
        }
        const glow = 0.6 + 0.4 * Math.sin(this.time * 7 + t.pad * 2);
        c.shadowColor = "#b07cff";
        c.shadowBlur = 16 * glow;
        c.fillStyle = "#e6d4ff";
        c.beginPath(); c.arc(0, -24, 6.5, 0, Math.PI * 2); c.fill();
        c.shadowBlur = 0;
      }

      // level pips
      for (let i = 0; i < 3; i++) {
        c.fillStyle = i < t.lv ? "#f2c14e" : "#2a1a2c";
        c.beginPath(); c.arc(-8 + i * 8, 20, 2.6, 0, Math.PI * 2); c.fill();
      }
      c.restore();
    }
  }

  drawEnemies(c, state) {
    for (const e of state.enemies) {
      const info = ENEMY_INFO[e.k] || ENEMY_INFO[1];
      const r = e.k === 5 ? 28 : e.k === 3 ? 18 : e.k === 2 ? 11 : 14;
      c.save();
      c.translate(e.x, e.y);

      // shadow
      c.fillStyle = "rgba(0,0,0,0.4)";
      c.beginPath(); c.ellipse(0, r * 0.62, r * 0.85, r * 0.34, 0, 0, Math.PI * 2); c.fill();

      const slowed = e.slow > 0.02;
      c.globalAlpha = e.k === 4 ? 0.82 : 1;

      if (e.k === 1) {
        c.fillStyle = "#a82a3a";
        c.beginPath();
        const n = 9;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + this.time * 2;
          const rr = i % 2 ? r * 0.72 : r;
          c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        c.closePath(); c.fill();
        c.fillStyle = "#e0505e";
        c.beginPath(); c.arc(-3, -3, r * 0.42, 0, Math.PI * 2); c.fill();
      } else if (e.k === 2) {
        c.fillStyle = "#ff9c4a";
        c.beginPath();
        c.moveTo(0, -r * 1.25); c.lineTo(r * 0.85, r * 0.8); c.lineTo(0, r * 0.42); c.lineTo(-r * 0.85, r * 0.8);
        c.closePath(); c.fill();
        c.fillStyle = "#ffe0b0";
        c.beginPath(); c.arc(0, -r * 0.2, r * 0.3, 0, Math.PI * 2); c.fill();
      } else if (e.k === 3) {
        c.fillStyle = "#7c3a4a";
        c.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2 + Math.PI / 6;
          c.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        c.closePath(); c.fill();
        c.strokeStyle = "#c07a8a"; c.lineWidth = 3; c.stroke();
        c.fillStyle = "#3a1a24";
        c.beginPath(); c.arc(0, 0, r * 0.44, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#ffb3a0";
        c.beginPath(); c.arc(-5, -1, 2.4, 0, Math.PI * 2); c.arc(5, -1, 2.4, 0, Math.PI * 2); c.fill();
      } else if (e.k === 4) {
        const wob = Math.sin(this.time * 5 + e.id) * 3;
        c.shadowColor = "#b07cff"; c.shadowBlur = 12;
        c.fillStyle = "#b58cff";
        c.beginPath();
        c.arc(0, 0, r * 0.8, Math.PI, 0);
        c.quadraticCurveTo(r * 0.75, r, wob, r * 1.1);
        c.quadraticCurveTo(-r * 0.75, r, -r * 0.8, 0);
        c.closePath(); c.fill();
        c.shadowBlur = 0;
        c.fillStyle = "#2a1440";
        c.beginPath(); c.arc(-4, -2, 2.6, 0, Math.PI * 2); c.arc(5, -2, 2.6, 0, Math.PI * 2); c.fill();
      } else {
        // boss
        c.shadowColor = "#ff3355"; c.shadowBlur = 24;
        c.fillStyle = "#8f1522";
        c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.fill();
        c.shadowBlur = 0;
        c.strokeStyle = "#ff5d5d"; c.lineWidth = 3;
        c.beginPath(); c.arc(0, 0, r, 0, Math.PI * 2); c.stroke();
        // horns
        c.fillStyle = "#e8d8c8";
        c.beginPath(); c.moveTo(-r * 0.8, -r * 0.5); c.lineTo(-r * 1.35, -r * 1.25); c.lineTo(-r * 0.35, -r * 0.9); c.closePath(); c.fill();
        c.beginPath(); c.moveTo(r * 0.8, -r * 0.5); c.lineTo(r * 1.35, -r * 1.25); c.lineTo(r * 0.35, -r * 0.9); c.closePath(); c.fill();
        // crown
        c.fillStyle = "#f2c14e";
        c.beginPath();
        c.moveTo(-14, -r * 0.86);
        c.lineTo(-9, -r * 1.22); c.lineTo(-3, -r * 0.95); c.lineTo(0, -r * 1.3);
        c.lineTo(3, -r * 0.95); c.lineTo(9, -r * 1.22); c.lineTo(14, -r * 0.86);
        c.closePath(); c.fill();
        // eyes
        c.fillStyle = "#ffe9a8";
        c.beginPath(); c.ellipse(-8, -3, 4.4, 2.8, 0, 0, Math.PI * 2); c.ellipse(8, -3, 4.4, 2.8, 0, 0, Math.PI * 2); c.fill();
        c.fillStyle = "#2a0006";
        c.beginPath(); c.arc(-8, -3, 1.5, 0, Math.PI * 2); c.arc(8, -3, 1.5, 0, Math.PI * 2); c.fill();
      }

      if (slowed) {
        c.strokeStyle = "rgba(106,215,232,0.9)";
        c.lineWidth = 2;
        c.beginPath(); c.arc(0, 0, r + 4, 0, Math.PI * 2); c.stroke();
      }

      c.globalAlpha = 1;

      // hp bar
      if (e.hp < e.mhp) {
        const bw = e.k === 5 ? 60 : 26;
        const bh = e.k === 5 ? 6 : 4;
        const p = clamp(e.hp / e.mhp, 0, 1);
        const yy = -r - (e.k === 5 ? 20 : 12);
        c.fillStyle = "rgba(0,0,0,0.65)";
        c.fillRect(-bw / 2 - 1, yy - 1, bw + 2, bh + 2);
        c.fillStyle = p > 0.55 ? "#78d66a" : p > 0.28 ? "#f2c14e" : "#e5383b";
        c.fillRect(-bw / 2, yy, bw * p, bh);
      }
      c.restore();
    }
  }

  drawShells(c, state) {
    for (const s of state.shells) {
      const p = clamp(s.t / s.dur, 0, 1);
      const x = s.x + (s.tx - s.x) * p;
      const y = s.y + (s.ty - s.y) * p;
      const lift = Math.sin(p * Math.PI) * 90;
      // target marker
      c.save();
      c.strokeStyle = `rgba(255,150,90,${0.55 * (0.4 + p * 0.6)})`;
      c.lineWidth = 2;
      c.beginPath(); c.arc(s.tx, s.ty, s.r * (1 - p * 0.35), 0, Math.PI * 2); c.stroke();
      // bomb
      c.shadowColor = "#ffb066"; c.shadowBlur = 14;
      c.fillStyle = "#ffd07a";
      c.beginPath(); c.arc(x, y - lift, 6, 0, Math.PI * 2); c.fill();
      c.restore();
    }
  }

  drawEffects(c, dt) {
    // tracers
    for (const t of this.tracers) t.t += dt;
    this.tracers = this.tracers.filter((t) => t.t < t.max);
    for (const t of this.tracers) {
      const a = 1 - t.t / t.max;
      c.save();
      c.strokeStyle = `rgba(255,236,200,${a * 0.9})`;
      c.lineWidth = 2;
      c.beginPath(); c.moveTo(t.x, t.y); c.lineTo(t.x2, t.y2); c.stroke();
      c.fillStyle = `rgba(255,240,220,${a})`;
      c.beginPath(); c.arc(t.x2, t.y2, 3, 0, Math.PI * 2); c.fill();
      c.restore();
    }

    // zaps
    for (const z of this.zaps) z.t += dt;
    this.zaps = this.zaps.filter((z) => z.t < z.max);
    for (const z of this.zaps) {
      const a = 1 - z.t / z.max;
      c.save();
      c.strokeStyle = `rgba(210,180,255,${a})`;
      c.shadowColor = "#b07cff"; c.shadowBlur = 12;
      c.lineWidth = 2.6;
      c.beginPath();
      c.moveTo(z.x, z.y);
      const segs = 4;
      for (let i = 1; i < segs; i++) {
        const p = i / segs;
        c.lineTo(z.x + (z.x2 - z.x) * p + rand(-9, 9), z.y + (z.y2 - z.y) * p + rand(-9, 9));
      }
      c.lineTo(z.x2, z.y2);
      c.stroke();
      c.restore();
    }

    // rings
    for (const r of this.rings) r.t += dt;
    this.rings = this.rings.filter((r) => r.t < r.max);
    for (const r of this.rings) {
      const p = r.t / r.max;
      const rad = r.r + (r.to - r.r) * (1 - Math.pow(1 - p, 2));
      c.save();
      c.strokeStyle = r.color;
      c.globalAlpha = 1 - p * p;
      c.lineWidth = r.width;
      c.beginPath(); c.arc(r.x, r.y, rad, 0, Math.PI * 2); c.stroke();
      c.restore();
    }

    // particles
    for (const p of this.parts) {
      p.life += dt;
      p.vy += 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vx *= 1 - 1.8 * dt;
    }
    this.parts = this.parts.filter((p) => p.life < p.max);
    for (const p of this.parts) {
      const a = clamp(1 - p.life / p.max, 0, 1);
      c.fillStyle = p.color;
      c.globalAlpha = a;
      c.beginPath(); c.arc(p.x, p.y, p.size * (0.4 + a * 0.6), 0, Math.PI * 2); c.fill();
    }
    c.globalAlpha = 1;

    // floating text
    for (const f of this.floats) { f.t += dt; f.y -= 26 * dt; }
    this.floats = this.floats.filter((f) => f.t < f.max);
    c.save();
    c.textAlign = "center";
    for (const f of this.floats) {
      const a = clamp(1 - Math.pow(f.t / f.max, 3), 0, 1);
      c.globalAlpha = a;
      c.font = `700 ${f.size}px ui-monospace, SFMono-Regular, Menlo, monospace`;
      c.fillStyle = "rgba(0,0,0,0.7)";
      c.fillText(f.text, f.x + 1.5, f.y + 1.5);
      c.fillStyle = f.color;
      c.fillText(f.text, f.x, f.y);
    }
    c.restore();
    c.textAlign = "left";
  }

  drawBossBar(c, state) {
    const boss = state.enemies.find((e) => e.boss);
    if (!boss) return;
    const p = clamp(boss.hp / boss.mhp, 0, 1);
    const bw = 420, bh = 14;
    const x = (W - bw) / 2, y = 22;
    c.save();
    c.fillStyle = "rgba(8,4,10,0.82)";
    c.beginPath(); c.roundRect(x - 10, y - 22, bw + 20, bh + 42, 10); c.fill();
    c.font = "700 13px ui-sans-serif, system-ui, sans-serif";
    c.textAlign = "center";
    c.fillStyle = "#ffd7d7";
    const waveIdx = Math.floor(state.wave / 10);
    c.fillText(`${(BOSS_NAMES[clamp(waveIdx, 1, 3)] || "Tyrant").toUpperCase()}`, W / 2, y - 4);
    c.textAlign = "left";
    c.fillStyle = "rgba(255,255,255,0.12)";
    c.fillRect(x, y, bw, bh);
    const g = c.createLinearGradient(x, 0, x + bw, 0);
    g.addColorStop(0, "#ff3355"); g.addColorStop(1, "#ff8a5c");
    c.fillStyle = g;
    c.fillRect(x, y, bw * p, bh);
    c.strokeStyle = "rgba(255,180,180,0.5)";
    c.lineWidth = 1.5;
    c.strokeRect(x + 0.5, y + 0.5, bw - 1, bh - 1);
    c.restore();
    c.textAlign = "left";
  }

  drawPrepHint(c, state) {
    if (state.phase !== 0) return;
    const secs = Math.max(0, Math.ceil(state.prep));
    c.save();
    c.globalAlpha = 0.85;
    c.font = "600 15px ui-monospace, SFMono-Regular, Menlo, monospace";
    c.fillStyle = "#f2c14e";
    c.textAlign = "center";
    c.fillText(`Next wave in ${secs}s — press Enter to send now`, W / 2, H - 20);
    c.restore();
    c.textAlign = "left";
  }
}

// Tower ranges by kind and level (mirrors the core's stat table; used only
// to paint the range circle).
export const RANGE = {
  1: [152, 172, 196],
  2: [216, 240, 268],
  3: [120, 140, 162],
  4: [140, 162, 184],
};
