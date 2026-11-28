// 2D drawings: third-angle orthographic views with visible edges and silhouettes, overall dimensions, title block, BOM table.
import * as THREE from 'three';

export const SHEETS = { 'ANSI-A': [279.4, 215.9, 'ANSI A (11 × 8.5 in)'], 'ANSI-B': [431.8, 279.4, 'ANSI B (17 × 11 in)'], A4: [297, 210, 'A4'], A3: [420, 297, 'A3'] };
const SCALES = [10, 5, 4, 2, 1, 0.5, 0.25, 0.2, 0.1, 0.05];
export const scaleLabel = s => s >= 1 ? `${s}:1` : `1:${+(1 / s).toFixed(2)}`;

// Weld vertices, find edges, keep sharp ones and the face normals needed for silhouettes.
export function edgeData(pos, tri) {
  const map = new Map(), P = [], id = new Uint32Array(pos.length / 3);
  for (let i = 0; i < pos.length / 3; i++) { const k = Math.round(pos[3 * i] * 1e3) + ',' + Math.round(pos[3 * i + 1] * 1e3) + ',' + Math.round(pos[3 * i + 2] * 1e3); let v = map.get(k); if (v === undefined) { v = P.length / 3; map.set(k, v); P.push(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); } id[i] = v; }
  const T = tri || Uint32Array.from({ length: pos.length / 3 }, (_, i) => i);
  const nt = T.length / 3, N = new Float32Array(nt * 3);
  for (let t = 0; t < nt; t++) {
    const a = id[T[3 * t]], b = id[T[3 * t + 1]], c = id[T[3 * t + 2]];
    const ux = P[3 * b] - P[3 * a], uy = P[3 * b + 1] - P[3 * a + 1], uz = P[3 * b + 2] - P[3 * a + 2], vx = P[3 * c] - P[3 * a], vy = P[3 * c + 1] - P[3 * a + 1], vz = P[3 * c + 2] - P[3 * a + 2];
    let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx; const l = Math.hypot(nx, ny, nz) || 1; N[3 * t] = nx / l; N[3 * t + 1] = ny / l; N[3 * t + 2] = nz / l;
  }
  const E = new Map();
  for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) {
    const a = id[T[3 * t + k]], b = id[T[3 * t + (k + 1) % 3]]; if (a === b) continue; const key = a < b ? a * 4294967 + b : b * 4294967 + a;
    const e = E.get(key); if (e) e.push(t); else E.set(key, [a < b ? a : b, a < b ? b : a, t]);
  }
  const sharp = [], cand = []; const cos = Math.cos(25 * Math.PI / 180);
  for (const e of E.values()) {
    const [a, b, t1, t2] = e;
    if (t2 === undefined) { sharp.push(a, b); continue; }
    const d = N[3 * t1] * N[3 * t2] + N[3 * t1 + 1] * N[3 * t2 + 1] + N[3 * t1 + 2] * N[3 * t2 + 2];
    if (d < cos) sharp.push(a, b); else cand.push(a, b, t1, t2);
  }
  const tv = new Uint32Array(nt * 3); for (let t = 0; t < nt; t++) for (let k = 0; k < 3; k++) tv[3 * t + k] = id[T[3 * t + k]];
  return { P: new Float32Array(P), N, sharp: new Uint32Array(sharp), cand: new Uint32Array(cand), tv };
}

function lineGeo(ed, dirLocal) {
  const segs = [];
  const add = (a, b) => segs.push(ed.P[3 * a], ed.P[3 * a + 1], ed.P[3 * a + 2], ed.P[3 * b], ed.P[3 * b + 1], ed.P[3 * b + 2]);
  for (let i = 0; i < ed.sharp.length; i += 2) add(ed.sharp[i], ed.sharp[i + 1]);
  const N = ed.N, c = ed.cand;
  for (let i = 0; i < c.length; i += 4) {
    const t1 = c[i + 2], t2 = c[i + 3];
    const s1 = N[3 * t1] * dirLocal.x + N[3 * t1 + 1] * dirLocal.y + N[3 * t1 + 2] * dirLocal.z, s2 = N[3 * t2] * dirLocal.x + N[3 * t2 + 1] * dirLocal.y + N[3 * t2 + 2] * dirLocal.z;
    if ((s1 > 1e-7) !== (s2 > 1e-7)) add(c[i], c[i + 1]);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(segs, 3)); return g;
}

