// Part Studio geometry kernel: turns a feature document into a solid using Manifold.
// Runs in a Web Worker (worker.js) or on the main thread as a fallback.

const MATHS = {
  pi: Math.PI, PI: Math.PI, sin: d => Math.sin(d * Math.PI / 180), cos: d => Math.cos(d * Math.PI / 180),
  tan: d => Math.tan(d * Math.PI / 180), sqrt: Math.sqrt, abs: Math.abs, min: Math.min, max: Math.max,
  round: Math.round, floor: Math.floor, ceil: Math.ceil, pow: Math.pow, inch: 25.4
};
const SAFE = /^[\w\s+\-*/().,%^<>=?:!&|]*$/;
const fnCache = new Map();

export function evalExpr(src, scope) {
  if (typeof src === 'number') return src;
  const s = String(src ?? '').trim();
  if (s === '') return NaN;
  if (/^-?\d*\.?\d+(e-?\d+)?$/i.test(s)) return parseFloat(s);
  if (!SAFE.test(s)) throw new Error(`"${s}" has characters that are not allowed`);
  const names = Object.keys(scope);
  const key = names.join(',') + '|' + s;
  let f = fnCache.get(key);
  if (!f) {
    f = new Function(...names, `"use strict";return (${s.replace(/\^/g, '**')});`);
    if (fnCache.size > 2000) fnCache.clear();
    fnCache.set(key, f);
  }
  const v = f(...names.map(n => scope[n]));
  if (typeof v !== 'number' || !isFinite(v)) throw new Error(`"${s}" does not give a number`);
  return v;
}

export function resolveVars(vars) {
  const scope = { ...MATHS }, values = {}, errors = {};
  for (const v of vars || []) {
    const n = (v.name || '').trim();
    if (!/^[A-Za-z_]\w*$/.test(n)) { if (n) errors[n] = 'Name must start with a letter'; continue; }
    if (n in MATHS) { errors[n] = 'Reserved name'; continue; }
    try { scope[n] = values[n] = evalExpr(v.expr, scope); } catch (e) { errors[n] = e.message; }
  }
  return { scope, values, errors };
}

// ISO 273 medium clearance holes; ISO 4762 socket head and ISO 10642 countersunk head diameters.
export const SCREWS = {
  M2: { clr: 2.4, head: 3.8, headH: 2, csk: 4.4 },
  'M2.5': { clr: 2.9, head: 4.5, headH: 2.5, csk: 5.5 },
  M3: { clr: 3.4, head: 5.5, headH: 3, csk: 6.72 },
  M4: { clr: 4.5, head: 7, headH: 4, csk: 8.96 },
  M5: { clr: 5.5, head: 8.5, headH: 5, csk: 11.2 },
  M6: { clr: 6.6, head: 10, headH: 6, csk: 13.44 },
  M8: { clr: 9, head: 13, headH: 8, csk: 17.92 }
};
// Unified coarse (ASME B1.1): [major Ø mm, pitch mm]
export const UNC = { '#10-24': [4.826, 25.4 / 24], '1/4-20': [6.35, 25.4 / 20], '5/16-18': [7.9375, 25.4 / 18], '3/8-16': [9.525, 25.4 / 16], '7/16-14': [11.1125, 25.4 / 14], '1/2-13': [12.7, 25.4 / 13], '5/8-11': [15.875, 25.4 / 11], '3/4-10': [19.05, 2.54] };
// ISO 261 coarse pitches
export const COARSE = { M2: 0.4, 'M2.5': 0.45, M3: 0.5, M4: 0.7, M5: 0.8, M6: 1, M8: 1.25, M10: 1.5, M12: 1.75, M16: 2, M20: 2.5, M24: 3, M30: 3.5 };

