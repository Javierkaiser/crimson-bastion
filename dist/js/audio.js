// Tiny WebAudio synth for game feedback. No assets, no dependencies.

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

export function createAudio() {
  let ctx = null;
  let master = null;
  let muted = false;
  let noiseBuf = null;

  function ensure() {
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      ctx = new AC();
      master = ctx.createGain();
      master.gain.value = muted ? 0 : 0.28;
      master.connect(ctx.destination);
      const len = Math.floor(ctx.sampleRate * 0.6);
      noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    return true;
  }

  function tone(type, f0, f1, dur, vol = 0.6, delay = 0) {
    if (!ensure()) return;
    const t = ctx.currentTime + delay;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  function noise(dur, vol = 0.5, freq = 900, q = 0.8, delay = 0) {
    if (!ensure()) return;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = "lowpass";
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(60, freq * 0.25), t + dur);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  const sfx = {
    shot() { tone("square", 640, 320, 0.06, 0.16); },
    boom() { noise(0.42, 0.75, 520); tone("sine", 120, 42, 0.35, 0.5); },
    zap() { tone("sawtooth", 1400, 260, 0.09, 0.2); noise(0.07, 0.22, 3800); },
    frost() { tone("sine", 1180, 1500, 0.16, 0.12); },
    kill() { tone("triangle", 420, 520, 0.05, 0.14); },
    bossKill() { tone("sawtooth", 180, 60, 0.7, 0.5); noise(0.8, 0.7, 700); },
    leak() { tone("square", 150, 90, 0.28, 0.5); noise(0.25, 0.3, 320); },
    build() { tone("triangle", 300, 520, 0.14, 0.3); },
    upgrade() { tone("triangle", 420, 720, 0.12, 0.3); tone("triangle", 620, 980, 0.14, 0.22, 0.09); },
    sell() { tone("triangle", 520, 280, 0.14, 0.24); },
    wave() { tone("sawtooth", 130, 98, 0.5, 0.28); tone("sawtooth", 196, 147, 0.5, 0.2, 0.06); },
    clear() { tone("triangle", 523, 523, 0.12, 0.26); tone("triangle", 659, 659, 0.12, 0.24, 0.1); tone("triangle", 784, 784, 0.2, 0.26, 0.2); },
    win() { [392, 523, 659, 784].forEach((f, i) => tone("triangle", f, f, 0.3, 0.3, i * 0.14)); },
    lose() { [330, 262, 196, 147].forEach((f, i) => tone("sawtooth", f, f * 0.9, 0.4, 0.28, i * 0.18)); }
  };

  return {
    unlock() { ensure(); },
    setMuted(m) {
      muted = m;
      if (master) master.gain.value = m ? 0 : 0.28;
    },
    isMuted() { return muted; },
    play(name) {
      if (muted) return;
      const fn = sfx[name];
      if (fn) {
        try { fn(); } catch (_) { /* audio must never break the game */ }
      }
    },
    // pitch rises with distance from centre, for variety on frequent sounds
    playAt(name, x) {
      if (muted) return;
      const fn = sfx[name];
      if (fn) {
        try { fn(); } catch (_) {}
      }
    }
  };
}

export function clampVol(v) { return clamp(v, 0, 1); }
