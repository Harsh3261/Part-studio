import Module from './manifold.js';
import { build, interfere } from './kernel.js';

let W = null;
const ready = (async () => {
  const b64 = self.__WASM_B64;
  if (b64) { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); W = await Module({ wasmBinary: u, locateFile: f => f }); }
  else W = await Module({ locateFile: f => new URL(f, import.meta.url).href });
  W.setup();
})();

self.onmessage = async (e) => {
  const { id, doc, opts } = e.data;
  try {
    await ready;
    const t0 = performance.now();
    if (e.data.kind === 'interfere') { self.postMessage({ id, pairs: interfere(W, e.data.items) }); return; }
    const out = build(W, doc, opts);
    out.ms = Math.round(performance.now() - t0);
    const transfer = [];
    if (out.mesh) transfer.push(out.mesh.pos.buffer, out.mesh.tri.buffer);
    if (out.ghost) transfer.push(out.ghost.pos.buffer, out.ghost.tri.buffer);
    self.postMessage({ id, out }, transfer);
  } catch (err) {
    self.postMessage({ id, fatal: String(err && err.message || err) });
  }
};
