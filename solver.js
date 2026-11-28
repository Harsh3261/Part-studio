// Geometric constraint solver for sketches (damped least squares / Levenberg–Marquardt).
// Entities: {t:'poly', pts:[[x,y,r]...]} and {t:'circle', c:[x,y], d}.
// References: point {k:'pt', e, i} | circle centre {k:'ctr', e} | origin {k:'org'} | segment {k:'seg', e, i} | circle {k:'circ', e}
// Constraint: {t, a, b?, v?(expression string), x?, y?}

export const CONS = {
  h: { label: 'Horizontal', sym: 'H' }, v: { label: 'Vertical', sym: 'V' },
  par: { label: 'Parallel', sym: '∥' }, perp: { label: 'Perpendicular', sym: '⊥' },
  eq: { label: 'Equal', sym: '=' }, coin: { label: 'Coincident', sym: '•' },
  conc: { label: 'Concentric', sym: '◎' }, tan: { label: 'Tangent', sym: 'T' },
  fix: { label: 'Fixed', sym: '⚓' }, mid: { label: 'Midpoint', sym: 'M' },
  hv: { label: 'Align horizontally', sym: '—' }, vv: { label: 'Align vertically', sym: '|' },
  len: { label: 'Length', dim: true }, dia: { label: 'Diameter', dim: true }, ang: { label: 'Angle', dim: true },
  dist: { label: 'Distance', dim: true }, dx: { label: 'Horizontal distance', dim: true }, dy: { label: 'Vertical distance', dim: true },
  ang2: { label: 'Angle between', dim: true }
};

function layout(ents) {
  const idx = []; let n = 0;
  ents.forEach((e, k) => { if (e.t === 'poly') { idx[k] = n; n += e.pts.length * 2; } else { idx[k] = n; n += 3; } });
  return { idx, n };
}
function pack(ents, L) {
  const x = new Float64Array(L.n);
  ents.forEach((e, k) => { const o = L.idx[k]; if (e.t === 'poly') e.pts.forEach((p, i) => { x[o + 2 * i] = p[0]; x[o + 2 * i + 1] = p[1]; }); else { x[o] = e.c[0]; x[o + 1] = e.c[1]; x[o + 2] = e.d; } });
  return x;
}
function unpack(ents, L, x) {
  return ents.map((e, k) => { const o = L.idx[k]; if (e.t === 'poly') return { ...e, pts: e.pts.map((p, i) => [x[o + 2 * i], x[o + 2 * i + 1], p[2] || 0]) }; return { ...e, c: [x[o], x[o + 1]], d: x[o + 2] }; });
}
export function valid(ref, ents) {
  if (!ref) return false; if (ref.k === 'org') return true; const e = ents[ref.e]; if (!e) return false;
  if (ref.k === 'pt' || ref.k === 'seg') return e.t === 'poly' && ref.i >= 0 && ref.i < e.pts.length;
  return e.t === 'circle';
}

