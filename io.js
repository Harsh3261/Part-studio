// File formats: STL (read/write), 3MF, ZIP (store), DXF (read), downloads, base64.

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
const enc = new TextEncoder();

export function zip(files) { // files: [{name, data: Uint8Array|string}]
  const parts = [], central = []; let off = 0;
  for (const f of files) {
    const name = enc.encode(f.name), data = typeof f.data === 'string' ? enc.encode(f.data) : f.data, crc = crc32(data);
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, 0, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, data.length, true); h.setUint16(26, name.length, true);
    parts.push(new Uint8Array(h.buffer), name, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, data.length, true); c.setUint16(28, name.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), name);
    off += 30 + name.length + data.length;
  }
  const csize = central.reduce((s, a) => s + a.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, csize, true); e.setUint32(16, off, true);
  return new Blob([...parts, ...central, new Uint8Array(e.buffer)], { type: 'application/zip' });
}

// objects: [{name, pos: Float32Array (indexed verts), tri: Uint32Array, matrix?: number[16] column-major}]
function tx(m, x, y, z) { return m ? [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]] : [x, y, z]; }

export function stl(objects) {
  const nTri = objects.reduce((s, o) => s + (o.tri ? o.tri.length / 3 : o.pos.length / 9), 0);
  const buf = new ArrayBuffer(84 + nTri * 50), dv = new DataView(buf);
  const head = enc.encode('Part Studio binary STL, units mm'); new Uint8Array(buf, 0, head.length).set(head);
  dv.setUint32(80, nTri, true); let o = 84;
  for (const ob of objects) {
    const P = ob.pos, T = ob.tri, n = T ? T.length / 3 : P.length / 9;
    for (let i = 0; i < n; i++) {
      const v = [0, 1, 2].map(k => { const id = T ? T[3 * i + k] : 3 * i + k; return tx(ob.matrix, P[3 * id], P[3 * id + 1], P[3 * id + 2]); });
      const ux = v[1][0] - v[0][0], uy = v[1][1] - v[0][1], uz = v[1][2] - v[0][2], wx = v[2][0] - v[0][0], wy = v[2][1] - v[0][1], wz = v[2][2] - v[0][2];
      let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const l = Math.hypot(nx, ny, nz) || 1;
      dv.setFloat32(o, nx / l, true); dv.setFloat32(o + 4, ny / l, true); dv.setFloat32(o + 8, nz / l, true); o += 12;
      for (const p of v) { dv.setFloat32(o, p[0], true); dv.setFloat32(o + 4, p[1], true); dv.setFloat32(o + 8, p[2], true); o += 12; }
      o += 2;
    }
  }
  return new Uint8Array(buf);
}

export function threeMF(objects) {
  const xe = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));
  let res = '', build = '';
  objects.forEach((ob, k) => {
    const P = ob.pos, T = ob.tri; const id = k + 1; const nv = P.length / 3;
    const vs = new Array(nv); for (let i = 0; i < nv; i++) { const p = tx(ob.matrix, P[3 * i], P[3 * i + 1], P[3 * i + 2]); vs[i] = `<vertex x="${+p[0].toFixed(5)}" y="${+p[1].toFixed(5)}" z="${+p[2].toFixed(5)}"/>`; }
    const ts = []; const nt = T ? T.length / 3 : nv / 3; for (let i = 0; i < nt; i++) ts.push(T ? `<triangle v1="${T[3 * i]}" v2="${T[3 * i + 1]}" v3="${T[3 * i + 2]}"/>` : `<triangle v1="${3 * i}" v2="${3 * i + 1}" v3="${3 * i + 2}"/>`);
    res += `<object id="${id}" type="model" name="${xe(ob.name)}"><mesh><vertices>${vs.join('')}</vertices><triangles>${ts.join('')}</triangles></mesh></object>`;
    build += `<item objectid="${id}"/>`;
  });
  const model = `<?xml version="1.0" encoding="UTF-8"?><model unit="millimeter" xml:lang="en-US" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02"><metadata name="Application">Part Studio</metadata><resources>${res}</resources><build>${build}</build></model>`;
  return zip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>' },
    { name: '_rels/.rels', data: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>' },
    { name: '3D/3dmodel.model', data: model }
  ]);
}

export function readSTL(buf) { // -> Float32Array triangle soup
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    if (84 + n * 50 === buf.byteLength) {
      const out = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) for (let k = 0; k < 9; k++) out[9 * i + k] = dv.getFloat32(84 + i * 50 + 12 + k * 4, true);
      return out;
    }
  }
  const txt = new TextDecoder().decode(buf); const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g; const v = []; let m;
  while ((m = re.exec(txt))) v.push(+m[1], +m[2], +m[3]);
  if (!v.length || v.length % 9) throw new Error('Not a readable STL file');
  return new Float32Array(v);
}