// Find vertical cylindrical holes (axis ∥ Z) in a part mesh: [{x, y, d, z0, z1}] grouped by axis.
export function findHoles(ed) {
  const P = ed.P, N = ed.N; const nt = N.length / 3;
  // rebuild triangle vertex ids from candidate/sharp edges is not possible; use smooth-edge adjacency
  const adj = Array.from({ length: nt }, () => []);
  const c = ed.cand; for (let i = 0; i < c.length; i += 4) { adj[c[i + 2]].push(c[i + 3]); adj[c[i + 3]].push(c[i + 2]); }
  const tv = ed.tv; const seen = new Uint8Array(nt); const regions = [];
  for (let t = 0; t < nt; t++) {
    if (seen[t] || Math.abs(N[3 * t + 2]) > 0.02) continue;
    const reg = [t]; seen[t] = 1; const q = [t];
    while (q.length) { const a = q.pop(); for (const b of adj[a]) if (!seen[b] && Math.abs(N[3 * b + 2]) <= 0.02) { seen[b] = 1; reg.push(b); q.push(b); } }
    if (reg.length >= 6) regions.push(reg);
  }
  const cyl = [];
  for (const reg of regions) {
    let Sx = 0, Sy = 0, Sxx = 0, Syy = 0, Sxy = 0, Sxz = 0, Syz = 0, Sz = 0, n = 0, z0 = Infinity, z1 = -Infinity, nx0 = 0, ny0 = 0, nmin = 1;
    for (const t of reg) for (let k = 0; k < 3; k++) { const v = tv[3 * t + k]; const X = P[3 * v], Y = P[3 * v + 1], Z = X * X + Y * Y; Sx += X; Sy += Y; Sxx += X * X; Syy += Y * Y; Sxy += X * Y; Sxz += X * Z; Syz += Y * Z; Sz += Z; n++; z0 = Math.min(z0, P[3 * v + 2]); z1 = Math.max(z1, P[3 * v + 2]); }
    const M = [[Sxx, Sxy, Sx], [Sxy, Syy, Sy], [Sx, Sy, n]], b = [Sxz, Syz, Sz];
    const s = solve3(M, b); if (!s) continue; const cx = s[0] / 2, cy = s[1] / 2; const r = Math.sqrt(Math.max(0, s[2] + cx * cx + cy * cy));
    // check fit, sweep and concavity
    let err = 0, inward = 0, angs = [];
    for (const t of reg) { const v = tv[3 * t]; const X = P[3 * v], Y = P[3 * v + 1]; err = Math.max(err, Math.abs(Math.hypot(X - cx, Y - cy) - r)); const mx = (P[3 * tv[3 * t]] + P[3 * tv[3 * t + 1]] + P[3 * tv[3 * t + 2]]) / 3, my = (P[3 * tv[3 * t] + 1] + P[3 * tv[3 * t + 1] + 1] + P[3 * tv[3 * t + 2] + 1]) / 3; inward += (N[3 * t] * (cx - mx) + N[3 * t + 1] * (cy - my)) > 0 ? 1 : -1; angs.push(Math.atan2(my - cy, mx - cx)); }
    if (!(r > 0.2) || err > Math.max(0.05, r * 0.04)) continue;
    angs.sort((a, b2) => a - b2); let gap = 0; for (let i = 0; i < angs.length; i++) gap = Math.max(gap, (i ? angs[i] - angs[i - 1] : angs[0] + 2 * Math.PI - angs[angs.length - 1])); if (gap > 1.2) continue; // must go most of the way round
    cyl.push({ x: cx, y: cy, d: 2 * r, z0, z1, hole: inward > 0 });
  }
  // group coaxial cylinders
  const holes = [];
  for (const c of cyl.filter(c => c.hole)) { let h = holes.find(h => Math.hypot(h.x - c.x, h.y - c.y) < 0.02); if (!h) { h = { x: c.x, y: c.y, steps: [] }; holes.push(h); } h.steps.push(c); }
  for (const h of holes) h.steps.sort((a, b) => b.z1 - a.z1);
  return holes;
}
function solve3(M, b) { const m = M.map((r, i) => [...r, b[i]]); for (let c = 0; c < 3; c++) { let p = c; for (let r = c + 1; r < 3; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r; if (Math.abs(m[p][c]) < 1e-12) return null; [m[c], m[p]] = [m[p], m[c]]; for (let r = 0; r < 3; r++) if (r !== c) { const k = m[r][c] / m[c][c]; for (let j = c; j < 4; j++) m[r][j] -= k * m[c][j]; } } return [m[0][3] / m[0][0], m[1][3] / m[1][1], m[2][3] / m[2][2]]; }

let R = null;
function renderer() {
  if (!R) { R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, alpha: true }); R.setPixelRatio(1); R.outputColorSpace = THREE.SRGBColorSpace; }
  return R;
}
export const VIEWS = {
  front: { dir: [0, 1, 0], up: [0, 0, 1], h: [1, 0, 0], v: [0, 0, 1] },
  top: { dir: [0, 0, -1], up: [0, 1, 0], h: [1, 0, 0], v: [0, 1, 0] },
  right: { dir: [-1, 0, 0], up: [0, 0, 1], h: [0, 1, 0], v: [0, 0, 1] },
  iso: { dir: [-1, 1, -1], up: [0, 0, 1] }
};
// objs: [{geo (THREE geometry with normals), ed (edgeData), matrix (THREE.Matrix4), color}]
// returns {url, w, h} where w,h are the view extents in model mm
function projectBox(objs, view) {
  const d = new THREE.Vector3(...view.dir).normalize(), up = new THREE.Vector3(...view.up);
  const right = new THREE.Vector3().crossVectors(d, up).normalize(), u = new THREE.Vector3().crossVectors(right, d).normalize();
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity, z0 = Infinity, z1 = -Infinity; const p = new THREE.Vector3();
  for (const o of objs) { const P = o.ed.P; for (let i = 0; i < P.length; i += 3) { p.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(o.matrix); const a = p.dot(right), b = p.dot(u), c = p.dot(d); x0 = Math.min(x0, a); x1 = Math.max(x1, a); y0 = Math.min(y0, b); y1 = Math.max(y1, b); z0 = Math.min(z0, c); z1 = Math.max(z1, c); } }
  return { d, up, right, u, x0, x1, y0, y1, z0, z1 };
}
export function viewExtent(objs, name) { const b = projectBox(objs, VIEWS[name]); return { w: b.x1 - b.x0, h: b.y1 - b.y0 }; }
export function renderView(objs, name, pxPerMm, shaded, clip) {
  const view = VIEWS[name]; const b = projectBox(objs, view);
  const w = Math.max(1, b.x1 - b.x0), h = Math.max(1, b.y1 - b.y0);
  const W = Math.min(4096, Math.max(16, Math.round(w * pxPerMm))), H = Math.min(4096, Math.max(16, Math.round(h * pxPerMm)));
  const pad = 2 / pxPerMm;
  const cam = new THREE.OrthographicCamera(b.x0 - pad, b.x1 + pad, b.y1 + pad, b.y0 - pad, 0.1, 1e5);
  const ctr = new THREE.Vector3(); // camera frame
  cam.up.copy(b.u); const far = b.z0 - 100;
  cam.position.copy(b.d).multiplyScalar(far); cam.lookAt(cam.position.clone().add(b.d));
  // shift so that right/up coordinates map to frustum: camera at origin line along d, frustum given in right/u coords
  cam.updateMatrixWorld(); cam.updateProjectionMatrix(); cam.near = 1; cam.far = (b.z1 - far) + 100; cam.updateProjectionMatrix();
  const scene = new THREE.Scene();
  if (shaded) { scene.add(new THREE.HemisphereLight(0xffffff, 0x8a909a, 1.4)); const dl = new THREE.DirectionalLight(0xffffff, 1.4); dl.position.copy(b.d).multiplyScalar(-1).add(b.u.clone().multiplyScalar(0.6)).add(b.right.clone().multiplyScalar(-0.4)); scene.add(dl); }
  const cp = clip ? [new THREE.Plane(new THREE.Vector3(...clip.n), clip.c)] : [];
  for (const o of objs) {
    const g = new THREE.Group(); g.matrixAutoUpdate = false; g.matrix.copy(o.matrix);
    if (clip) g.add(new THREE.Mesh(o.geo, new THREE.MeshBasicMaterial({ color: 0xc3c9d1, side: THREE.BackSide, clippingPlanes: cp })));
    const mat = shaded ? new THREE.MeshLambertMaterial({ color: new THREE.Color(o.color).lerp(new THREE.Color(0xffffff), 0.35), polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2 })
      : new THREE.MeshBasicMaterial({ color: 0xffffff, polygonOffset: true, polygonOffsetFactor: 1.5, polygonOffsetUnits: 2, clippingPlanes: cp });
    g.add(new THREE.Mesh(o.geo, mat));
    const inv = new THREE.Matrix3().setFromMatrix4(o.matrix).invert();
    const dl = b.d.clone().applyMatrix3(inv).normalize();
    g.add(new THREE.LineSegments(lineGeo(o.ed, dl), new THREE.LineBasicMaterial({ color: 0x111111, clippingPlanes: cp })));
    scene.add(g);
  }
  const r = renderer(); r.localClippingEnabled = !!clip; r.setSize(W, H, false); r.setClearColor(0xffffff, 0); r.render(scene, cam);
  const url = r.domElement.toDataURL('image/png');
  scene.traverse(o => { if (o.isLineSegments) o.geometry.dispose(); });
  return { url, w: w + 2 * pad, h: h + 2 * pad, ext: { w, h } };
}