function profile2D(W, sk, ev, isRevolve) {
  const { CrossSection } = W;
  const kind = sk.shape || 'rect';
  let cs;
  if (kind === 'rect') {
    const w = ev(sk.w, 'Width'), h = ev(sk.h, 'Height');
    if (!(w > 0 && h > 0)) throw new Error('Width and height must be above 0');
    cs = CrossSection.square([w, h], !isRevolve);
  } else if (kind === 'circle') {
    const d = ev(sk.d, 'Diameter'); if (!(d > 0)) throw new Error('Diameter must be above 0');
    cs = CrossSection.circle(d / 2);
  } else if (kind === 'slot') {
    const l = ev(sk.w, 'Length'), d = ev(sk.d, 'Width');
    if (!(d > 0) || !(l >= d)) throw new Error('Slot length must be at least its width');
    const r = d / 2, c = (l - d) / 2;
    cs = CrossSection.hull([CrossSection.circle(r).translate([-c, 0]), CrossSection.circle(r).translate([c, 0])]);
  } else if (kind === 'polygon') {
    const n = Math.round(ev(sk.n, 'Sides')), d = ev(sk.d, 'Size');
    if (!(n >= 3 && n <= 200)) throw new Error('Sides must be 3 to 200');
    const R = sk.across === 'flats' ? d / 2 / Math.cos(Math.PI / n) : d / 2;
    const pts = []; for (let i = 0; i < n; i++) { const a = Math.PI / 2 + i * 2 * Math.PI / n; pts.push([R * Math.cos(a), R * Math.sin(a)]); }
    cs = new CrossSection([pts]);
  } else if (kind === 'sketch') {
    let ents = sk.ents;
    if (sk.cons && sk.cons.length) {
      for (const c of sk.cons) if (CONS[c.t] && CONS[c.t].dim) ev(c.v, 'Sketch dimension');
      const r = solveSketch(sk.ents, sk.cons, x => ev(x, 'Sketch dimension'), { dof: false });
      if (!r.ok) throw new Error('Sketch relations cannot all be met with these values — open the sketch to fix them');
      ents = r.ents;
    }
    const loops = sketchLoops({ ents }).filter(l => l.length >= 3);
    if (!loops.length) throw new Error('Sketch has no closed outline yet');
    cs = new CrossSection(loops, 'EvenOdd');
    if (cs.isEmpty()) throw new Error('Sketch outline crosses itself or has no area');
  } else if (kind === 'dxf') {
    const loops = (sk.loops || []).filter(l => l.length >= 3);
    if (!loops.length) throw new Error('No closed outlines in this DXF');
    cs = new CrossSection(loops, 'EvenOdd');
    if (cs.isEmpty()) throw new Error('DXF outlines have no area');
  } else {
    const pts = (sk.pts || []).map(p => [Number(p[0]), Number(p[1])]).filter(p => isFinite(p[0]) && isFinite(p[1]));
    if (pts.length < 3) throw new Error('Sketch needs at least 3 points');
    let area = 0; for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; area += a[0] * b[1] - b[0] * a[1]; }
    if (area < 0) pts.reverse();
    cs = new CrossSection([pts], 'NonZero');
    if (cs.isEmpty()) throw new Error('Sketch outline crosses itself or has no area');
  }
  const r = sk.fillet ? ev(sk.fillet, 'Corner radius') : 0;
  if (r > 0) {
    if (kind === 'rect' && !isRevolve) {
      const w = ev(sk.w), h = ev(sk.h);
      if (r * 2 >= Math.min(w, h)) throw new Error('Corner radius is too large for this rectangle');
    }
    cs = cs.offset(-r, 'Round').offset(r, 'Round');
    if (kind === 'points') cs = cs.offset(r, 'Round').offset(-r, 'Round');
  }
  const cut = String(sk.cutouts || '').trim();
  if (cut) {
    for (const part of cut.split(';')) {
      if (!part.trim()) continue;
      const nums = part.split(',').map(t => ev(t.trim(), 'Cut-out'));
      if (nums.length !== 3 || !(nums[2] > 0)) throw new Error('Cut-outs are written x, y, diameter; separated by ;');
      cs = cs.subtract(CrossSection.circle(nums[2] / 2).translate([nums[0], nums[1]]));
    }
  }
  if (isRevolve) {
    const b = cs.bounds();
    if (b.min[0] < -1e-6) throw new Error('Revolve profile must stay on the right of the axis (x ≥ 0)');
  }
  return cs;
}

import { solveSketch, CONS } from './solver.js';
// Sketch entities -> closed polygons. Entities: {t:'poly', pts:[[x,y,filletR]...]}, {t:'circle', c:[x,y], d}
export function filletPoly(pts) {
  const n = pts.length; if (n < 3) return pts.map(p => [p[0], p[1]]);
  const out = [];
  for (let i = 0; i < n; i++) {
    const B = pts[i], A = pts[(i - 1 + n) % n], C = pts[(i + 1) % n], r = +B[2] || 0;
    if (!(r > 0)) { out.push([B[0], B[1]]); continue; }
    const ux = A[0] - B[0], uy = A[1] - B[1], vx = C[0] - B[0], vy = C[1] - B[1];
    const lu = Math.hypot(ux, uy), lv = Math.hypot(vx, vy); if (lu < 1e-9 || lv < 1e-9) { out.push([B[0], B[1]]); continue; }
    const ang = Math.acos(Math.max(-1, Math.min(1, (ux * vx + uy * vy) / lu / lv)));
    if (ang < 1e-3 || Math.PI - ang < 1e-3) { out.push([B[0], B[1]]); continue; }
    let t = r / Math.tan(ang / 2); const tm = Math.min(lu, lv) * 0.5; let rr = r; if (t > tm) { t = tm; rr = t * Math.tan(ang / 2); }
    const p1 = [B[0] + ux / lu * t, B[1] + uy / lu * t], p2 = [B[0] + vx / lv * t, B[1] + vy / lv * t];
    const bx = ux / lu + vx / lv, by = uy / lu + vy / lv, bl = Math.hypot(bx, by);
    const dc = rr / Math.sin(ang / 2), cx = B[0] + bx / bl * dc, cy = B[1] + by / bl * dc;
    let a1 = Math.atan2(p1[1] - cy, p1[0] - cx), a2 = Math.atan2(p2[1] - cy, p2[0] - cx);
    let da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const seg = Math.max(3, Math.ceil(Math.abs(da) / (Math.PI / 24)));
    for (let k = 0; k <= seg; k++) { const a = a1 + da * k / seg; out.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]); }
  }
  return out;
}
export function sketchLoops(sk) {
  const loops = [];
  for (const e of sk.ents || []) {
    if (e.t === 'poly' && e.pts && e.pts.length >= 3) loops.push(filletPoly(e.pts));
    else if (e.t === 'circle' && e.d > 0) {
      const N = Math.max(24, Math.min(160, Math.round(e.d * 3))); const L = [];
      for (let i = 0; i < N; i++) { const a = i / N * 2 * Math.PI; L.push([e.c[0] + e.d / 2 * Math.cos(a), e.c[1] + e.d / 2 * Math.sin(a)]); }
      loops.push(L);
    }
  }
  return loops;
}