// DXF -> closed loops (mm). Supports LINE, ARC, CIRCLE, LWPOLYLINE (with bulges), POLYLINE/VERTEX, ELLIPSE (full), SPLINE (control polygon).
export function readDXF(text) {
  const L = text.split(/\r?\n/); const pairs = [];
  for (let i = 0; i + 1 < L.length; i += 2) pairs.push([parseInt(L[i].trim(), 10), L[i + 1].trim()]);
  let units = 4; for (let i = 0; i < pairs.length - 1; i++) if (pairs[i][1] === '$INSUNITS') { units = parseInt(pairs[i + 1][1], 10); break; }
  const k = { 1: 25.4, 2: 304.8, 4: 1, 5: 10, 6: 1000 }[units] || 1;
  let i = pairs.findIndex(p => p[0] === 2 && p[1] === 'ENTITIES'); if (i < 0) i = 0;
  const ents = []; let cur = null;
  for (; i < pairs.length; i++) {
    const [c, v] = pairs[i];
    if (c === 0) { if (v === 'ENDSEC') break; cur = { type: v, d: [] }; ents.push(cur); continue; }
    if (cur) cur.d.push([c, v]);
  }
  const segs = [], loops = []; const arcPts = (cx, cy, r, a1, a2) => { let da = a2 - a1; while (da <= 0) da += 360; const n = Math.max(4, Math.ceil(da / 5)); const p = []; for (let j = 0; j <= n; j++) { const a = (a1 + da * j / n) * Math.PI / 180; p.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); } return p; };
  const bulgePts = (p, q, b) => {
    if (!b) return [p, q];
    const th = 4 * Math.atan(b), dx = q[0] - p[0], dy = q[1] - p[1], ch = Math.hypot(dx, dy); const r = ch / (2 * Math.sin(th / 2));
    const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, h = r * Math.cos(th / 2); const nx = -dy / ch, ny = dx / ch;
    const cx = mx + nx * h, cy = my + ny * h; const a1 = Math.atan2(p[1] - cy, p[0] - cx); const n = Math.max(3, Math.ceil(Math.abs(th) / (Math.PI / 36))); const out = [];
    for (let j = 0; j <= n; j++) { const a = a1 + th * j / n; out.push([cx + Math.abs(r) * Math.cos(a), cy + Math.abs(r) * Math.sin(a)]); }
    return out;
  };
  const g = (e, c) => { const f = e.d.find(p => p[0] === c); return f ? parseFloat(f[1]) : 0; };
  for (let j = 0; j < ents.length; j++) {
    const e = ents[j];
    if (e.type === 'LINE') segs.push([[g(e, 10), g(e, 20)], [g(e, 11), g(e, 21)]]);
    else if (e.type === 'CIRCLE') { const p = arcPts(g(e, 10), g(e, 20), g(e, 40), 0, 360); p.pop(); loops.push(p); }
    else if (e.type === 'ARC') segs.push(arcPts(g(e, 10), g(e, 20), g(e, 40), g(e, 50), g(e, 51)));
    else if (e.type === 'ELLIPSE') {
      const cx = g(e, 10), cy = g(e, 20), mx = g(e, 11), my = g(e, 21), ra = g(e, 40) || 1; const p = [];
      for (let t = 0; t < 72; t++) { const a = t / 72 * 2 * Math.PI; p.push([cx + mx * Math.cos(a) - my * ra * Math.sin(a), cy + my * Math.cos(a) + mx * ra * Math.sin(a)]); }
      loops.push(p);
    } else if (e.type === 'LWPOLYLINE') {
      const vs = []; let flags = 0;
      for (const [c, v] of e.d) { if (c === 70) flags = parseInt(v, 10); if (c === 10) vs.push([parseFloat(v), 0, 0]); if (c === 20 && vs.length) vs[vs.length - 1][1] = parseFloat(v); if (c === 42 && vs.length) vs[vs.length - 1][2] = parseFloat(v); }
      const closed = flags & 1; const pts = [];
      for (let a = 0; a < vs.length - (closed ? 0 : 1); a++) { const p = vs[a], q = vs[(a + 1) % vs.length]; const s = bulgePts([p[0], p[1]], [q[0], q[1]], p[2]); if (pts.length) s.shift(); pts.push(...s); }
      if (closed) { pts.pop(); loops.push(pts); } else segs.push(pts);
    } else if (e.type === 'POLYLINE') {
      const flags = g(e, 70); const vs = [];
      while (j + 1 < ents.length && ents[j + 1].type === 'VERTEX') { j++; vs.push([g(ents[j], 10), g(ents[j], 20), g(ents[j], 42)]); }
      const pts = []; const closed = flags & 1;
      for (let a = 0; a < vs.length - (closed ? 0 : 1); a++) { const p = vs[a], q = vs[(a + 1) % vs.length]; const s = bulgePts([p[0], p[1]], [q[0], q[1]], p[2]); if (pts.length) s.shift(); pts.push(...s); }
      if (closed) { pts.pop(); loops.push(pts); } else segs.push(pts);
    } else if (e.type === 'SPLINE') {
      const pts = []; for (const [c, v] of e.d) { if (c === 10) pts.push([parseFloat(v), 0]); if (c === 20 && pts.length) pts[pts.length - 1][1] = parseFloat(v); }
      if (pts.length > 1) segs.push(pts);
    }
  }
  // chain open segments into loops
  const tol = 1e-3 * Math.max(1, ...segs.flat().map(p => Math.abs(p[0]) + Math.abs(p[1])).slice(0, 50));
  const same = (a, b) => Math.abs(a[0] - b[0]) < tol && Math.abs(a[1] - b[1]) < tol;
  const pool = segs.map(s => s.slice()); let open = 0;
  while (pool.length) {
    let chain = pool.shift(); let grew = true;
    while (grew && !same(chain[0], chain[chain.length - 1])) {
      grew = false;
      for (let a = 0; a < pool.length; a++) {
        const s = pool[a]; const end = chain[chain.length - 1];
        if (same(end, s[0])) chain = chain.concat(s.slice(1));
        else if (same(end, s[s.length - 1])) chain = chain.concat(s.slice().reverse().slice(1));
        else if (same(chain[0], s[s.length - 1])) chain = s.slice(0, -1).concat(chain);
        else if (same(chain[0], s[0])) chain = s.slice().reverse().slice(0, -1).concat(chain);
        else continue;
        pool.splice(a, 1); grew = true; break;
      }
    }
    if (chain.length > 3 && same(chain[0], chain[chain.length - 1])) { chain.pop(); loops.push(chain); } else open++;
  }
  const out = loops.map(l => l.map(p => [p[0] * k, p[1] * k]));
  return { loops: out, open, units: k };
}

