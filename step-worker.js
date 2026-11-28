if (typeof occtimportjs === 'undefined') importScripts('occt-import-js.js');
let ready = null;
onmessage = async (ev) => {
  try {
    if (!ready) { let opts = { locateFile: p => p }; if (self.__OCCT_B64) { const b = atob(self.__OCCT_B64); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); opts.wasmBinary = u; } ready = occtimportjs(opts); }
    const occt = await ready;
    const r = occt.ReadFile(ev.data.format, new Uint8Array(ev.data.buffer), { linearUnit: 'millimeter', linearDeflectionType: 'bounding_box_ratio', linearDeflection: 0.001, angularDeflection: 0.3 });
    if (!r.success) { postMessage({ error: 'The file could not be read. Check that it is a valid STEP or IGES file.' }); return; }
    const parts = r.meshes.map(m => {
      const P = m.attributes.position.array, I = m.index.array;
      const soup = new Float32Array(I.length * 3);
      for (let i = 0; i < I.length; i++) { soup[3 * i] = P[3 * I[i]]; soup[3 * i + 1] = P[3 * I[i] + 1]; soup[3 * i + 2] = P[3 * I[i] + 2]; }
      return { name: m.name || '', soup, color: m.color || null };
    });
    postMessage({ parts }, parts.map(p => p.soup.buffer));
  } catch (e) { postMessage({ error: String(e && e.message || e) }); }
};