function threadSection(W, D, P, internal, clearance) {
  // Basic ISO 68-1 profile: H = 0.866P. External: crest flat P/8 at D, root flat P/4 at D - 1.0825P*... simplified for printing.
  const H = 0.8660254 * P;
  const rMaj = D / 2 + (internal ? clearance : 0);
  const depth = 5 / 8 * H; // flank depth between crest and root flats
  const rMin = rMaj - depth;
  const flatMaj = internal ? P / 4 : P / 8, flatMin = internal ? P / 8 : P / 4;
  const flank = (P - flatMaj - flatMin) / 2;
  const f = s => { // radius at axial position s within one pitch
    s = ((s % P) + P) % P;
    if (s < flatMaj) return rMaj;
    if (s < flatMaj + flank) return rMaj - (s - flatMaj) / flank * depth;
    if (s < flatMaj + flank + flatMin) return rMin;
    return rMin + (s - flatMaj - flank - flatMin) / flank * depth;
  };
  const N = Math.max(48, Math.min(180, Math.round(D * 8)));
  const pts = [];
  for (let i = 0; i < N; i++) { const a = i / N * 2 * Math.PI; const r = f(-P * a / (2 * Math.PI)); pts.push([r * Math.cos(a), r * Math.sin(a)]); }
  return { cs: new W.CrossSection([pts]), rMaj, rMin };
}

function place(m, p, ev) {
  const rx = ev(p.rx || 0), ry = ev(p.ry || 0), rz = ev(p.rz || 0);
  if (rx || ry || rz) m = m.rotate([rx, ry, rz]);
  const x = ev(p.x || 0), y = ev(p.y || 0), z = ev(p.z || 0);
  if (x || y || z) m = m.translate([x, y, z]);
  return m;
}

