// 2D sketcher: polylines with per-corner fillets, rectangles, circles; drag, snap, dimension by typing, trace an image.
import { sketchLoops } from './kernel.js';
import { solveSketch, CONS, remapCons, valid } from './solver.js';

const $ = s => document.querySelector(s);
const clone = o => JSON.parse(JSON.stringify(o));
const fmt = v => (Math.round(v * 1000) / 1000).toString();

export function openSketch({ sk, revolve, title, onDone, ev }) {
  const modal = $('#mSketch'), cv = $('#skc'), side = $('#skPts');
  $('#skT').textContent = title;
  let ents = clone(sk.ents || []);
  for (const e of ents) if (e.t === 'poly') e.pts = e.pts.map(p => [p[0], p[1], p[2] || 0]);
  let tool = 'select', snap = 1, sel = null, draft = null, hover = null;
  let cons = clone(sk.cons || []), picks = [], stat = { dof: null, ok: true };
  const evx = v => { try { return ev ? ev(v) : parseFloat(v); } catch (e) { return NaN; } };
  const solve = drag => { if (!cons.length) { stat = { dof: null, ok: true }; return; } const r = solveSketch(ents, cons, evx, drag ? { drag } : {}); ents = r.ents.map((e, k) => e.t === 'poly' ? { ...e, pts: e.pts.map(p => [+p[0].toFixed(6), +p[1].toFixed(6), p[2]]) } : { ...e, c: [+e.c[0].toFixed(6), +e.c[1].toFixed(6)], d: +e.d.toFixed(6) }); stat = { dof: r.dof, ok: r.ok }; };
  const V = { s: 4, ox: 0, oy: 0 }; // px per mm, origin in px
  let img = null, imgW = parseFloat($('#skImgW').value) || 100, imgO = 0.5;
  const ctx = cv.getContext('2d');
  const hist = []; const push = () => { hist.push(JSON.stringify({ ents, cons })); if (hist.length > 80) hist.shift(); };

  // ----- tools bar -----
  const bar = $('#skTools');
  const TOOLS = [['select', 'Select'], ['line', 'Line'], ['rect', 'Rectangle'], ['circle', 'Circle'], ['fillet', 'Fillet'], ['dim', 'Dimension'], ['relate', 'Relations']];
  bar.innerHTML = TOOLS.map(t => `<button data-tool="${t[0]}">${t[1]}</button>`).join('') + '<button data-tool="undo">Undo</button>';
  const setTool = t => { if (t === 'undo') { if (hist.length) { const h = JSON.parse(hist.pop()); ents = h.ents; cons = h.cons; sel = null; picks = []; draft = null; solve(); refresh(); } return; } finishDraft(); tool = t; picks = []; sel = null; for (const b of bar.children) b.classList.toggle('on', b.dataset.tool === t); refresh(); };
  bar.onclick = e => { const b = e.target.closest('button'); if (b) setTool(b.dataset.tool); };

  const sz = () => { const r = cv.getBoundingClientRect(); const d = devicePixelRatio || 1; cv.width = r.width * d; cv.height = r.height * d; ctx.setTransform(d, 0, 0, d, 0, 0); return r; };
  const toS = (x, y) => [V.ox + x * V.s, V.oy - y * V.s];
  const toW = (px, py) => [(px - V.ox) / V.s, (V.oy - py) / V.s];
  const sn = v => snap ? Math.round(v / snap) * snap : Math.round(v * 1000) / 1000;
  function fit() {
    const r = sz(); const L = sketchLoops({ ents }).flat(); if (draft && draft.pts) L.push(...draft.pts);
    if (!L.length) L.push([-20, -20], [20, 20]);
    if (revolve) L.push([0, 0]);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity; for (const p of L) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); y0 = Math.min(y0, p[1]); y1 = Math.max(y1, p[1]); }
    const w = Math.max(10, x1 - x0), h = Math.max(10, y1 - y0);
    V.s = Math.min(r.width / (w * 1.4), r.height / (h * 1.4)); V.ox = r.width / 2 - (x0 + x1) / 2 * V.s; V.oy = r.height / 2 + (y0 + y1) / 2 * V.s; draw();
  }
  function gridStep() { const raw = 40 / V.s; const st = [0.1, 0.5, 1, 2, 5, 10, 20, 50, 100, 200]; return st.find(s => s >= raw) || 500; }
  const probe = document.createElement('i'); probe.style.display = 'none'; document.body.append(probe);
  const cssCache = {}; const css = n => cssCache[n] || (probe.style.color = `var(${n})`, cssCache[n] = getComputedStyle(probe).color);
  function draw() {
    const r = cv.getBoundingClientRect(); const W = r.width, H = r.height;
    ctx.clearRect(0, 0, W, H);
    if (img) { const [ix, iy] = toS(-imgW / 2, imgW * img.height / img.width / 2); ctx.globalAlpha = imgO; ctx.drawImage(img, ix, iy, imgW * V.s, imgW * img.height / img.width * V.s); ctx.globalAlpha = 1; }
    const st = gridStep(); const [wx0, wy1] = toW(0, 0), [wx1, wy0] = toW(W, H);
    ctx.lineWidth = 1;
    for (let x = Math.floor(wx0 / st) * st; x <= wx1; x += st) { const [px] = toS(x, 0); ctx.strokeStyle = Math.abs(x / (st * 5) - Math.round(x / (st * 5))) < 1e-6 ? 'rgba(128,140,155,.35)' : 'rgba(128,140,155,.14)'; ctx.beginPath(); ctx.moveTo(px, 0); ctx.lineTo(px, H); ctx.stroke(); }
    for (let y = Math.floor(wy0 / st) * st; y <= wy1; y += st) { const [, py] = toS(0, y); ctx.strokeStyle = Math.abs(y / (st * 5) - Math.round(y / (st * 5))) < 1e-6 ? 'rgba(128,140,155,.35)' : 'rgba(128,140,155,.14)'; ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke(); }
    const [ox, oy] = toS(0, 0);
    ctx.strokeStyle = '#e0524a'; ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(W, oy); ctx.stroke();
    ctx.strokeStyle = revolve ? '#4a8fe0' : '#4cbf6e'; ctx.setLineDash(revolve ? [8, 5] : []); ctx.beginPath(); ctx.moveTo(ox, 0); ctx.lineTo(ox, H); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = css('--mute'); ctx.font = '12px "IBM Plex Mono",monospace'; ctx.fillText(revolve ? 'axis' : 'Y', ox + 5, 14); ctx.fillText('X', W - 14, oy - 5);
    ctx.fillText(`grid ${st} mm`, 8, H - 8);
    // profile fill
    const loops = sketchLoops({ ents });
    ctx.beginPath(); for (const l of loops) { l.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); }
    ctx.fillStyle = 'rgba(90,156,240,.18)'; ctx.fill('evenodd'); ctx.strokeStyle = css('--acc'); ctx.lineWidth = 2; ctx.stroke();
    // construction polygon + vertices
    ents.forEach((e, ei) => {
      const isSel = sel && sel.e === ei;
      if (e.t === 'poly') {
        ctx.setLineDash([3, 4]); ctx.lineWidth = 1; ctx.strokeStyle = 'rgba(128,140,155,.6)'; ctx.beginPath();
        e.pts.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.closePath(); ctx.stroke(); ctx.setLineDash([]);
        e.pts.forEach((p, i) => {
          const q = e.pts[(i + 1) % e.pts.length]; const [x1, y1] = toS(p[0], p[1]), [x2, y2] = toS(q[0], q[1]);
          if (isSel && sel.k === 'seg' && sel.i === i) { ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); }
          if (isSel || ents.length === 1) { const L = Math.hypot(q[0] - p[0], q[1] - p[1]); if (L > 0 && Math.hypot(x2 - x1, y2 - y1) > 46) { ctx.fillStyle = css('--ink'); ctx.font = '11.5px "IBM Plex Mono",monospace'; ctx.textAlign = 'center'; const nx = -(y2 - y1), ny = x2 - x1, nl = Math.hypot(nx, ny); ctx.fillText(fmt(L), (x1 + x2) / 2 + nx / nl * 12, (y1 + y2) / 2 + ny / nl * 12 + 4); ctx.textAlign = 'start'; } }
        });
        e.pts.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); const s = isSel && sel.k === 'pt' && sel.i === i; ctx.fillStyle = s ? '#ff7a1a' : css('--panel'); ctx.strokeStyle = s ? '#ff7a1a' : css('--acc'); ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, s ? 6 : 4.5, 0, 7); ctx.fill(); ctx.stroke(); if (p[2] > 0) { ctx.fillStyle = css('--mute'); ctx.font = '11px "IBM Plex Mono",monospace'; ctx.fillText('R' + fmt(p[2]), x + 7, y - 7); } });
      } else if (e.t === 'circle') {
        const [x, y] = toS(e.c[0], e.c[1]); ctx.strokeStyle = isSel ? '#ff7a1a' : css('--acc'); ctx.lineWidth = isSel ? 3 : 1.5;
        ctx.beginPath(); ctx.arc(x, y, e.d / 2 * V.s, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(x - 5, y); ctx.lineTo(x + 5, y); ctx.moveTo(x, y - 5); ctx.lineTo(x, y + 5); ctx.stroke();
        ctx.fillStyle = css('--ink'); ctx.font = '11.5px "IBM Plex Mono",monospace'; ctx.fillText('Ø' + fmt(e.d), x + e.d / 2 * V.s * 0.72 + 4, y - e.d / 2 * V.s * 0.72 - 4);
      }
    });
    // relations and dimensions
    const Pw = r => r.k === 'org' ? [0, 0] : r.k === 'ctr' || r.k === 'circ' ? ents[r.e].c : ents[r.e].pts[r.i];
    const Sw = r => { const e = ents[r.e]; return [e.pts[r.i], e.pts[(r.i + 1) % e.pts.length]]; };
    const tag = (x, y, t, dim) => { ctx.font = (dim ? '600 ' : '') + '11.5px "IBM Plex Mono",monospace'; const w = ctx.measureText(t).width + 8; ctx.fillStyle = dim ? 'rgba(255,122,26,.92)' : css('--panel'); ctx.strokeStyle = dim ? 'transparent' : css('--line'); ctx.lineWidth = 1; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(x - w / 2, y - 9, w, 18, 4) : ctx.rect(x - w / 2, y - 9, w, 18); ctx.fill(); ctx.stroke(); ctx.fillStyle = dim ? '#fff' : css('--ink'); ctx.textAlign = 'center'; ctx.fillText(t, x, y + 4); ctx.textAlign = 'start'; };
    const segMid = (r, off) => { const [p, q] = Sw(r); const [x1, y1] = toS(p[0], p[1]), [x2, y2] = toS(q[0], q[1]); const nx = -(y2 - y1), ny = x2 - x1, nl = Math.hypot(nx, ny) || 1; return [(x1 + x2) / 2 + nx / nl * off, (y1 + y2) / 2 + ny / nl * off]; };
    const placed = {};
    cons.forEach(c => {
      if (!valid(c.a, ents) || (c.b && !valid(c.b, ents))) return;
      const D = CONS[c.t]; const val = D.dim ? (/^-?[\d.]+$/.test(String(c.v)) ? fmt(+c.v) : `${c.v}=${fmt(evx(c.v))}`) : '';
      if (c.t === 'len') { const [x, y] = segMid(c.a, -16); tag(x, y, val, true); return; }
      if (c.t === 'ang') { const [x, y] = segMid(c.a, -16); tag(x, y, val + '°', true); return; }
      if (c.t === 'dia') { const e = ents[c.a.e]; const [x, y] = toS(e.c[0] + e.d / 2 * 0.71, e.c[1] + e.d / 2 * 0.71); tag(x + 14, y - 10, 'Ø' + val, true); return; }
      if (c.t === 'dist' || c.t === 'dx' || c.t === 'dy') {
        const p = Pw(c.a), q = Pw(c.b); let a = toS(p[0], p[1]), b = toS(q[0], q[1]);
        if (c.t === 'dx') b = [b[0], a[1]]; if (c.t === 'dy') b = [a[0], b[1]];
        ctx.setLineDash([4, 3]); ctx.strokeStyle = 'rgba(255,122,26,.9)'; ctx.lineWidth = 1; ctx.beginPath(); ctx.moveTo(a[0], a[1]); ctx.lineTo(b[0], b[1]); ctx.stroke(); ctx.setLineDash([]);
        tag((a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - (c.t === 'dx' ? 12 : 0), val, true); return;
      }
      if (c.t === 'ang2') { const [x, y] = segMid(c.b, 18); tag(x, y, val + '°', true); return; }
      let x, y; if (c.a.k === 'seg') [x, y] = segMid(c.a, 16); else { const p = Pw(c.a); [x, y] = toS(p[0], p[1]); x += 14; y += 14; }
      const key = Math.round(x / 8) + ',' + Math.round(y / 8); placed[key] = (placed[key] || 0) + 1; x += (placed[key] - 1) * 20;
      tag(x, y, D.sym, false);
      if (c.b && c.b.k === 'seg') { const [x2, y2] = segMid(c.b, 16); tag(x2, y2, D.sym, false); }
    });
    for (const p of picks) {
      ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 3.5;
      if (p.k === 'seg' && valid(p, ents)) { const [a, b] = Sw(p); const A = toS(a[0], a[1]), B = toS(b[0], b[1]); ctx.beginPath(); ctx.moveTo(...A); ctx.lineTo(...B); ctx.stroke(); }
      else if (p.k === 'circ' && valid(p, ents)) { const e = ents[p.e]; const [x, y] = toS(e.c[0], e.c[1]); ctx.beginPath(); ctx.arc(x, y, e.d / 2 * V.s, 0, 7); ctx.stroke(); }
      else if (valid(p, ents)) { const q = Pw(p); const [x, y] = toS(q[0], q[1]); ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(x, y, 7, 0, 7); ctx.fill(); }
    }
    if (cons.length) { const t = !stat.ok ? 'Conflict' : stat.dof === 0 ? 'Fully defined' : `${stat.dof} DOF`; ctx.font = '600 12px "IBM Plex Sans",sans-serif'; const w = ctx.measureText(t).width + 16; ctx.fillStyle = !stat.ok ? '#d9534a' : stat.dof === 0 ? '#2f9e5b' : '#c98a1b'; ctx.beginPath(); ctx.roundRect ? ctx.roundRect(W - w - 8, 8, w, 22, 11) : ctx.rect(W - w - 8, 8, w, 22); ctx.fill(); ctx.fillStyle = '#fff'; ctx.fillText(t, W - w, 23); }
    // draft
    if (draft) {
      ctx.strokeStyle = '#ff7a1a'; ctx.lineWidth = 2; ctx.beginPath();
      const pts = draft.t === 'line' ? [...draft.pts, hover].filter(Boolean) : draft.t === 'rect' && hover ? [draft.a, [hover[0], draft.a[1]], hover, [draft.a[0], hover[1]], draft.a] : [];
      pts.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }); ctx.stroke();
      if (draft.t === 'circle' && hover) { const [x, y] = toS(draft.c[0], draft.c[1]); ctx.beginPath(); ctx.arc(x, y, Math.hypot(hover[0] - draft.c[0], hover[1] - draft.c[1]) * V.s, 0, 7); ctx.stroke(); }
      for (const p of draft.pts || []) { const [x, y] = toS(p[0], p[1]); ctx.fillStyle = '#ff7a1a'; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); }
    }
    if (hover && tool !== 'select') { const [x, y] = toS(hover[0], hover[1]); ctx.fillStyle = css('--mute'); ctx.font = '11.5px "IBM Plex Mono",monospace'; ctx.fillText(`${fmt(hover[0])}, ${fmt(hover[1])}`, x + 10, y + 18); }
  }

  // ----- hit testing -----
  function hit(px, py) {
    let best = null, bd = 14;
    { const [ox, oy] = toS(0, 0); const d = Math.hypot(ox - px, oy - py); if (d < 10) { bd = d; best = { k: 'org' }; } }
    ents.forEach((e, ei) => {
      if (e.t === 'poly') e.pts.forEach((p, i) => { const [x, y] = toS(p[0], p[1]); const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = { e: ei, k: 'pt', i }; } });
      else { const [x, y] = toS(e.c[0], e.c[1]); const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = { e: ei, k: 'ctr' }; } }
    });
    if (best && best.k !== 'org') return best; const orgHit = best; bd = 9;
    ents.forEach((e, ei) => {
      if (e.t === 'poly') e.pts.forEach((p, i) => { const q = e.pts[(i + 1) % e.pts.length]; const [x1, y1] = toS(p[0], p[1]), [x2, y2] = toS(q[0], q[1]); const dx = x2 - x1, dy = y2 - y1, l2 = dx * dx + dy * dy || 1; let t = ((px - x1) * dx + (py - y1) * dy) / l2; t = Math.max(0, Math.min(1, t)); const d = Math.hypot(px - x1 - t * dx, py - y1 - t * dy); if (d < bd) { bd = d; best = { e: ei, k: 'seg', i, t }; } });
      else { const [x, y] = toS(e.c[0], e.c[1]); const d = Math.abs(Math.hypot(x - px, y - py) - e.d / 2 * V.s); if (d < bd) { bd = d; best = { e: ei, k: 'circ' }; } }
    });
    return orgHit || best;
  }
  function snapPt(px, py, exclude) {
    let [x, y] = toW(px, py);
    let best = null, bd = 10; // snap to existing vertices
    ents.forEach((e, ei) => { if (e.t === 'poly') e.pts.forEach((p, i) => { if (exclude && exclude.e === ei && exclude.i === i) return; const [sx, sy] = toS(p[0], p[1]); const d = Math.hypot(sx - px, sy - py); if (d < bd) { bd = d; best = [p[0], p[1]]; } }); });
    for (const p of draft?.pts || []) { const [sx, sy] = toS(p[0], p[1]); const d = Math.hypot(sx - px, sy - py); if (d < bd) { bd = d; best = [p[0], p[1]]; } }
    if (best) return best;
    x = sn(x); y = sn(y);
    const last = draft?.t === 'line' ? draft.pts[draft.pts.length - 1] : null; // horizontal/vertical inference
    if (last) { if (Math.abs((y - last[1]) * V.s) < 7) y = last[1]; if (Math.abs((x - last[0]) * V.s) < 7) x = last[0]; }
    if (revolve) x = Math.max(0, x);
    return [x, y];
  }

  function finishDraft() {
    if (draft && draft.t === 'line' && draft.pts.length >= 3) { push(); ents.push({ t: 'poly', pts: draft.pts.map(p => [p[0], p[1], 0]) }); sel = { e: ents.length - 1, k: 'ent' }; }
    draft = null;
  }

  // ----- pointer -----
  const ptrs = new Map(); let drag = null, pinch = null;
  cv.onpointerdown = e => {
    cv.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: V.s, ox: V.ox, oy: V.oy, cx: (a[0] + b[0]) / 2, cy: (a[1] + b[1]) / 2 }; drag = null; return; }
    const h = hit(e.offsetX, e.offsetY);
    if (tool === 'select' && h && (h.k === 'pt' || h.k === 'ctr')) { push(); drag = { kind: 'pt', h, moved: false, x: e.offsetX, y: e.offsetY }; sel = h; picks = [h]; refresh(); }
    else drag = { kind: 'pan', x: e.offsetX, y: e.offsetY, ox: V.ox, oy: V.oy, moved: false, h };
  };
  cv.onpointermove = e => {
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (pinch && ptrs.size === 2) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); const k = d / pinch.d; V.s = pinch.s * k; V.ox = pinch.cx - (pinch.cx - pinch.ox) * k; V.oy = pinch.cy - (pinch.cy - pinch.oy) * k; draw(); return; }
    hover = tool !== 'select' ? snapPt(e.offsetX, e.offsetY) : null;
    if (!drag) { draw(); return; }
    if (Math.hypot(e.offsetX - drag.x, e.offsetY - drag.y) > 4) drag.moved = true;
    if (drag.kind === 'pt' && drag.moved) {
      const p = snapPt(e.offsetX, e.offsetY, drag.h.k === 'pt' ? drag.h : null); const en = ents[drag.h.e];
      if (cons.length) solve({ ref: drag.h, x: p[0], y: p[1], w: 1 });
      else if (drag.h.k === 'pt') { en.pts[drag.h.i][0] = p[0]; en.pts[drag.h.i][1] = p[1]; } else en.c = [p[0], p[1]];
      draw(); inspector();
    } else if (drag.kind === 'pan' && drag.moved) { V.ox = drag.ox + e.offsetX - drag.x; V.oy = drag.oy + e.offsetY - drag.y; draw(); }
  };
  cv.onpointerup = e => {
    ptrs.delete(e.pointerId); if (pinch) { if (ptrs.size < 2) pinch = null; drag = null; return; }
    const d = drag; drag = null; if (!d) return;
    if (d.kind === 'pt') { if (!d.moved) hist.pop(); refresh(); return; }
    if (d.moved) return;
    tap(e.offsetX, e.offsetY, d.h);
  };
  cv.onwheel = e => { e.preventDefault(); const k = Math.exp(-e.deltaY * 0.0015); V.ox = e.offsetX - (e.offsetX - V.ox) * k; V.oy = e.offsetY - (e.offsetY - V.oy) * k; V.s *= k; draw(); };
  cv.ondblclick = () => { if (tool === 'line') { finishDraft(); refresh(); } };

  function tap(px, py, h) {
    const p = snapPt(px, py);
    if (tool === 'select') { sel = h && h.k !== 'org' ? h : null; picks = h ? [h] : []; refresh(); return; }
    if (tool === 'relate') { if (!h) { picks = []; } else { const same = picks.findIndex(q => JSON.stringify(q) === JSON.stringify(h)); if (same >= 0) picks.splice(same, 1); else { picks.push(h); if (picks.length > 2) picks.shift(); } } sel = null; refresh(); return; }
    if (tool === 'dim') {
      if (!h) { picks = []; refresh(); return; }
      const cur = (r) => { if (r.k === 'seg') { const e = ents[r.e], p = e.pts[r.i], q = e.pts[(r.i + 1) % e.pts.length]; return Math.hypot(q[0] - p[0], q[1] - p[1]); } return 0; };
      if (h.k === 'seg' && !picks.length) { addCons({ t: 'len', a: h, v: fmt(cur(h)) }, true); return; }
      if (h.k === 'circ' && !picks.length) { addCons({ t: 'dia', a: h, v: fmt(ents[h.e].d) }, true); return; }
      if (h.k === 'pt' || h.k === 'ctr' || h.k === 'org') {
        if (!picks.length) { picks = [h]; refresh(); return; }
        const a = picks[0], P = r => r.k === 'org' ? [0, 0] : r.k === 'ctr' ? ents[r.e].c : ents[r.e].pts[r.i]; const pa = P(a), pb = P(h);
        const dx = Math.abs(pb[0] - pa[0]), dy = Math.abs(pb[1] - pa[1]); const t = dy < 1e-6 ? 'dx' : dx < 1e-6 ? 'dy' : dx >= dy ? 'dx' : 'dy';
        picks = []; addCons({ t, a, b: h, v: fmt(t === 'dx' ? dx : dy) }, true); return;
      }
      if (h.k === 'seg' && picks.length && picks[0].k === 'seg') { const A = picks[0]; picks = []; addCons({ t: 'ang2', a: A, b: h, v: '90' }, true); return; }
      return;
    }
    if (tool === 'fillet') { if (h && h.k === 'pt') { sel = h; const pt = ents[h.e].pts[h.i]; if (!(pt[2] > 0)) { push(); pt[2] = Math.max(snap || 1, 1); } refresh(); setTimeout(() => { const i = side.querySelector('[data-k=r]'); i && (i.focus(), i.select()); }, 30); } return; }
    if (tool === 'line') {
      if (!draft) draft = { t: 'line', pts: [p] };
      else { const f = draft.pts[0]; if (draft.pts.length >= 3 && Math.hypot((p[0] - f[0]) * V.s, (p[1] - f[1]) * V.s) < 12) { finishDraft(); } else draft.pts.push(p); }
      refresh(); return;
    }
    if (tool === 'rect') {
      if (!draft) { draft = { t: 'rect', a: p }; draw(); return; }
      const a = draft.a; draft = null; if (a[0] === p[0] || a[1] === p[1]) { draw(); return; }
      push(); ents.push({ t: 'poly', pts: [[a[0], a[1], 0], [p[0], a[1], 0], [p[0], p[1], 0], [a[0], p[1], 0]] }); sel = { e: ents.length - 1, k: 'ent' }; refresh(); return;
    }
    if (tool === 'circle') {
      if (!draft) { draft = { t: 'circle', c: p }; draw(); return; }
      const c = draft.c; draft = null; const d = 2 * Math.hypot(p[0] - c[0], p[1] - c[1]); if (d <= 0) { draw(); return; }
      push(); ents.push({ t: 'circle', c, d: +fmt(d) }); sel = { e: ents.length - 1, k: 'circ' }; refresh();
    }
  }

  function addCons(c, focus) {
    push(); if (c.t === 'fix') { const r = c.a; const p = r.k === 'ctr' ? ents[r.e].c : ents[r.e].pts[r.i]; c.x = p[0]; c.y = p[1]; }
    cons.push(c); solve(); if (!stat.ok) { toastS('That relation conflicts with existing ones — removed'); cons.pop(); solve(); }
    picks = []; refresh();
    if (focus && CONS[c.t].dim) setTimeout(() => { const ins = side.querySelectorAll('[data-cv]'); const i = ins[ins.length - 1]; i && (i.focus(), i.select()); }, 30);
  }
  function toastS(m) { const t = document.getElementById('toast'); if (t) { t.textContent = m; t.classList.add('show'); setTimeout(() => t.classList.remove('show'), 2600); } }
  function relOptions() {
    const k = picks.map(p => p.k).sort().join(','); const o = [];
    const isP = r => r.k === 'pt' || r.k === 'ctr' || r.k === 'org';
    if (picks.length === 1) { const p = picks[0]; if (p.k === 'seg') o.push('h', 'v', 'len', 'ang'); if (p.k === 'pt' || p.k === 'ctr') o.push('fix'); if (p.k === 'circ') o.push('dia'); }
    if (picks.length === 2) {
      const [a, b] = picks;
      if (a.k === 'seg' && b.k === 'seg') o.push('par', 'perp', 'eq', 'ang2');
      if (isP(a) && isP(b)) o.push('coin', 'hv', 'vv', 'dist', 'dx', 'dy');
      if (k === 'circ,circ') o.push('conc', 'eq');
      if (k === 'circ,seg') o.push('tan');
      if ((isP(a) && b.k === 'seg') || (isP(b) && a.k === 'seg')) o.push('mid');
    }
    return o;
  }
  function makeRel(t) {
    let [a, b] = picks; const isP = r => r.k === 'pt' || r.k === 'ctr' || r.k === 'org';
    if (t === 'tan' && a.k === 'circ') [a, b] = [b, a];
    if (t === 'mid' && a.k === 'seg') [a, b] = [b, a];
    if (t === 'conc') { a = { k: 'ctr', e: a.e }; b = { k: 'ctr', e: b.e }; }
    if (isP(a) && a.k === 'org' && b) [a, b] = [b, a];
    const P = r => r.k === 'org' ? [0, 0] : r.k === 'ctr' ? ents[r.e].c : ents[r.e].pts[r.i];
    let v;
    if (t === 'len') { const e = ents[a.e], p = e.pts[a.i], q = e.pts[(a.i + 1) % e.pts.length]; v = fmt(Math.hypot(q[0] - p[0], q[1] - p[1])); }
    if (t === 'ang') { const e = ents[a.e], p = e.pts[a.i], q = e.pts[(a.i + 1) % e.pts.length]; v = fmt(Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI); }
    if (t === 'dia') v = fmt(ents[a.e].d);
    if (t === 'ang2') v = '90';
    if (t === 'dist') { const p = P(a), q = P(b); v = fmt(Math.hypot(q[0] - p[0], q[1] - p[1])); }
    if (t === 'dx' || t === 'dy') { const p = P(a), q = P(b); v = fmt(Math.abs(q[t === 'dx' ? 0 : 1] - p[t === 'dx' ? 0 : 1])); }
    addCons({ t, a, b, v }, true);
  }
  const refName = r => r.k === 'org' ? 'origin' : r.k === 'pt' ? `corner ${r.e + 1}.${r.i + 1}` : r.k === 'seg' ? `line ${r.e + 1}.${r.i + 1}` : r.k === 'ctr' ? `centre ${r.e + 1}` : `circle ${r.e + 1}`;
  function consList() {
    if (!cons.length) return '<p class="note">No relations yet. Use Dimension and Relations to fully define the sketch.</p>';
    return '<div style="max-height:260px;overflow:auto">' + cons.map((c, i) => `<div class="f" style="grid-template-columns:minmax(0,1fr) ${CONS[c.t].dim ? '96px' : ''} 32px;margin:3px 0"><span style="font-size:13px">${CONS[c.t].label} <span class="note">${refName(c.a)}${c.b ? ' · ' + refName(c.b) : ''}</span></span>${CONS[c.t].dim ? `<input data-cv="${i}" value="${String(c.v).replace(/"/g, '&quot;')}" spellcheck="false" style="height:34px">` : ''}<button class="ib" data-cdel="${i}" aria-label="Delete relation">✕</button></div>`).join('') + '</div>';
  }
  function remapDelPt(e, i, n) { cons = remapCons(cons, r => { if (r.k === 'org' || r.e !== e) return r; if (r.k === 'pt') return r.i === i ? null : { ...r, i: r.i > i ? r.i - 1 : r.i }; if (r.k === 'seg') { if (r.i === i || r.i === (i - 1 + n) % n) return null; return { ...r, i: r.i > i ? r.i - 1 : r.i }; } return r; }); }
  function remapDelEnt(e) { cons = remapCons(cons, r => r.k === 'org' ? r : r.e === e ? null : { ...r, e: r.e > e ? r.e - 1 : r.e }); }
  function remapSplit(e, i) { cons = remapCons(cons, r => { if (r.k === 'org' || r.e !== e) return r; if (r.k === 'pt') return { ...r, i: r.i > i ? r.i + 1 : r.i }; if (r.k === 'seg') return r.i === i ? null : { ...r, i: r.i > i ? r.i + 1 : r.i }; return r; }); }

  // ----- inspector -----
  const row = (label, k, v, extra = '') => `<div class="f"><label>${label}</label><input data-k="${k}" inputmode="decimal" value="${fmt(v)}" ${extra}></div>`;
  function inspector() {
    let h = '';
    if (draft && draft.t === 'line') h += `<p class="note">Drawing a line: ${draft.pts.length} point${draft.pts.length === 1 ? '' : 's'}. Tap the first point or double-click to close.</p><button class="btn pri" id="skFinish" ${draft.pts.length < 3 ? 'disabled' : ''}>Close outline</button>`;
    else if (!sel) h += `<p class="note">${ents.length} outline${ents.length === 1 ? '' : 's'}. Outlines inside another outline become holes. Pick a tool above, or tap a corner, line or circle to edit it.</p>`;
    else {
      const e = ents[sel.e];
      if (e.t === 'poly' && sel.k === 'pt') { const p = e.pts[sel.i]; h += `<h2 style="font-size:13px">Corner ${sel.i + 1}</h2>` + row('X', 'x', p[0]) + row('Y', 'y', p[1]) + row('Fillet R', 'r', p[2] || 0); }
      else if (e.t === 'poly' && sel.k === 'seg') {
        const p = e.pts[sel.i], q = e.pts[(sel.i + 1) % e.pts.length]; const L = Math.hypot(q[0] - p[0], q[1] - p[1]); const A = Math.atan2(q[1] - p[1], q[0] - p[0]) * 180 / Math.PI;
        h += `<h2 style="font-size:13px">Line ${sel.i + 1} → ${(sel.i + 1) % e.pts.length + 1}</h2>` + row('Length', 'len', L, 'data-focus') + row('Angle °', 'ang', A) +
          `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0"><button class="btn" data-act="hz">Horizontal</button><button class="btn" data-act="vt">Vertical</button><button class="btn" data-act="split">Split</button></div><p class="note">Changing length or angle moves the end corner.</p>`;
      } else if (e.t === 'circle') h += `<h2 style="font-size:13px">Circle</h2>` + row('Centre X', 'cx', e.c[0]) + row('Centre Y', 'cy', e.c[1]) + row('Diameter', 'd', e.d, 'data-focus');
      else h += `<p class="note">Outline selected.</p>`;
      h += `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px">${sel.k === 'pt' ? '<button class="btn" data-act="delpt">Delete corner</button>' : ''}<button class="btn" data-act="delent">Delete outline</button></div>`;
    }
    const st = !cons.length ? '' : !stat.ok ? '<div class="errbox">Relations conflict. Delete the last one you added.</div>' : stat.dof === 0 ? '<div class="verdict good" style="margin:8px 0">Fully defined</div>' : `<div class="verdict mid" style="margin:8px 0">Under-defined: ${stat.dof} degree${stat.dof === 1 ? '' : 's'} of freedom</div>`;
    if (tool === 'relate' || (tool === 'dim' && picks.length)) {
      const opts = relOptions();
      h = (tool === 'relate' ? `<p class="note">Selected: ${picks.length ? picks.map(refName).join(' + ') : 'nothing'}. Tap one or two items (lines, corners, circles, the origin).</p>` : `<p class="note">Tap a second point to dimension from ${refName(picks[0])}.</p>`) +
        (tool === 'relate' && opts.length ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0">${opts.map(t => `<button class="btn" data-rel="${t}">${CONS[t].label}</button>`).join('')}</div>` : '') + h;
    }
    h += st + `<div class="grp">Relations and dimensions</div>` + consList() + `<p class="note" style="margin-top:10px">Dimension values accept variables, e.g. <span class="mono">L/2</span>. Snap: grid and existing corners.</p>`;
    side.innerHTML = h;
    const fin = $('#skFinish'); if (fin) fin.onclick = () => { finishDraft(); refresh(); };
  }
  side.onchange = e => {
    if (e.target.dataset.cv !== undefined) { const c = cons[+e.target.dataset.cv]; push(); const old = c.v; c.v = e.target.value.trim(); if (!isFinite(evx(c.v))) { toastS('That value is not a number'); c.v = old; } solve(); if (!stat.ok) { toastS('That value cannot be met with the other relations'); c.v = old; solve(); } refresh(); keepVisible(); return; }
    const k = e.target.dataset.k; if (!k || !sel) return; const v = parseFloat(e.target.value); if (!isFinite(v)) return;
    push(); const en = ents[sel.e];
    if (sel.k === 'pt') { const p = en.pts[sel.i]; if (k === 'x') p[0] = revolve ? Math.max(0, v) : v; if (k === 'y') p[1] = v; if (k === 'r') p[2] = Math.max(0, v); }
    else if (sel.k === 'seg') {
      const p = en.pts[sel.i], q = en.pts[(sel.i + 1) % en.pts.length]; let L = Math.hypot(q[0] - p[0], q[1] - p[1]), A = Math.atan2(q[1] - p[1], q[0] - p[0]);
      if (k === 'len' && v > 0) L = v; if (k === 'ang') A = v * Math.PI / 180;
      q[0] = +fmt(p[0] + L * Math.cos(A)); q[1] = +fmt(p[1] + L * Math.sin(A)); if (revolve) q[0] = Math.max(0, q[0]);
    } else if (en.t === 'circle') { if (k === 'cx') en.c[0] = v; if (k === 'cy') en.c[1] = v; if (k === 'd' && v > 0) en.d = v; }
    solve(); refresh();
  };
  side.onclick = e => {
    const rb = e.target.closest('[data-rel]'); if (rb) { makeRel(rb.dataset.rel); return; }
    const cd = e.target.closest('[data-cdel]'); if (cd) { push(); cons.splice(+cd.dataset.cdel, 1); solve(); refresh(); return; }
    const a = e.target.closest('[data-act]')?.dataset.act; if (!a || !sel) return; const en = ents[sel.e]; push();
    if (a === 'delent') { remapDelEnt(sel.e); ents.splice(sel.e, 1); sel = null; }
    else if (a === 'delpt') { const n0 = en.pts.length; remapDelPt(sel.e, sel.i, n0); en.pts.splice(sel.i, 1); if (en.pts.length < 3) { remapDelEnt(sel.e); ents.splice(sel.e, 1); } sel = null; }
    else if (a === 'hz' || a === 'vt') { hist.pop(); picks = [sel]; makeRel(a === 'hz' ? 'h' : 'v'); return; }
    else if (a === 'split') { remapSplit(sel.e, sel.i); const p = en.pts[sel.i], q = en.pts[(sel.i + 1) % en.pts.length]; en.pts.splice(sel.i + 1, 0, [+fmt((p[0] + q[0]) / 2), +fmt((p[1] + q[1]) / 2), 0]); sel = { e: sel.e, k: 'pt', i: sel.i + 1 }; }
    refresh();
  };
  function refresh() { draw(); inspector(); }
  function keepVisible() { const r = cv.getBoundingClientRect(); const out = sketchLoops({ ents }).flat().some(p => { const [x, y] = toS(p[0], p[1]); return x < 10 || y < 10 || x > r.width - 10 || y > r.height - 10; }); if (out) fit(); }
  solve();

  // ----- header controls -----
  for (const b of $('#skSnap').children) { b.classList.toggle('on', +b.dataset.s === snap); b.onclick = () => { snap = +b.dataset.s; for (const c of $('#skSnap').children) c.classList.toggle('on', c === b); }; }
  $('#skFit').onclick = fit;
  $('#skDel').onclick = () => { if (!sel) return; const b = side.querySelector('[data-act=delpt]') || side.querySelector('[data-act=delent]'); b && b.click(); };
  $('#skClear').onclick = () => { push(); ents = []; cons = []; sel = null; picks = []; draft = null; solve(); refresh(); };
  $('#skImg').onclick = () => $('#fImg').click();
  $('#fImg').onchange = e => { const f = e.target.files[0]; if (!f) return; const im = new Image(); im.onload = () => { img = im; $('#skImgSet').style.display = 'block'; draw(); }; im.src = URL.createObjectURL(f); e.target.value = ''; };
  $('#skImgW').oninput = e => { imgW = parseFloat(e.target.value) || 100; draw(); };
  $('#skImgO').oninput = e => { imgO = e.target.value / 100; draw(); };
  const close = ok => {
    finishDraft();
    modal.classList.remove('show'); window.removeEventListener('keydown', key); window.removeEventListener('resize', fit);
    if (ok) onDone({ ...sk, shape: 'sketch', ents, cons });
  };
  $('#skOk').onclick = () => close(true); $('#skCancel').onclick = () => close(false);
  const key = e => {
    if (e.target.tagName === 'INPUT') { if (e.key === 'Enter') e.target.blur(); return; }
    if (e.key === 'Escape') { if (draft) { draft = null; refresh(); } else setTool('select'); }
    if (e.key === 'Delete' || e.key === 'Backspace') $('#skDel').click();
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); setTool('undo'); }
    const m = { l: 'line', r: 'rect', c: 'circle', f: 'fillet', d: 'dim', s: 'select', k: 'relate' }[e.key]; if (m && !e.ctrlKey && !e.metaKey) setTool(m);
  };
  window.addEventListener('keydown', key); window.addEventListener('resize', fit);
  window.__sk = { toS, get ents() { return ents; }, get cons() { return cons; }, get stat() { return stat; } };
  modal.classList.add('show'); setTool(ents.length ? 'select' : 'line'); requestAnimationFrame(fit);
}