export const b64 = {
  enc(u8) { let s = ''; const C = 0x8000; for (let i = 0; i < u8.length; i += C) s += String.fromCharCode.apply(null, u8.subarray(i, i + C)); return btoa(s); },
  dec(s) { const b = atob(s); const u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }
};

const ALLOWED = 'gif png jpg jpeg webp mp4 webm mov txt json md docx pptx epub csv ttf html svg pdf xlsx zip fig'.split(' ');
// Save a file. Inside Claude the page uses the downloads capability (STL/3MF go inside a .zip there); elsewhere a normal download.
export async function saveFile(name, data, toast) {
  const blob = data instanceof Blob ? data : new Blob([data]);
  const host = window.claude && typeof window.claude.use === 'function';
  if (host) {
    let dl = null; try { dl = await window.claude.use('downloads'); } catch (e) { }
    if (dl) {
      let fname = name, payload = blob; const ext = name.split('.').pop().toLowerCase();
      if (!ALLOWED.includes(ext)) { fname = name + '.zip'; payload = zip([{ name, data: new Uint8Array(await blob.arrayBuffer()) }]); toast && toast('Saved inside a .zip — unzip it, then open the file in your slicer'); }
      try { await dl.save({ filename: fname, data: payload }); return true; }
      catch (e) { if (e && e.code === 'declined') return false; if (e && e.code === 'host_unavailable') { toast && toast('This app cannot save files here. Open the page in a browser to save.'); return false; } }
    }
  }
  const url = URL.createObjectURL(blob); const a = document.createElement('a'); a.href = url; a.download = name;
  document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(url), 4000); return true;
}

// Single-page PDF holding a JPEG of the sheet at its real size.
export function pdfFromJpeg(jpeg, wmm, hmm, pxW, pxH) {
  const W = (wmm * 72 / 25.4).toFixed(2), H = (hmm * 72 / 25.4).toFixed(2); const parts = []; const offs = []; let len = 0;
  const push = s => { const b = typeof s === 'string' ? enc.encode(s) : s; parts.push(b); len += b.length; };
  const obj = (n, body) => { offs[n] = len; push(`${n} 0 obj\n`); if (Array.isArray(body)) body.forEach(push); else push(body); push('\nendobj\n'); };
  push('%PDF-1.4\n%\xE2\xE3\xCF\xD3\n');
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, '<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
  obj(3, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${W} ${H}] /Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>`);
  obj(4, [`<< /Type /XObject /Subtype /Image /Width ${pxW} /Height ${pxH} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, '\nendstream']);
  const cs = `q ${W} 0 0 ${H} 0 0 cm /Im0 Do Q`; obj(5, `<< /Length ${cs.length} >>\nstream\n${cs}\nendstream`);
  const xref = len; push(`xref\n0 6\n0000000000 65535 f \n${[1, 2, 3, 4, 5].map(n => String(offs[n]).padStart(10, '0') + ' 00000 n \n').join('')}trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF`);
  return new Blob(parts, { type: 'application/pdf' });
}