export function solveSketch(ents, cons, ev, opts = {}) {
  ents = ents || []; cons = (cons || []).filter(c => valid(c.a, ents) && (!c.b || valid(c.b, ents)));
  if (!cons.length && !opts.drag) return { ents, ok: true, dof: null, res: 0, cons };
  const L = layout(ents); let x = pack(ents, L);
  const P = (r, X) => { if (r.k === 'org') return [0, 0]; const o = L.idx[r.e]; if (r.k === 'ctr' || r.k === 'circ') return [X[o], X[o + 1]]; return [X[o + 2 * r.i], X[o + 2 * r.i + 1]]; };
  const S = (r, X) => { const e = ents[r.e]; const o = L.idx[r.e]; const j = (r.i + 1) % e.pts.length; return [[X[o + 2 * r.i], X[o + 2 * r.i + 1]], [X[o + 2 * j], X[o + 2 * j + 1]]]; };
  const D = (r, X) => X[L.idx[r.e] + 2];
  const vals = cons.map(c => { if (!CONS[c.t]?.dim) return 0; try { const v = ev ? ev(c.v) : parseFloat(c.v); return isFinite(v) ? v : NaN; } catch (e) { return NaN; } });
  const resid = X => {
    const R = [];
    cons.forEach((c, k) => {
      const v = vals[k]; if (CONS[c.t]?.dim && !isFinite(v)) return;
      switch (c.t) {
        case 'h': { const [a, b] = S(c.a, X); R.push(b[1] - a[1]); break; }
        case 'v': { const [a, b] = S(c.a, X); R.push(b[0] - a[0]); break; }
        case 'len': { const [a, b] = S(c.a, X); R.push(Math.hypot(b[0] - a[0], b[1] - a[1]) - v); break; }
        case 'ang': { const [a, b] = S(c.a, X); const t = v * Math.PI / 180, ux = b[0] - a[0], uy = b[1] - a[1]; R.push(ux * Math.sin(t) - uy * Math.cos(t)); break; }
        case 'par': case 'perp': case 'eq': case 'ang2': {
          if (c.t === 'eq' && c.a.k === 'circ') { R.push(D(c.a, X) - D(c.b, X)); break; }
          const [a1, b1] = S(c.a, X), [a2, b2] = S(c.b, X); const u = [b1[0] - a1[0], b1[1] - a1[1]], w = [b2[0] - a2[0], b2[1] - a2[1]];
          const lu = Math.hypot(...u) || 1e-9, lw = Math.hypot(...w) || 1e-9;
          if (c.t === 'par') R.push((u[0] * w[1] - u[1] * w[0]) / lu);
          else if (c.t === 'perp') R.push((u[0] * w[0] + u[1] * w[1]) / lu);
          else if (c.t === 'eq') R.push(lu - lw);
          else { const t = v * Math.PI / 180; const ca = (u[0] * w[0] + u[1] * w[1]) / lu / lw, sa = (u[0] * w[1] - u[1] * w[0]) / lu / lw; R.push((Math.abs(sa) * Math.cos(t) - Math.abs(ca) * Math.sin(t)) * 20); }
          break;
        }
        case 'coin': case 'conc': { const p = P(c.a, X), q = P(c.b, X); R.push(p[0] - q[0], p[1] - q[1]); break; }
        case 'hv': { const p = P(c.a, X), q = P(c.b, X); R.push(p[1] - q[1]); break; }
        case 'vv': { const p = P(c.a, X), q = P(c.b, X); R.push(p[0] - q[0]); break; }
        case 'fix': { const p = P(c.a, X); R.push(p[0] - c.x, p[1] - c.y); break; }
        case 'dia': R.push(D(c.a, X) - v); break;
        case 'dist': { const p = P(c.a, X), q = P(c.b, X); R.push(Math.hypot(q[0] - p[0], q[1] - p[1]) - v); break; }
        case 'dx': { const p = P(c.a, X), q = P(c.b, X); R.push(Math.abs(q[0] - p[0]) - Math.abs(v)); break; }
        case 'dy': { const p = P(c.a, X), q = P(c.b, X); R.push(Math.abs(q[1] - p[1]) - Math.abs(v)); break; }
        case 'mid': { const p = P(c.a, X); const [a, b] = S(c.b, X); R.push(p[0] - (a[0] + b[0]) / 2, p[1] - (a[1] + b[1]) / 2); break; }
        case 'tan': { const [a, b] = S(c.a, X); const q = P(c.b, X); const ux = b[0] - a[0], uy = b[1] - a[1], l = Math.hypot(ux, uy) || 1e-9; R.push(Math.abs((q[0] - a[0]) * uy - (q[1] - a[1]) * ux) / l - D(c.b, X) / 2); break; }
      }
    });
    return R;
  };
  const n = L.n;
  const lm = (x, full, iters) => {
  let r = full(x); let f = r.reduce((s, v) => s + v * v, 0); let lam = 1e-3;
  const jac = (X, r0) => { const J = []; const h = 1e-6; for (let j = 0; j < n; j++) { const s = X[j]; X[j] = s + h; const r1 = full(X); X[j] = s; J.push(r1.map((v, i) => (v - r0[i]) / h)); } return J; }; // column-major
  for (let it = 0; it < iters && f > 1e-20; it++) {
    const J = jac(x, r); const m = r.length;
    const A = Array.from({ length: n }, () => new Float64Array(n)), g = new Float64Array(n);
    for (let a = 0; a < n; a++) { const Ja = J[a]; let s = 0; for (let i = 0; i < m; i++) s += Ja[i] * r[i]; g[a] = s; for (let b = a; b < n; b++) { const Jb = J[b]; let t = 0; for (let i = 0; i < m; i++) t += Ja[i] * Jb[i]; A[a][b] = A[b][a] = t; } }
    let improved = false;
    for (let tries = 0; tries < 8; tries++) {
      const M = A.map((row, i) => { const q = Float64Array.from(row); q[i] += lam * (row[i] + 1e-6); return q; });
      const d = gauss(M, Array.from(g, v => -v)); if (!d) { lam *= 10; continue; }
      const xn = x.map((v, i) => v + d[i]); const rn = full(xn); const fn = rn.reduce((s, v) => s + v * v, 0);
      if (fn < f) { x = xn; r = rn; f = fn; lam = Math.max(1e-9, lam / 5); improved = true; break; }
      lam *= 10;
    }
    if (!improved) break;
  }
  return x;
  };
  // Phase 1: satisfy constraints (and the drag target) while moving as little as possible; phase 2: constraints only.
  const x0 = Float64Array.from(x); const drag = opts.drag;
  x = lm(x, X => { const R = resid(X); if (drag) { const p = P(drag.ref, X); R.push((p[0] - drag.x) * drag.w, (p[1] - drag.y) * drag.w); } for (let i = 0; i < n; i++) R.push((X[i] - x0[i]) * 0.02); return R; }, 40);
  x = lm(x, resid, 60);
  const res = Math.sqrt(resid(x).reduce((s, v) => s + v * v, 0));
  let dof = null;
  if (opts.dof !== false) { // rank of the constraint Jacobian
    const r0 = resid(x); const m = r0.length; const J = []; const h = 1e-6;
    for (let j = 0; j < n; j++) { const s = x[j]; x[j] = s + h; const r1 = resid(x); x[j] = s; J.push(r1.map((v, i) => (v - r0[i]) / h)); }
    dof = n - rank(J, n, m);
  }
  return { ents: unpack(ents, L, x), ok: res < 1e-4, dof, res, cons };
}