// ---------- sheet composition ----------
const f1 = v => (Math.round(v * 10) / 10).toFixed(Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1);
function dimH(ops, x1, x2, y, yRef, txt) { // horizontal dimension at height y, extension lines from yRef
  const s = Math.sign(y - yRef) || 1;
  ops.push({ t: 'line', x1, y1: yRef + s * 1.5, x2: x1, y2: y + s * 2, w: 0.18 }, { t: 'line', x1: x2, y1: yRef + s * 1.5, x2, y2: y + s * 2, w: 0.18 });
  ops.push({ t: 'line', x1, y1: y, x2, y2: y, w: 0.25 }, { t: 'arrow', x: x1, y, dx: 1, dy: 0 }, { t: 'arrow', x: x2, y, dx: -1, dy: 0 });
  ops.push({ t: 'text', x: (x1 + x2) / 2, y: y - 1.2, s: 3.2, txt, a: 'middle', bg: true });
}
function dimV(ops, y1, y2, x, xRef, txt) {
  const s = Math.sign(x - xRef) || 1;
  ops.push({ t: 'line', x1: xRef + s * 1.5, y1, x2: x + s * 2, y2: y1, w: 0.18 }, { t: 'line', x1: xRef + s * 1.5, y1: y2, x2: x + s * 2, y2, w: 0.18 });
  ops.push({ t: 'line', x1: x, y1, x2: x, y2, w: 0.25 }, { t: 'arrow', x, y: y1, dx: 0, dy: 1 }, { t: 'arrow', x, y: y2, dx: 0, dy: -1 });
  ops.push({ t: 'text', x: x - 1.2, y: (y1 + y2) / 2, s: 3.2, txt, a: 'middle', rot: -90, bg: true });
}