function toolFor(W, f, ev, env) {
  const { Manifold, CrossSection } = W;
  const p = f.p || {};
  switch (f.type) {
    case 'box': {
      const w = ev(p.w, 'Width'), d = ev(p.d, 'Depth'), h = ev(p.h, 'Height'), r = ev(p.r || 0);
      if (!(w > 0 && d > 0 && h > 0)) throw new Error('Size must be above 0');
      let cs = CrossSection.square([w, d], true);
      if (r > 0) { if (2 * r >= Math.min(w, d)) throw new Error('Corner radius too large'); cs = cs.offset(-r, 'Round').offset(r, 'Round'); }
      let m = cs.extrude(h);
      if (p.anchor === 'corner') m = m.translate([w / 2, d / 2, 0]);
      else if (p.anchor === 'center') m = m.translate([0, 0, -h / 2]);
      return m;
    }
    case 'cylinder': {
      const d = ev(p.d, 'Diameter'), h = ev(p.h, 'Height');
      const d2 = String(p.d2 ?? '').trim() === '' ? d : ev(p.d2, 'Top diameter');
      if (!(d > 0 && h > 0 && d2 >= 0)) throw new Error('Size must be above 0');
      return Manifold.cylinder(h, d / 2, d2 / 2, 0, p.anchor === 'center');
    }
    case 'sphere': {
      const d = ev(p.d, 'Diameter'); if (!(d > 0)) throw new Error('Diameter must be above 0');
      return Manifold.sphere(d / 2);
    }
    case 'tube': {
      const od = ev(p.od, 'Outside Ø'), id = ev(p.id, 'Inside Ø'), h = ev(p.h, 'Height');
      if (!(od > id && id > 0 && h > 0)) throw new Error('Outside Ø must be bigger than inside Ø');
      return CrossSection.circle(od / 2).subtract(CrossSection.circle(id / 2)).extrude(h);
    }
    case 'extrude': {
      const h = ev(p.h, 'Depth'); if (!(h > 0)) throw new Error('Depth must be above 0');
      const cs = profile2D(W, f.sk || {}, ev, false);
      const taper = String(p.taper ?? '').trim() === '' ? 100 : ev(p.taper);
      const twist = ev(p.twist || 0);
      const m = cs.extrude(h, twist ? Math.max(8, Math.ceil(Math.abs(twist) / 5)) : 0, twist, [taper / 100, taper / 100]);
      return p.mid ? m.translate([0, 0, -h / 2]) : m;
    }
    case 'revolve': {
      const ang = String(p.angle ?? '').trim() === '' ? 360 : ev(p.angle, 'Angle');
      if (!(ang > 0 && ang <= 360)) throw new Error('Angle must be 0 to 360');
      const cs = profile2D(W, f.sk || {}, ev, true);
      return cs.revolve(0, ang);
    }
    case 'hole': {
      const s0 = SCREWS[p.std]; const ku = 1 / env.u;
      const scr = s0 ? { clr: s0.clr * ku, head: s0.head * ku, headH: s0.headH * ku, csk: s0.csk * ku } : null;
      const comp = (env.holeComp || 0) * ku;
      const d = (scr ? scr.clr : ev(p.d, 'Diameter')) + comp;
      if (!(d > 0)) throw new Error('Diameter must be above 0');
      const depth = String(p.depth ?? '').trim() === '' ? 1000 : ev(p.depth, 'Depth');
      const e = 0.01;
      let m = Manifold.cylinder(depth + e, d / 2, d / 2, 0).translate([0, 0, -depth]);
      if (p.kind === 'cbore') {
        const cd = (scr ? scr.head + ku : ev(p.cbd, 'Counterbore Ø')) + comp, ch = scr && String(p.cbh ?? '').trim() === '' ? scr.headH : ev(p.cbh, 'Counterbore depth');
        if (!(cd > d && ch > 0)) throw new Error('Counterbore must be bigger than the hole');
        m = m.add(Manifold.cylinder(ch + e, cd / 2, cd / 2, 0).translate([0, 0, -ch]));
      } else if (p.kind === 'csink') {
        const cd = (scr ? scr.csk : ev(p.csd, 'Countersink Ø')) + comp;
        if (!(cd > d)) throw new Error('Countersink must be bigger than the hole');
        const ch = (cd - d) / 2; // 90° included angle
        m = m.add(Manifold.cylinder(ch, d / 2, cd / 2, 0).translate([0, 0, -ch])).add(Manifold.cylinder(e, cd / 2, cd / 2, 0));
      }
      return m;
    }
    case 'thread': {
      const size = p.size || 'M6'; const ku = 1 / env.u;
      const un = UNC[size];
      const D = size === 'custom' ? ev(p.d, 'Major Ø') : un ? un[0] * ku : parseFloat(size.slice(1)) * ku;
      const P = size === 'custom' || String(p.pitch ?? '').trim() !== '' ? ev(p.pitch, 'Pitch') : (un ? un[1] : COARSE[size]) * ku;
      const L = ev(p.len, 'Length');
      if (!(D > 0 && P > 0 && L > 0)) throw new Error('Size, pitch and length must be above 0');
      if (P > D / 3) throw new Error('Pitch is too coarse for this diameter');
      const internal = f.op === 'cut';
      const clr = internal ? (String(p.clr ?? '').trim() === '' ? 0.15 * ku : ev(p.clr)) : 0;
      const { cs, rMin } = threadSection(W, D, P, internal, clr);
      const turns = L / P;
      const left = p.hand === 'left';
      let m = cs.extrude(L, Math.ceil(turns * 24), (left ? -1 : 1) * 360 * turns);
      if (internal) m = m.add(Manifold.cylinder(L + 0.02, rMin, rMin, 0).translate([0, 0, -0.01]));
      else m = m.add(Manifold.cylinder(L, rMin + 0.01, rMin + 0.01, 0));
      if (p.chamfer !== false && !internal) {
        const c = Manifold.cylinder(L, D / 2 + P, D / 2 + P, 0)
          .subtract(Manifold.cylinder(L, rMin + L, rMin, 0).intersect(Manifold.cylinder(L, rMin, rMin + L, 0)));
        m = m.subtract(c);
      }
      return m;
    }
    default: return null;
  }
}


