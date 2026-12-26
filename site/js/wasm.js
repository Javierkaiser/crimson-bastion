// Thin bridge to the Blood-compiled WebAssembly core (dist/app.wasm).
// The module has no imports; state travels in and out as JSON.

export async function loadCore(url = "app.wasm") {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Could not load ${url} (${res.status})`);
  const bytes = await res.arrayBuffer();
  const { instance } = await WebAssembly.instantiate(bytes, {});
  const ex = instance.exports;
  if (ex.__wasm_call_ctors) ex.__wasm_call_ctors();

  const IN_CAP = 1 << 21;   // 2 MB input
  const OUT_CAP = 1 << 22;  // 4 MB output
  const enc = new TextEncoder();
  const dec = new TextDecoder();
  let inPtr = 0, outPtr = 0;

  function buffers() {
    if (!inPtr) {
      inPtr = ex.blood_alloc(IN_CAP, 16) >>> 0;
      outPtr = ex.blood_alloc(OUT_CAP, 16) >>> 0;
      if (!inPtr || !outPtr) throw new Error("Out of memory in the module");
    }
  }

  function call(fn, text) {
    buffers();
    const buf = enc.encode(text);
    if (buf.length > IN_CAP) throw new Error("Input exceeds the module buffer");
    new Uint8Array(ex.memory.buffer, inPtr, buf.length).set(buf);
    const n = ex[fn](inPtr, buf.length, outPtr, OUT_CAP);
    if (n === -1) throw new Error("Output exceeds the module buffer");
    if (n === -2) throw new Error("Input is not valid UTF-8");
    if (n === -3) throw new Error("The core rejected the request JSON");
    if (n < 0) throw new Error(`${fn} returned ${n}`);
    return dec.decode(new Uint8Array(ex.memory.buffer, outPtr, n));
  }

  return {
    newGame(seed = 1) {
      return call("cb_new", String(seed | 0));
    },
    // stateRaw: the exact JSON string returned by the previous call.
    // dt: seconds. actions: array of {a, p, k}.
    step(stateRaw, dt, actions = []) {
      const req = `{"s":${stateRaw},"dt":${dt},"a":${JSON.stringify(actions)}}`;
      return call("cb_step", req);
    },
  };
}