// meta: {title, partNo, material, mass, drawnBy, date, notes, sheet, scale ('auto'|number), views:{front,top,right,iso}, bom:[{item,partNo,name,qty,material}] }
export function composeSheet(objs, meta) {
  const [SW, SH] = SHEETS[meta.sheet] || SHEETS['ANSI-B']; const ops = [];
  const uf = meta.uf || 1; const f1 = v => { v /= uf; return uf > 1 ? v.toFixed(3) : (Math.round(v * 10) / 10).toFixed(Math.abs(v - Math.round(v)) < 0.05 ? 0 : 1); };
  const M = 10; ops.push({ t: 'rect', x: M, y: M, w: SW - 2 * M, h: SH - 2 * M, w2: 0.6 });
  const TBW = Math.min(180, SW * 0.45), TBH = 42; const tbx = SW - M - TBW, tby = SH - M - TBH;
  const bom = meta.bom || []; const rowH = 6; const bomH = bom.length ? (bom.length + 1) * rowH : 0;
  const ext = n => viewExtent(objs, n);
  const fr = ext('front'), tp = ext('top'), rt = ext('right');
  const v = meta.views; const gap = 18;
  const areaW = SW - 2 * M - 20, areaH = SH - 2 * M - TBH - 16;
  const needW = (v.front || v.top ? fr.w : 0) + (v.right ? rt.w : 0) + (v.section ? fr.w : 0) , needH = (v.front || v.right ? fr.h : 0) + (v.top ? tp.h : 0);
  const nGapW = 1 + (v.right ? 1 : 0) + (v.section ? 1 : 0) + 1, nGapH = 1 + (v.top ? 1 : 0) + 1;
  const isoShare = v.iso ? (v.section ? 0.8 : 0.74) : 1;
  const fitS = Math.min((areaW * isoShare - nGapW * gap) / Math.max(needW, 1), (areaH - nGapH * gap) / Math.max(needH, 1));
  const S = meta.scale === 'auto' ? (SCALES.find(s => s <= fitS) || 0.02) : +meta.scale;
  const ppm = Math.min(9 * S, 2600 / Math.max(fr.w, tp.w, rt.w, fr.h, 1)); // render px per model mm
  const x0 = M + 10 + gap, yBase = M + 8 + (v.top ? tp.h * S + gap : 0) + gap; // front view top-left
  const fw = fr.w * S, fh = fr.h * S;
  const place = (name, x, y, shaded) => { const r = renderView(objs, name, ppm, shaded); const pw = r.w * S, ph = r.h * S; ops.push({ t: 'img', x: x - (pw - r.ext.w * S) / 2, y: y - (ph - r.ext.h * S) / 2, w: pw, h: ph, src: r.url }); return r; };
  if (v.front) { place('front', x0, yBase); dimH(ops, x0, x0 + fw, yBase + fh + 10, yBase + fh, f1(fr.w)); dimV(ops, yBase, yBase + fh, x0 - 10, x0, f1(fr.h)); ops.push({ t: 'text', x: x0 + fw / 2, y: yBase + fh + 19, s: 3, txt: 'FRONT', a: 'middle' }); }
  if (v.top) { const ty = yBase - gap - tp.h * S; place('top', x0, ty); dimV(ops, ty, ty + tp.h * S, x0 - 10, x0, f1(tp.h)); ops.push({ t: 'text', x: x0 + tp.w * S / 2, y: ty - 4, s: 3, txt: 'TOP', a: 'middle' }); }
  let rEnd = x0 + fw;
  if (v.right) { const rx = x0 + fw + gap + 6; place('right', rx, yBase); dimH(ops, rx, rx + rt.w * S, yBase + fh + 10, yBase + fh, f1(rt.w)); ops.push({ t: 'text', x: rx + rt.w * S / 2, y: yBase + fh + 19, s: 3, txt: 'RIGHT', a: 'middle' }); rEnd = rx + rt.w * S; }
  const tb = projectBox(objs, VIEWS.top), fb = projectBox(objs, VIEWS.front);
  if (v.section) {
    const yc = (tb.y0 + tb.y1) / 2; const sx = rEnd + gap + 6;
    const r = renderView(objs, 'front', ppm, false, { n: [0, 1, 0], c: -yc }); const pw = r.w * S, ph = r.h * S;
    ops.push({ t: 'img', x: sx - (pw - r.ext.w * S) / 2, y: yBase - (ph - r.ext.h * S) / 2, w: pw, h: ph, src: r.url });
    ops.push({ t: 'text', x: sx + fw / 2, y: yBase + fh + 19, s: 3.2, txt: 'SECTION A–A', a: 'middle', bold: true }); rEnd = sx + fw;
    if (v.top) { // cutting-plane line on the top view
      const ty = yBase - gap - tp.h * S; const ly = ty + (tb.y1 - yc) * S; const xa = x0 - 5, xb = x0 + tp.w * S + 5;
      ops.push({ t: 'line', x1: xa, y1: ly, x2: xb, y2: ly, w: 0.45, dash: '6 1.5 1.5 1.5' });
      for (const xx of [xa, xb]) { ops.push({ t: 'line', x1: xx, y1: ly, x2: xx, y2: ly - 6, w: 0.35 }, { t: 'arrow', x: xx, y: ly - 6, dx: 0, dy: 1 }, { t: 'text', x: xx, y: ly - 8, s: 3.5, txt: 'A', a: 'middle', bold: true }); }
    }
  }
  // centre marks and hole callouts on the top view
  if (v.top && meta.holes?.length) {
    const ty = yBase - gap - tp.h * S; const map = (X, Y) => [x0 + (X - tb.x0) * S, ty + (tb.y1 - Y) * S];
    const sig = h => h.steps.map(s => s.d.toFixed(3) + '/' + (s.z1 - s.z0).toFixed(3)).join(';');
    const groups = new Map(); for (const h of meta.holes) { const k = sig(h); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(h); }
    for (const h of meta.holes) { const [cx, cy] = map(h.x, h.y); const R = Math.max(...h.steps.map(s => s.d)) / 2 * S + 2; ops.push({ t: 'line', x1: cx - R, y1: cy, x2: cx + R, y2: cy, w: 0.18, dash: '4 1 1 1' }, { t: 'line', x1: cx, y1: cy - R, x2: cx, y2: cy + R, w: 0.18, dash: '4 1 1 1' }); }
    let k = 0; const zMin = meta.bbz[0], zMax = meta.bbz[1]; const tx0 = x0 + tp.w * S + 12;
    for (const hs of groups.values()) {
      const h = hs[0]; const main = h.steps.reduce((a, b) => (a.d < b.d ? a : b)); const lines = [];
      const thru = main.z0 <= zMin + 0.05 && h.steps.every(s => s.z1 <= zMax + 0.05);
      lines.push(`${hs.length > 1 ? hs.length + '× ' : ''}Ø${f1(main.d)} ${thru ? 'THRU' : '↧ ' + f1(main.z1 - main.z0)}`);
      for (const s of h.steps) if (s !== main && s.d > main.d) lines.push(`⌴ Ø${f1(s.d)} ↧ ${f1(s.z1 - s.z0)}`);
      const [cx, cy] = map(h.x, h.y); const R = main.d / 2 * S; const ly = ty + 4 + k * 12; const ax = cx + R * 0.71, ay = cy - R * 0.71;
      ops.push({ t: 'line', x1: ax, y1: ay, x2: tx0 - 1, y2: ly, w: 0.2 }, { t: 'line', x1: tx0 - 1, y1: ly, x2: tx0 + 2, y2: ly, w: 0.2 }, { t: 'arrow', x: ax, y: ay, dx: (tx0 - ax) / Math.hypot(tx0 - ax, ly - ay), dy: (ly - ay) / Math.hypot(tx0 - ax, ly - ay) });
      lines.forEach((t, i) => ops.push({ t: 'text', x: tx0 + 3, y: ly + 1.2 + i * 4.2, s: 3, txt: t }));
      k += lines.length > 1 ? 1.4 : 1;
    }
  }
  // GD&T frames and datum symbols (draggable on screen)
  (meta.gdt || []).forEach((g, i) => {
    const x = g.x ?? M + 20, y = g.y ?? SH - M - TBH - 30 - i * 10; const H = 6.5;
    const tolTxt = (g.dia ? 'Ø' : '') + (g.tol || '') + (g.mod ? ' ' + g.mod : ''); const tw = Math.max(12, tolTxt.length * 2.1 + 4);
    const dats = String(g.dat || '').split(/[|,\s]+/).filter(Boolean);
    let cx = x; ops.push({ t: 'gstart', id: 'gdt' + i });
    ops.push({ t: 'rect', x: cx, y, w: 8, h: H, w2: 0.3, fill: '#fff' }, { t: 'text', x: cx + 4, y: y + 4.7, s: 4.2, txt: g.sym || '⌖', a: 'middle', sym: true }); cx += 8;
    ops.push({ t: 'rect', x: cx, y, w: tw, h: H, w2: 0.3, fill: '#fff' }, { t: 'text', x: cx + tw / 2, y: y + 4.5, s: 3.2, txt: tolTxt, a: 'middle', sym: true }); cx += tw;
    for (const dd of dats) { ops.push({ t: 'rect', x: cx, y, w: 7, h: H, w2: 0.3, fill: '#fff' }, { t: 'text', x: cx + 3.5, y: y + 4.5, s: 3.2, txt: dd, a: 'middle', sym: true }); cx += 7; }
    ops.push({ t: 'gend' });
  });
  (meta.datums || []).forEach((dt, i) => {
    const x = dt.x ?? M + 20 + i * 14, y = dt.y ?? SH - M - TBH - 8;
    ops.push({ t: 'gstart', id: 'dat' + i }, { t: 'rect', x, y, w: 7, h: 7, w2: 0.35, fill: '#fff' }, { t: 'text', x: x + 3.5, y: y + 5.2, s: 4, txt: dt.l || 'A', a: 'middle', bold: true }, { t: 'line', x1: x + 3.5, y1: y + 7, x2: x + 3.5, y2: y + 11, w: 0.35 }, { t: 'tri', x: x + 3.5, y: y + 11 }, { t: 'gend' });
  });
  if (v.iso) {
    const used = x0 + fw + (v.right ? gap + 6 + rt.w * S : 0) + gap;
    const bx = Math.max(used, SW * 0.58), bw = SW - M - 8 - bx, bh = (tby - (bom.length ? bomH + 8 : 0)) - M - 12;
    if (bw > 30 && bh > 30) {
      const ie = ext('iso'); const iS = Math.min(bw / ie.w, bh / ie.h); const r = renderView(objs, 'iso', Math.min(10, 2000 / Math.max(ie.w, ie.h)), true);
      const pw = r.w * iS, ph = r.h * iS; ops.push({ t: 'img', x: bx + (bw - pw) / 2, y: M + 8 + (bh - ph) / 2, w: pw, h: ph, src: r.url });
      ops.push({ t: 'text', x: bx + bw / 2, y: M + 8 + bh + 2, s: 3, txt: 'ISOMETRIC (NOT TO SCALE)', a: 'middle' });
    }
  }
  // BOM table above title block
  if (bom.length) {
    const cols = [['ITEM', 12], ['PART NO.', 28], ['DESCRIPTION', TBW - 12 - 28 - 12 - 34], ['QTY', 12], ['MATERIAL', 34]];
    let by = tby - bomH - 4; const bx = tbx;
    const rows = [cols.map(c => c[0]), ...bom.map(b => [String(b.item), b.partNo || '—', b.name, String(b.qty), b.material])];
    rows.forEach((r, i) => {
      let cx = bx; const y = by + i * rowH;
      ops.push({ t: 'rect', x: bx, y, w: TBW, h: rowH, w2: i === 0 ? 0.45 : 0.25, fill: i === 0 ? '#eef0f3' : null });
      cols.forEach((c, j) => { if (j) ops.push({ t: 'line', x1: cx, y1: y, x2: cx, y2: y + rowH, w: 0.25 }); ops.push({ t: 'text', x: cx + 1.6, y: y + rowH - 1.8, s: i ? 2.8 : 2.5, txt: r[j], bold: i === 0, clip: c[1] - 2 }); cx += c[1]; });
    });
  }
  // title block
  ops.push({ t: 'rect', x: tbx, y: tby, w: TBW, h: TBH, w2: 0.5 });
  const cell = (x, y, w, h, label, val, big) => { ops.push({ t: 'rect', x, y, w, h, w2: 0.25 }, { t: 'text', x: x + 1.5, y: y + 3.4, s: 2.1, txt: label, fill: '#5f6670' }, { t: 'text', x: x + 1.5, y: y + h - 2.2, s: big ? 5 : 3.1, txt: val, bold: big, clip: w - 3 }); };
  cell(tbx, tby, TBW, 14, 'TITLE', meta.title || 'Untitled', true);
  const c3 = TBW / 3;
  cell(tbx, tby + 14, c3, 9.3, 'PART / DWG NO.', meta.partNo || '—'); cell(tbx + c3, tby + 14, c3, 9.3, 'MATERIAL', meta.material || '—'); cell(tbx + 2 * c3, tby + 14, c3, 9.3, 'MASS (EST.)', meta.mass || '—');
  cell(tbx, tby + 23.3, c3, 9.3, 'SCALE', scaleLabel(S)); cell(tbx + c3, tby + 23.3, c3, 9.3, 'UNITS', meta.ul === 'in' ? 'inch' : 'mm'); cell(tbx + 2 * c3, tby + 23.3, c3, 9.3, 'SHEET', (SHEETS[meta.sheet] || [])[2] || '');
  cell(tbx, tby + 32.6, c3, 9.4, 'DRAWN', meta.drawnBy || '—'); cell(tbx + c3, tby + 32.6, c3, 9.4, 'DATE', meta.date || '');
  // third-angle symbol
  const sx = tbx + 2 * c3 + 6, sy = tby + 37.3;
  ops.push({ t: 'text', x: tbx + 2 * c3 + 1.5, y: tby + 36, s: 2.1, txt: 'THIRD ANGLE', fill: '#5f6670' });
  ops.push({ t: 'poly', pts: [[sx + 24, sy - 3], [sx + 34, sy - 4.5], [sx + 34, sy + 4.5], [sx + 24, sy + 3]], w: 0.3 });
  ops.push({ t: 'circle', x: sx + 44, y: sy, r: 4.5, w: 0.3 }, { t: 'circle', x: sx + 44, y: sy, r: 2.2, w: 0.3 });
  // notes
  const notes = String(meta.notes || '').split('\n').filter(Boolean);
  notes.forEach((n, i) => ops.push({ t: 'text', x: M + 6, y: SH - M - 6 - (notes.length - 1 - i) * 5, s: 3, txt: (i === 0 ? 'NOTES:  ' : '              ') + n }));
  ops.push({ t: 'text', x: M + 6, y: M + 6, s: 2.4, txt: 'VISIBLE EDGES ONLY', fill: '#5f6670' });
  return { W: SW, H: SH, ops, scale: S };
}