// ---------- straight sharp edges of a solid ----------
const V3 = { sub: (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], add: (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]], mul: (a, s) => [a[0] * s, a[1] * s, a[2] * s], dot: (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], len: a => Math.hypot(a[0], a[1], a[2]), norm: a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; } };
export function sharpEdges(body, minAngle = 20) {
  const mesh = body.getMesh(); const np = mesh.numProp, VP = mesh.vertProperties, T = mesh.triVerts;
  const pos = i => [VP[i * np], VP[i * np + 1], VP[i * np + 2]];
  // weld by position (property splits)
  const key = i => Math.round(VP[i * np] * 1e4) + ',' + Math.round(VP[i * np + 1] * 1e4) + ',' + Math.round(VP[i * np + 2] * 1e4);
  const wid = new Map(), W = new Int32Array(mesh.numVert); for (let i = 0; i < mesh.numVert; i++) { const kk = key(i); let w = wid.get(kk); if (w === undefined) { w = i; wid.set(kk, i); } W[i] = w; }
  const nt = T.length / 3, N = [], third = [];
  for (let t = 0; t < nt; t++) { const a = pos(T[3 * t]), b = pos(T[3 * t + 1]), c = pos(T[3 * t + 2]); N.push(V3.norm(V3.cross(V3.sub(b, a), V3.sub(c, a)))); }
  const E = new Map();
  for (let t = 0; t < nt; t++) for (let j = 0; j < 3; j++) {
    const a = W[T[3 * t + j]], b = W[T[3 * t + (j + 1) % 3]], c = T[3 * t + (j + 2) % 3]; const kk = a < b ? a + '_' + b : b + '_' + a;
    const e = E.get(kk); if (e) { e.t2 = t; e.c2 = c; } else E.set(kk, { a, b, t1: t, c1: c });
  }
  const cosMin = Math.cos(minAngle * Math.PI / 180); const groups = new Map();
  for (const e of E.values()) {
    if (e.t2 === undefined) continue; const n1 = N[e.t1], n2 = N[e.t2]; const k12 = V3.dot(n1, n2); if (k12 > cosMin) continue;
    const A = pos(e.a), B = pos(e.b); let d = V3.sub(B, A); const L = V3.len(d); if (L < 1e-6) continue; d = V3.mul(d, 1 / L);
    // canonical direction
    if (d[0] < -1e-9 || (Math.abs(d[0]) < 1e-9 && (d[1] < -1e-9 || (Math.abs(d[1]) < 1e-9 && d[2] < 0)))) d = V3.mul(d, -1);
    const convex = V3.dot(n1, V3.sub(pos(e.c2), A)) < 0;
    const r4 = v => v.map(x => Math.round(x * 1e3) / 1e3);
    const [na, nb] = [r4(n1), r4(n2)].sort((p, q) => (p.join() < q.join() ? -1 : 1));
    const off = V3.sub(A, V3.mul(d, V3.dot(A, d)));
    const g = r4(d).join() + '|' + na.join() + '|' + nb.join() + '|' + off.map(x => Math.round(x * 1e3)).join();
    const ta = V3.dot(A, d), tb = V3.dot(B, d);
    let G = groups.get(g); if (!G) { G = { d, n1, n2, off, convex, iv: [] }; groups.set(g, G); }
    G.iv.push([Math.min(ta, tb), Math.max(ta, tb)]);
  }
  const out = [];
  for (const G of groups.values()) {
    G.iv.sort((p, q) => p[0] - q[0]); let cur = null;
    const flush = () => { if (cur) out.push({ p0: V3.add(G.off, V3.mul(G.d, cur[0])), p1: V3.add(G.off, V3.mul(G.d, cur[1])), d: G.d, n1: G.n1, n2: G.n2, convex: G.convex }); };
    for (const iv of G.iv) { if (cur && iv[0] <= cur[1] + 1e-4) cur[1] = Math.max(cur[1], iv[1]); else { flush(); cur = iv.slice(); } }
    flush();
  }
  // Drop the short segments that make up a curved edge (hole rims, rounded corners): an edge that meets
  // another edge at a shallow angle and is not much longer than it is part of an arc.
  const kp = p => p.map(v => Math.round(v * 1e3)).join(',');
  const ends = new Map(); out.forEach((e, i) => { e.len = V3.len(V3.sub(e.p1, e.p0)); for (const p of [e.p0, e.p1]) { const kk = kp(p); if (!ends.has(kk)) ends.set(kk, []); ends.get(kk).push(i); } });
  const cos25 = Math.cos(25 * Math.PI / 180);
  return out.filter((e, i) => {
    for (const p of [e.p0, e.p1]) for (const j of ends.get(kp(p))) {
      if (j === i) continue; const o = out[j]; const c = Math.abs(V3.dot(e.d, o.d));
      if (c > cos25 && c < 0.99999 && e.len < 3 * o.len) return false;
    }
    return true;
  });
}
function edgeTool(W, e, kind, r) {
  const { CrossSection } = W; const k = Math.max(-0.999, Math.min(0.999, V3.dot(e.n1, e.n2))); const eps = Math.max(0.01, r * 0.02);
  const X = e.n1, Z = e.d, Y = V3.norm(V3.cross(Z, X));
  const to2 = p => [V3.dot(p, X), V3.dot(p, Y)]; // local 2D (origin at edge)
  const s = e.convex ? 1 : -1; // convex: material behind both normals
  let pts;
  if (kind === 'chamfer') {
    const w1 = V3.norm(V3.mul(V3.sub(e.n2, V3.mul(e.n1, k)), -s)), w2 = V3.norm(V3.mul(V3.sub(e.n1, V3.mul(e.n2, k)), -s));
    const out = V3.norm(V3.add(e.n1, e.n2));
    pts = [V3.mul(out, eps * s * 3), V3.add(V3.mul(w1, r), V3.mul(e.n1, eps * s)), V3.add(V3.mul(w2, r), V3.mul(e.n2, eps * s))].map(to2);
  } else {
    const c = V3.mul(V3.add(e.n1, e.n2), -s * r / (1 + k));
    const t1 = V3.add(c, V3.mul(e.n1, s * r)), t2 = V3.add(c, V3.mul(e.n2, s * r));
    const C = to2(c), A = to2(t1), B = to2(t2); let a1 = Math.atan2(A[1] - C[1], A[0] - C[0]), a2 = Math.atan2(B[1] - C[1], B[0] - C[0]);
    let da = a2 - a1; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    const n = Math.max(6, Math.ceil(Math.abs(da) / (Math.PI / 36))); const arc = [];
    for (let i = 0; i <= n; i++) { const a = a1 + da * i / n; arc.push([C[0] + r * Math.cos(a), C[1] + r * Math.sin(a)]); }
    const out = V3.norm(V3.add(e.n1, e.n2));
    pts = [to2(V3.mul(out, eps * s * 3)), to2(V3.add(t1, V3.mul(e.n1, eps * s))), ...arc, to2(V3.add(t2, V3.mul(e.n2, eps * s)))];
  }
  let cs = new CrossSection([pts], 'NonZero'); if (cs.isEmpty()) cs = new CrossSection([pts.slice().reverse()], 'NonZero');
  const L = V3.len(V3.sub(e.p1, e.p0)); const ext = Math.min(eps, L * 0.01);
  const m = cs.extrude(L + 2 * ext).translate([0, 0, -ext]);
  const o = e.p0;
  return m.transform([X[0], X[1], X[2], 0, Y[0], Y[1], Y[2], 0, Z[0], Z[1], Z[2], 0, o[0], o[1], o[2], 1]);
}
export function edgeSelect(edges, p, bb) {
  const rule = p.rule || 'pick'; const tol = 0.02 + 1e-4 * Math.max(1, bb.max[2] - bb.min[2]);
  if (rule === 'all') return edges;
  if (rule === 'outside') return edges.filter(e => e.convex);
  if (rule === 'inside') return edges.filter(e => !e.convex);
  if (rule === 'vertical') return edges.filter(e => Math.abs(e.d[2]) > 0.999);
  if (rule === 'top' || rule === 'bottom') {
    const z = rule === 'top' ? bb.max[2] : bb.min[2], sg = rule === 'top' ? 1 : -1;
    return edges.filter(e => Math.abs(e.d[2]) < 1e-3 && Math.abs(e.p0[2] - z) < tol && (e.n1[2] * sg > 0.999 || e.n2[2] * sg > 0.999));
  }
  // picks: nearest edge to each picked point
  const sel = new Set();
  for (const q of p.picks || []) {
    let best = -1, bd = Infinity;
    edges.forEach((e, i) => { const v = V3.sub(e.p1, e.p0), L2 = V3.dot(v, v) || 1; let t = V3.dot(V3.sub(q, e.p0), v) / L2; t = Math.max(0, Math.min(1, t)); const d = V3.len(V3.sub(q, V3.add(e.p0, V3.mul(v, t)))); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && bd < Math.max(3, 4 * (+p.r || 1))) sel.add(best);
  }
  return [...sel].map(i => edges[i]);
}

const BODY_OPS = new Set(['fillet', 'chamfer', 'shell', 'round', 'planecut', 'scale', 'mirror', 'lpattern', 'cpattern']);

export function build(W, doc, opts = {}) {
  const { Manifold } = W;
  const q = doc.quality || 'normal';
  const Q = { draft: [12, 1.5], normal: [6, 0.6], fine: [3, 0.3] }[q] || [6, 0.6];
  const u = doc.units === 'in' ? 25.4 : 1;
  W.setMinCircularAngle(Q[0]); W.setMinCircularEdgeLength(Q[1] / u);
  const { scope, values, errors: varErrors } = resolveVars(doc.vars);
  const env = { holeComp: Number(doc.holeComp) || 0, u };
  const tools = {}; const errors = {}; const timing = {};
  let body = null; let ghost = null;
  const garbage = [];
  const keep = m => (m && garbage.push(m), m);
  const stop = opts.rollback ?? doc.features.length;
  const apply = (op, m) => {
    if (!m) return;
    if (!body) { body = op === 'add' ? m : body; return; }
    body = keep(op === 'cut' ? body.subtract(m) : op === 'intersect' ? body.intersect(m) : body.add(m));
  };
  for (let i = 0; i < doc.features.length && i < stop; i++) {
    const f = doc.features[i];
    if (f.off) continue;
    const t0 = Date.now();
    const ev = (x, label) => {
      try { return evalExpr(x, scope); } catch (e) { throw new Error((label ? label + ': ' : '') + e.message); }
    };
    try {
      const p = f.p || {};
      if (f.type === 'stl') {
        const mesh = (opts.meshes || {})[f.id];
        if (!mesh) throw new Error('Imported mesh is missing; import the STL again');
        let m = keep(fromTriangles(W, mesh));
        if (u !== 1) m = keep(m.scale(1 / u));
        const s = String(p.s ?? '').trim() === '' ? 100 : ev(p.s);
        if (s !== 100) m = keep(m.scale(s / 100));
        m = keep(place(m, p, ev));
        tools[f.id] = { m, op: f.op }; apply(f.op, m);
      } else if (!BODY_OPS.has(f.type)) {
        let m = keep(toolFor(W, f, ev, env));
        if (!m) throw new Error('Unknown feature');
        m = keep(place(m, p, ev));
        if (m.isEmpty()) throw new Error('Feature has no volume');
        tools[f.id] = { m, op: f.op }; apply(f.op, m);
        if (!body && f.op !== 'add') errors[f.id] = 'Nothing to cut yet; this feature is skipped until a solid exists before it';
      } else if (f.type === 'lpattern' || f.type === 'cpattern' || f.type === 'mirror') {
        const ref = p.ref === 'body' ? (body ? { m: body, op: 'add' } : null) : tools[p.ref];
        if (!ref) throw new Error(p.ref === 'body' ? 'No solid yet' : 'Pick a feature above this one to repeat');
        const copies = [];
        if (f.type === 'lpattern') {
          const n = Math.round(ev(p.n, 'Count')), n2 = Math.round(String(p.n2 ?? '').trim() === '' ? 1 : ev(p.n2));
          if (!(n >= 1 && n2 >= 1 && n * n2 <= 400)) throw new Error('Count must be 1 or more (400 copies max)');
          const dx = ev(p.dx || 0), dy = ev(p.dy || 0), dz = ev(p.dz || 0), ex = ev(p.ex || 0), ey = ev(p.ey || 0);
          for (let a = 0; a < n; a++) for (let b = 0; b < n2; b++) if (a || b) copies.push(keep(ref.m.translate([a * dx + b * ex, a * dy + b * ey, a * dz])));
        } else if (f.type === 'cpattern') {
          const n = Math.round(ev(p.n, 'Count')); const tot = String(p.angle ?? '').trim() === '' ? 360 : ev(p.angle);
          if (!(n >= 2 && n <= 360)) throw new Error('Count must be 2 to 360');
          const step = tot >= 360 ? 360 / n : tot / (n - 1);
          const cx = ev(p.cx || 0), cy = ev(p.cy || 0);
          for (let k = 1; k < n; k++) copies.push(keep(ref.m.translate([-cx, -cy, 0]).rotate([0, 0, k * step]).translate([cx, cy, 0])));
        } else {
          const n = p.plane === 'XZ' ? [0, 1, 0] : p.plane === 'XY' ? [0, 0, 1] : [1, 0, 0];
          const o = ev(p.off || 0);
          const sh = n.map(v => v * o);
          copies.push(keep(ref.m.translate(sh.map(v => -v)).mirror(n).translate(sh)));
        }
        const u = copies.length ? keep(Manifold.union(copies)) : null;
        if (u) { tools[f.id] = { m: keep(Manifold.union([ref.m, u])), op: ref.op }; apply(ref.op, u); }
      } else {
        if (!body) throw new Error('No solid yet');
        if (f.type === 'fillet' || f.type === 'chamfer') {
          const r = ev(p.r, f.type === 'fillet' ? 'Radius' : 'Size'); if (!(r > 0)) throw new Error('Size must be above 0');
          const edges = sharpEdges(body); const pick = edgeSelect(edges, p, body.boundingBox());
          if (!pick.length) throw new Error((p.rule === 'pick' || !p.rule) ? ((p.picks || []).length ? 'No sharp straight edge near the picked spots (edges that are already rounded cannot be picked)' : 'Click the edges on the model (with this feature open in the edit panel)') : 'No sharp straight edges match this rule');
          if (pick.length > 400) throw new Error('Too many edges (' + pick.length + '); use a narrower rule');
          const cuts = [], adds = [];
          for (const e of pick) { const t = keep(edgeTool(W, e, f.type, r)); (e.convex ? cuts : adds).push(t); }
          const cu = cuts.length ? keep(Manifold.union(cuts)) : null, ad = adds.length ? keep(Manifold.union(adds)) : null;
          if (cu) body = keep(body.subtract(cu)); if (ad) body = keep(body.add(ad));
          tools[f.id] = { m: cu && ad ? keep(cu.add(ad)) : (cu || ad), op: cu ? 'cut' : 'add' };
          env.lastEdges = pick.length;
        } else if (f.type === 'shell') {
          const t = ev(p.t, 'Wall'); if (!(t > 0)) throw new Error('Wall must be above 0');
          const ball = keep(Manifold.sphere(t, Math.max(8, Math.min(24, Math.round(t * 6)))));
          let inner = keep(body.minkowskiDifference(ball));
          if (inner.isEmpty()) throw new Error('Wall is thicker than the part');
          if (p.open === 'top' || p.open === 'bottom') {
            const ib = inner.boundingBox(); const hi = ib.max[2] - ib.min[2];
            const need = 2 * t + 0.05, step = Math.min(need, hi * 0.9), sgn = p.open === 'top' ? 1 : -1;
            const parts = [inner];
            for (let s = step; s < need + step; s += step) parts.push(keep(inner.translate([0, 0, sgn * Math.min(s, need)])));
            inner = keep(Manifold.union(parts));
          }
          tools[f.id] = { m: inner, op: 'cut' };
          body = keep(body.subtract(inner));
        } else if (f.type === 'round') {
          const r = ev(p.r, 'Radius'); if (!(r > 0)) throw new Error('Radius must be above 0');
          const ball = keep(Manifold.sphere(r, Math.max(8, Math.min(20, Math.round(r * 5)))));
          const core = keep(body.minkowskiDifference(ball));
          if (core.isEmpty()) throw new Error('Radius is too large for this part');
          body = keep(core.minkowskiSum(ball));
        } else if (f.type === 'planecut') {
          const ax = p.axis || 'Z'; const o = ev(p.off || 0);
          const n = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[ax];
          const keepSide = p.keep === 'below' ? -1 : 1;
          body = keep(body.trimByPlane(n.map(v => v * keepSide), o * keepSide));
          if (body.isEmpty()) throw new Error('Cut removed everything');
        } else if (f.type === 'scale') {
          const sx = ev(p.sx ?? 100), sy = String(p.sy ?? '').trim() === '' ? sx : ev(p.sy), sz = String(p.sz ?? '').trim() === '' ? sx : ev(p.sz);
          if (!(sx > 0 && sy > 0 && sz > 0)) throw new Error('Scale must be above 0');
          body = keep(body.scale([sx / 100, sy / 100, sz / 100]));
        }
      }
    } catch (e) {
      errors[f.id] = e && e.message ? e.message : String(e);
    }
    timing[f.id] = Date.now() - t0;
    if (opts.ghost === f.id && tools[f.id]) ghost = tools[f.id].m;
  }
  if (u !== 1) { if (body) body = keep(body.scale(u)); if (ghost) ghost = keep(ghost.scale(u)); }
  const out = { errors, varErrors, values, timing, mesh: null, ghost: null, stats: null };
  if (body && !body.isEmpty()) {
    out.mesh = meshOut(body);
    const bb = body.boundingBox();
    out.stats = { volume: body.volume(), area: body.surfaceArea(), tris: body.numTri(), genus: body.genus(), parts: body.decompose().length, bb };
  }
  if (ghost && !ghost.isEmpty()) out.ghost = meshOut(ghost);
  if (opts.returnBody && body && !body.isEmpty()) out.body = body;
  for (const g of garbage) { if (g === out.body) continue; try { g.delete(); } catch (e) { } }
  return out;
}

export function interfere(W, items) {
  // items: [{key, doc, meshes, T:[x,y,z,rx,ry,rz], label}] -> overlapping pairs
  const cache = {}; const solids = []; const res = [];
  for (const it of items) {
    if (!cache[it.key]) {
      const o = build(W, it.doc, { meshes: it.meshes, returnBody: true });
      cache[it.key] = o.body || null;
    }
    const b = cache[it.key]; if (!b) continue;
    let m = b; const [x, y, z, rx, ry, rz] = it.T;
    if (rx || ry || rz) m = m.rotate([rx, ry, rz]);
    m = m.translate([x, y, z]);
    solids.push({ m, bb: m.boundingBox(), label: it.label, id: it.id });
  }
  for (let i = 0; i < solids.length; i++) for (let j = i + 1; j < solids.length; j++) {
    const a = solids[i], b = solids[j];
    if (a.bb.max[0] < b.bb.min[0] || b.bb.max[0] < a.bb.min[0] || a.bb.max[1] < b.bb.min[1] || b.bb.max[1] < a.bb.min[1] || a.bb.max[2] < b.bb.min[2] || b.bb.max[2] < a.bb.min[2]) continue;
    const x = a.m.intersect(b.m); const v = x.volume(); x.delete();
    if (v > 0.001) res.push({ a: a.id, b: b.id, la: a.label, lb: b.label, v });
  }
  for (const s of solids) try { s.m.delete(); } catch (e) { }
  for (const k in cache) try { cache[k] && cache[k].delete(); } catch (e) { }
  return res;
}

function meshOut(m) {
  const mesh = m.getMesh();
  const pos = new Float32Array(mesh.numVert * 3);
  for (let i = 0; i < mesh.numVert; i++) { pos[3 * i] = mesh.vertProperties[i * mesh.numProp]; pos[3 * i + 1] = mesh.vertProperties[i * mesh.numProp + 1]; pos[3 * i + 2] = mesh.vertProperties[i * mesh.numProp + 2]; }
  return { pos, tri: new Uint32Array(mesh.triVerts) };
}

function fromTriangles(W, src) {
  // src.pos: Float32Array of triangle soup (9 floats per triangle). Weld identical vertices.
  const map = new Map(); const verts = []; const tris = [];
  const P = src.pos;
  for (let i = 0; i < P.length; i += 3) {
    const k = Math.round(P[i] * 1e4) + ',' + Math.round(P[i + 1] * 1e4) + ',' + Math.round(P[i + 2] * 1e4);
    let id = map.get(k);
    if (id === undefined) { id = verts.length / 3; map.set(k, id); verts.push(P[i], P[i + 1], P[i + 2]); }
    tris.push(id);
  }
  const clean = [];
  for (let i = 0; i < tris.length; i += 3) { const a = tris[i], b = tris[i + 1], c = tris[i + 2]; if (a !== b && b !== c && a !== c) clean.push(a, b, c); }
  const mesh = new W.Mesh({ numProp: 3, vertProperties: new Float32Array(verts), triVerts: new Uint32Array(clean) });
  mesh.merge();
  try { return new W.Manifold(mesh); }
  catch (e) { throw new Error('This STL is not a closed solid (' + e.message + '). Repair it in your slicer or a mesh tool first.'); }
}