function gauss(M, b) {
  const n = b.length;
  for (let c = 0; c < n; c++) {
    let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-14) return null;
    [M[c], M[p]] = [M[p], M[c]]; [b[c], b[p]] = [b[p], b[c]];
    for (let r = c + 1; r < n; r++) { const k = M[r][c] / M[c][c]; if (!k) continue; for (let j = c; j < n; j++) M[r][j] -= k * M[c][j]; b[r] -= k * b[c]; }
  }
  const x = new Array(n); for (let r = n - 1; r >= 0; r--) { let s = b[r]; for (let j = r + 1; j < n; j++) s -= M[r][j] * x[j]; x[r] = s / M[r][r]; }
  return x;
}
function rank(Jcols, n, m) { // Jcols: n columns of length m
  const A = []; for (let i = 0; i < m; i++) { const row = new Float64Array(n); for (let j = 0; j < n; j++) row[j] = Jcols[j][i]; A.push(row); }
  let rk = 0; const used = new Array(m).fill(false);
  for (let c = 0; c < n; c++) {
    let p = -1, best = 1e-7; for (let r = 0; r < m; r++) if (!used[r] && Math.abs(A[r][c]) > best) { best = Math.abs(A[r][c]); p = r; }
    if (p < 0) continue; used[p] = true; rk++;
    for (let r = 0; r < m; r++) if (r !== p) { const k = A[r][c] / A[p][c]; if (k) for (let j = c; j < n; j++) A[r][j] -= k * A[p][j]; }
  }
  return rk;
}

// Keep constraint references valid after editing the sketch.
export function remapCons(cons, fn) { // fn(ref) -> new ref or null to drop
  const out = [];
  for (const c of cons || []) { const a = fn(c.a); const b = c.b ? fn(c.b) : null; if (!a || (c.b && !b)) continue; out.push({ ...c, a, b: c.b ? b : undefined }); }
  return out;
}