const xe = s => String(s).replace(/[<>&"']/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&#39;' }[c]));
export function sheetSVG(sh) {
  const o = sh.ops.map(p => {
    if (p.t === 'line') return `<line x1="${p.x1}" y1="${p.y1}" x2="${p.x2}" y2="${p.y2}" stroke="#111" stroke-width="${p.w}"${p.dash ? ` stroke-dasharray="${p.dash}"` : ''}/>`;
    if (p.t === 'gstart') return `<g data-drag="${p.id}" style="cursor:move">`;
    if (p.t === 'gend') return '</g>';
    if (p.t === 'tri') return `<polygon points="${p.x - 1.8},${p.y + 3} ${p.x + 1.8},${p.y + 3} ${p.x},${p.y}" fill="#111"/>`;
    if (p.t === 'rect') return `<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" fill="${p.fill || 'none'}" stroke="#111" stroke-width="${p.w2}"/>`;
    if (p.t === 'circle') return `<circle cx="${p.x}" cy="${p.y}" r="${p.r}" fill="none" stroke="#111" stroke-width="${p.w}"/>`;
    if (p.t === 'poly') return `<polygon points="${p.pts.map(q => q.join(',')).join(' ')}" fill="none" stroke="#111" stroke-width="${p.w}"/>`;
    if (p.t === 'arrow') { const L = 3, W = 0.9; const ax = p.x + p.dx * L, ay = p.y + p.dy * L; return `<polygon points="${p.x},${p.y} ${ax - p.dy * W},${ay + p.dx * W} ${ax + p.dy * W},${ay - p.dx * W}" fill="#111"/>`; }
    if (p.t === 'img') return `<image href="${p.src}" x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" preserveAspectRatio="none"/>`;
    if (p.t === 'text') { const tr = p.rot ? ` transform="rotate(${p.rot} ${p.x} ${p.y})"` : ''; let t = xe(p.txt); if (p.clip) t = xe(clip(p.txt, p.s, p.clip)); return `<text x="${p.x}" y="${p.y}" font-size="${p.s}" font-family="${p.sym ? 'DejaVu Sans,Segoe UI Symbol,Arial Unicode MS,' : ''}IBM Plex Sans,Arial,sans-serif" ${p.bold ? 'font-weight="600"' : ''} fill="${p.fill || '#111'}" text-anchor="${p.a === 'middle' ? 'middle' : 'start'}"${tr}${p.bg ? ' paint-order="stroke" stroke="#fff" stroke-width="1.6"' : ''}>${t}</text>`; }
    return '';
  }).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${sh.W} ${sh.H}" width="${sh.W}mm" height="${sh.H}mm"><rect width="${sh.W}" height="${sh.H}" fill="#fff"/>${o}</svg>`;
}
function clip(s, size, w) { s = String(s); const max = Math.floor(w / (size * 0.55)); return s.length > max ? s.slice(0, Math.max(1, max - 1)) + '…' : s; }

export async function sheetCanvas(sh, dpi = 200) {
  const k = dpi / 25.4; const c = document.createElement('canvas'); c.width = Math.round(sh.W * k); c.height = Math.round(sh.H * k);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.scale(k, k); x.lineCap = 'round';
  const imgs = await Promise.all(sh.ops.filter(p => p.t === 'img').map(p => new Promise(res => { const im = new Image(); im.onload = () => res([p, im]); im.src = p.src; })));
  const im = new Map(imgs);
  for (const p of sh.ops) {
    x.strokeStyle = '#111'; x.fillStyle = p.fill || '#111';
    if (p.t === 'line') { x.lineWidth = p.w; x.setLineDash(p.dash ? p.dash.split(' ').map(Number) : []); x.beginPath(); x.moveTo(p.x1, p.y1); x.lineTo(p.x2, p.y2); x.stroke(); x.setLineDash([]); }
    else if (p.t === 'tri') { x.fillStyle = '#111'; x.beginPath(); x.moveTo(p.x - 1.8, p.y + 3); x.lineTo(p.x + 1.8, p.y + 3); x.lineTo(p.x, p.y); x.fill(); }
    else if (p.t === 'rect') { if (p.fill) { x.fillStyle = p.fill; x.fillRect(p.x, p.y, p.w, p.h); } x.lineWidth = p.w2; x.strokeRect(p.x, p.y, p.w, p.h); }
    else if (p.t === 'circle') { x.lineWidth = p.w; x.beginPath(); x.arc(p.x, p.y, p.r, 0, 7); x.stroke(); }
    else if (p.t === 'poly') { x.lineWidth = p.w; x.beginPath(); p.pts.forEach((q, i) => i ? x.lineTo(q[0], q[1]) : x.moveTo(q[0], q[1])); x.closePath(); x.stroke(); }
    else if (p.t === 'arrow') { const L = 3, W = 0.9, ax = p.x + p.dx * L, ay = p.y + p.dy * L; x.fillStyle = '#111'; x.beginPath(); x.moveTo(p.x, p.y); x.lineTo(ax - p.dy * W, ay + p.dx * W); x.lineTo(ax + p.dy * W, ay - p.dx * W); x.fill(); }
    else if (p.t === 'img') x.drawImage(im.get(p), p.x, p.y, p.w, p.h);
    else if (p.t === 'text') {
      x.save(); x.translate(p.x, p.y); if (p.rot) x.rotate(p.rot * Math.PI / 180);
      x.font = `${p.bold ? 600 : 400} ${p.s}px ${p.sym ? '"DejaVu Sans","Segoe UI Symbol",' : ''}"IBM Plex Sans",Arial,sans-serif`; x.textAlign = p.a === 'middle' ? 'center' : 'left';
      const t = p.clip ? clip(p.txt, p.s, p.clip) : p.txt;
      if (p.bg) { x.strokeStyle = '#fff'; x.lineWidth = 1.6; x.strokeText(t, 0, 0); }
      x.fillStyle = p.fill || '#111'; x.fillText(t, 0, 0); x.restore();
    }
  }
  return c;
}
export async function sheetPNG(sh, dpi = 200) { const c = await sheetCanvas(sh, dpi); return new Promise(res => c.toBlob(res, 'image/png')); }
