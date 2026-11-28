import * as THREE from 'three';
import { Viewer, geoFromMesh, edgesFrom } from './viewer.js';
import { evalExpr, resolveVars, SCREWS, COARSE } from './kernel.js';
import { DEFS, GROUPS, icon, SHAPE_OPTS, SKETCH_FIELDS, feat, newPart, partDoc, TEMPLATES, sampleProject, MATERIALS, PRINTERS, uid } from './defs.js';
import { openSketch } from './sketch.js';
import { edgeData, composeSheet, sheetSVG, sheetPNG, sheetCanvas, SHEETS, scaleLabel, findHoles } from './dwg.js';
import { stl, threeMF, readSTL, readDXF, saveFile, b64, pdfFromJpeg } from './io.js';

{
const $ = s => document.querySelector(s), $$ = s => [...document.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fx = (v, d = 1) => (isFinite(v) ? (+v).toFixed(d) : '—');
const UF = () => P.units === 'in' ? 25.4 : 1, UL = () => P.units === 'in' ? 'in' : 'mm';
const L = (mm, d = 1) => fx(mm / UF(), P.units === 'in' ? d + 2 : d);
const narrow = () => matchMedia('(max-width:860px)').matches;
let toastT; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 3200); };

// ---------------- state ----------------
let P = null; let blobs = {}; let mode = 'part'; let sel = null; let asmSel = null; let rollback = null; let showTool = true;
const tabFor = { part: 'tree', asm: 'comp', dwg: 'dset', bom: 'bset' };
let undoS = [], redoS = [], last = '';
const part = () => P.parts.find(p => p.id === P.active) || P.parts[0];
// ---- configurations: the live doc holds the active configuration; others are stored as variable values + suppressed ids
const cfgs = pt => pt.kind === 'mesh' ? ['Default'] : (pt.doc.configs || []).map(c => c.name).length ? pt.doc.configs.map(c => c.name) : ['Default'];
const activeCfg = pt => pt.kind === 'mesh' ? 'Default' : (pt.doc.configs?.[pt.doc.cfg || 0]?.name || 'Default');
function storeCfg(d) { if (!d.configs?.length) return; const c = d.configs[d.cfg || 0]; c.vars = Object.fromEntries(d.vars.map(v => [v.name, v.expr])); c.off = d.features.filter(f => f.off).map(f => f.id); }
function docFor(pt, cfg) {
  if (pt.kind === 'mesh' || !cfg || cfg === activeCfg(pt) || !pt.doc.configs) return pt.doc;
  const c = pt.doc.configs.find(x => x.name === cfg); if (!c) return pt.doc;
  const d = JSON.parse(JSON.stringify(pt.doc)); const off = new Set(c.off || []);
  d.vars = d.vars.map(v => ({ ...v, expr: c.vars && v.name in c.vars ? c.vars[v.name] : v.expr })); d.features.forEach(f => { f.off = off.has(f.id); }); return d;
}
const cfgLabel = (pt, cfg) => cfgs(pt).length > 1 ? `${pt.name} (${cfg || activeCfg(pt)})` : pt.name;
const doc = () => part().doc;
const fOf = id => doc().features.find(f => f.id === id);

function snapshot() { return JSON.stringify(P); }
function commit() { if (P) for (const p of P.parts) if (p.doc?.configs?.length) storeCfg(p.doc); const s = snapshot(); if (s === last) return; if (last) undoS.push(last); if (undoS.length > 150) undoS.shift(); redoS = []; last = s; save(); updUndo(); }
function restore(s) { P = JSON.parse(s); last = s; if (!fOf(sel)) sel = null; save(); updUndo(); renderAll(); }
function undo() { if (!undoS.length) return; redoS.push(last); restore(undoS.pop()); }
function redo() { if (!redoS.length) return; undoS.push(last); restore(redoS.pop()); }
function updUndo() { $('#bUndo').disabled = !undoS.length; $('#bRedo').disabled = !redoS.length; }
function serialize(withBlobs) {
  const o = JSON.parse(JSON.stringify(P));
  if (withBlobs) { o.blobs = {}; for (const k in blobs) if (usedBlob(k)) o.blobs[k] = b64.enc(new Uint8Array(blobs[k].buffer, blobs[k].byteOffset, blobs[k].byteLength)); }
  return JSON.stringify(o);
}
function usedBlob(k) { return P.parts.some(p => p.id === k || p.doc?.features?.some(f => f.id === k)); }
let saveT, warnedQuota = false;
function save() {
  clearTimeout(saveT); saveT = setTimeout(() => {
    try { localStorage.setItem('partstudio.project', serialize(true)); }
    catch (e) { try { localStorage.setItem('partstudio.project', serialize(false)); if (!warnedQuota) { warnedQuota = true; toast('Imported meshes are too big to keep in the browser. Use File → Save project.'); } } catch (e2) { } }
  }, 400);
}
function loadProject(json) {
  const o = typeof json === 'string' ? JSON.parse(json) : json;
  if (!o || !Array.isArray(o.parts) || !o.parts.length) throw new Error('This is not a Part Studio project');
  blobs = {}; for (const k in o.blobs || {}) { const u = b64.dec(o.blobs[k]); blobs[k] = new Float32Array(u.buffer); }
  delete o.blobs;
  o.asm = o.asm || { items: [] }; o.asm.mates = o.asm.mates || []; o.units = o.units || 'mm'; o.printer = o.printer || { name: 'Bambu Lab A1 mini', dims: [180, 180, 180] }; o.settings = { infill: 15, costKg: 25, currency: 'CAD', ...(o.settings || {}) };
  o.dwg = { src: 'asm', sheet: 'ANSI-B', scale: 'auto', drawnBy: '', notes: 'General tolerances: ISO 2768-m\nAll dimensions in mm', views: { front: true, top: true, right: true, iso: true }, ...(o.dwg || {}) };
  if (!o.parts.find(p => p.id === o.active)) o.active = o.parts[0].id;
  P = o; undoS = []; redoS = []; last = snapshot(); sel = null; asmSel = null; rollback = null; cache = {}; geoCache = {}; updUndo();
}

// ---------------- kernel ----------------
const K = {
  seq: 0, pending: new Map(),
  spawn() {
    this.w = window.__PS_WORKER ? new Worker(URL.createObjectURL(new Blob([window.__PS_WORKER], { type: 'text/javascript' }))) : new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });
    this.w.onmessage = e => { const p = this.pending.get(e.data.id); if (!p) return; this.pending.delete(e.data.id); e.data.fatal ? p.rej(new Error(e.data.fatal)) : p.res(e.data); };
    this.w.onerror = e => { e.preventDefault?.(); const m = 'Geometry engine failed to start' + (e.message ? ': ' + e.message : ''); for (const p of this.pending.values()) p.rej(new Error(m)); this.pending.clear(); setStatus(m, 'bad'); };
  },
  call(msg) { return new Promise((res, rej) => { const id = ++this.seq; this.pending.set(id, { res, rej, t: performance.now(), msg }); this.w.postMessage({ ...msg, id }); }); },
  restart() { this.w.terminate(); for (const p of this.pending.values()) p.rej(new Error('cancelled')); this.pending.clear(); this.spawn(); }
};
K.spawn();
// If the engine never answers, say so instead of showing "Loading kernel…" forever.
setTimeout(() => { if (/Loading kernel/.test($('#stBuild').textContent)) setStatus('The geometry engine has not started. This viewer may block it — open Part Studio in Chrome, Edge or Safari.', 'bad'); }, 20000);
if (typeof WebAssembly !== 'object') setStatus('This browser has WebAssembly turned off, which the geometry engine needs.', 'bad');
const meshesFor = d => { const m = {}; for (const f of d.features) if (f.type === 'stl' && blobs[f.id]) m[f.id] = { pos: blobs[f.id] }; return m; };
let cache = {}, geoCache = {};
const keyOf = (pt, cfg) => pt.kind === 'mesh' ? 'mesh:' + pt.id : JSON.stringify(docFor(pt, cfg));
const ck = (pt, cfg) => pt.id + '|' + (cfg && cfg !== activeCfg(pt) ? cfg : '');
function meshStats(soup) {
  let v = 0, a = 0; const mn = [Infinity, Infinity, Infinity], mx = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < soup.length; i += 9) {
    const ax = soup[i], ay = soup[i + 1], az = soup[i + 2], bx = soup[i + 3], by = soup[i + 4], bz = soup[i + 5], cx = soup[i + 6], cy = soup[i + 7], cz = soup[i + 8];
    v += (ax * (by * cz - bz * cy) - ay * (bx * cz - bz * cx) + az * (bx * cy - by * cx)) / 6;
    const ux = bx - ax, uy = by - ay, uz = bz - az, wx = cx - ax, wy = cy - ay, wz = cz - az;
    a += Math.hypot(uy * wz - uz * wy, uz * wx - ux * wz, ux * wy - uy * wx) / 2;
    for (let k = 0; k < 9; k += 3) for (let j = 0; j < 3; j++) { mn[j] = Math.min(mn[j], soup[i + k + j]); mx[j] = Math.max(mx[j], soup[i + k + j]); }
  }
  return { volume: Math.abs(v), area: a, tris: soup.length / 9, bb: { min: mn, max: mx }, parts: 1, mesh: true };
}
async function outFor(pt, cfg) {
  const key = keyOf(pt, cfg), id = ck(pt, cfg);
  if (cache[id]?.key === key) return cache[id].out;
  let out;
  if (pt.kind === 'mesh') { const s = blobs[pt.id]; out = s ? { mesh: { pos: s, tri: null }, stats: meshStats(s), errors: {} } : { mesh: null, stats: null, errors: { _: 'Mesh data missing' } }; }
  else out = (await K.call({ kind: 'build', doc: docFor(pt, cfg), opts: { meshes: meshesFor(pt.doc) } })).out;
  cache[id] = { key, out }; return out;
}
function geoFor(pt, out, cfg) {
  const key = keyOf(pt, cfg), id = ck(pt, cfg);
  if (geoCache[id]?.key === key) return geoCache[id];
  if (!out?.mesh) return null;
  const geo = geoFromMesh(out.mesh); const g = { key, geo, edges: edgesFrom(geo), mesh: out.mesh, ed: null };
  geoCache[id] = g; return g;
}
const edFor = g => g.ed || (g.ed = edgeData(g.mesh.pos, g.mesh.tri));

// ---------------- viewer ----------------
let V;
try { V = new Viewer($('#view')); } catch (e) { $('#stBuild').textContent = '3D view needs WebGL, which this browser has turned off.'; }
const isDark = () => { const t = document.documentElement.dataset.theme; return t ? t === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches; };
new MutationObserver(() => V?.setTheme(isDark())).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => V?.setTheme(isDark()));
V?.setTheme(isDark());
function setStatus(t, cls = '') { const s = $('#stBuild'); s.textContent = t; s.className = 'pill ' + cls; }

let needFit = true, buildSeq = 0, buildT = 0;
function scheduleBuild(d = 150) { clearTimeout(buildT); buildT = setTimeout(buildActive, d); }
let activeOut = null;
async function buildActive() {
  if (mode !== 'part') return;
  const pt = part(); const my = ++buildSeq;
  if (pt.kind === 'mesh') { activeOut = await outFor(pt); renderPartView(); renderTree(); renderCheck(); return; }
  for (const p of K.pending.values()) if (p.msg.tag === 'active' && performance.now() - p.t > 1500) { K.restart(); break; }
  setStatus('Rebuilding…', 'busy');
  try {
    const r = await K.call({ kind: 'build', tag: 'active', doc: pt.doc, opts: { ghost: showTool ? sel : null, rollback, meshes: meshesFor(pt.doc) } });
    if (my !== buildSeq) return;
    activeOut = r.out;
    if (rollback == null) { cache[ck(pt)] = { key: keyOf(pt), out: { ...r.out, ghost: null } }; delete geoCache[ck(pt)]; }
    const nErr = Object.keys(r.out.errors).length + Object.keys(r.out.varErrors).length;
    setStatus(nErr ? `${nErr} problem${nErr > 1 ? 's' : ''} · ${r.out.ms} ms` : `Rebuilt in ${r.out.ms} ms`, nErr ? 'bad' : '');
    renderPartView(); renderTree(); renderCheck(); renderPropsHints();
  } catch (e) { if (e.message !== 'cancelled' && my === buildSeq) setStatus(e.message, 'bad'); }
}
function renderPartView() {
  if (!V || mode !== 'part') return;
  const pt = part(); const out = activeOut; const items = [];
  if (out?.mesh) { const geo = geoFromMesh(out.mesh); items.push({ id: 'part', geo, edges: edgesFrom(geo), color: pt.color }); }
  if (out?.ghost) { const g = geoFromMesh(out.ghost); const f = fOf(sel); items.push({ id: 'ghost', ghost: true, geo: g, edges: edgesFrom(g), color: f && f.op === 'cut' ? 0xe0453a : 0x3b82f6 }); }
  V.setItems(items);
  const st = out?.stats; $('#stDims').textContent = st ? `${L(st.bb.max[0] - st.bb.min[0])} × ${L(st.bb.max[1] - st.bb.min[1])} × ${L(st.bb.max[2] - st.bb.min[2])} ${UL()}` : 'No solid';
  if (needFit) { needFit = false; V.view('iso'); }
  updSection();
}

// ---------------- mode + tabs ----------------
function setMode(m) {
  mode = m; document.body.className = 'm-' + m;
  for (const b of $('#modes').children) b.classList.toggle('on', b.dataset.m === m);
  $('#partSel').style.display = $('#bNewPart').style.display = m === 'part' ? '' : 'none';
  tabs(); measReset();
  if (m === 'part') { needFit = true; renderTree(); renderProps(); renderVars(); buildActive(); }
  if (m === 'asm') { needFit = true; renderAsm(); }
  if (m === 'dwg') renderDwg();
  if (m === 'bom') renderBom();
}
let activeTab = {};
function tabs() {
  const panes = $$('.pane').filter(p => p.dataset.m === mode);
  const cur = activeTab[mode] || tabFor[mode];
  $('#tabs').innerHTML = panes.map(p => `<button data-t="${p.dataset.p}" class="${p.dataset.p === cur ? 'on' : ''}">${p.dataset.t}</button>`).join('');
  $('#tabs').style.display = panes.length > 1 ? '' : 'none';
  for (const p of $$('.pane')) { p.classList.toggle('vis', p.dataset.m === mode); p.classList.toggle('on', p.dataset.p === cur || panes.length === 1); }
}
function showTab(t) { activeTab[mode] = t; tabs(); }
$('#tabs').onclick = e => { const b = e.target.closest('button'); if (b) showTab(b.dataset.t); };
$('#modes').onclick = e => { const b = e.target.closest('button'); if (b) setMode(b.dataset.m); };

function renderPartSel() {
  $('#partSel').innerHTML = P.parts.map(p => `<option value="${esc(p.id)}" ${p.id === P.active ? 'selected' : ''}>${esc(cfgLabel(p))}</option>`).join('');
}
function setActive(id) { P.active = id; sel = null; rollback = null; needFit = true; activeOut = null; commit(); renderPartSel(); renderTree(); renderProps(); renderVars(); renderCheck(); buildActive(); }
$('#partSel').onchange = e => setActive(e.target.value);
$('#bNewPart').onclick = () => { const p = newPart('Part ' + (P.parts.length + 1), partDoc([], [feat('box', 'Box 1', 'add', P.units === 'in' ? { w: '1.5', d: '1', h: '0.5' } : {})], P.units)); P.parts.push(p); setActive(p.id); setMode('part'); };

// ---------------- feature tree ----------------
function renderTree() {
  const pt = part(); const ul = $('#tree');
  if (pt.kind === 'mesh') { ul.innerHTML = `<li class="sel">${icon('stl')}<span class="nm">${esc(pt.name)}</span><span class="op">mesh</span></li><p class="note">Imported body, shown as a reference mesh. Make it editable to add or cut features.</p><button class="btn" id="bEditable" style="margin-top:6px">Make editable</button>`; $('#bEditable').onclick = makeEditable; return; }
  const fs = pt.doc.features; const out = activeOut || {};
  if (!fs.length) { ul.innerHTML = '<p class="empty">No features yet. Press Add to start.</p>'; return; }
  ul.innerHTML = fs.map((f, i) => {
    const err = out.errors?.[f.id]; const ms = out.timing?.[f.id];
    const rolled = rollback != null && i >= rollback;
    const opL = f.op === 'cut' ? 'cut' : f.op === 'intersect' ? 'common' : f.op === 'add' ? '' : '';
    return `<li data-id="${f.id}" class="${f.id === sel ? 'sel' : ''} ${f.off ? 'off' : ''} ${rolled ? 'rolled' : ''}">${icon(f.type)}<span class="nm">${esc(f.name)}</span>${ms > 400 ? `<span class="ms">${(ms / 1000).toFixed(1)} s</span>` : ''}${opL ? `<span class="op ${f.op}">${opL}</span>` : ''}${err ? '<span class="err" title="' + esc(err) + '"></span>' : ''}<button class="ib" data-menu="${f.id}" aria-label="Feature menu"><svg viewBox="0 0 24 24" fill="currentColor"><circle cx="5" cy="12" r="1.8"/><circle cx="12" cy="12" r="1.8"/><circle cx="19" cy="12" r="1.8"/></svg></button></li>${rollback === i + 1 ? '<div class="rollbar" title="Rolled back here"></div>' : ''}`;
  }).join('') + (rollback != null ? '<button class="btn" id="bRollFwd" style="margin-top:8px;width:100%">Roll forward to end</button>' : '');
  const rf = $('#bRollFwd'); if (rf) rf.onclick = () => { rollback = null; renderTree(); buildActive(); };
}
$('#tree').onclick = e => {
  const m = e.target.closest('[data-menu]'); if (m) { e.stopPropagation(); featMenu(m.dataset.menu, m); return; }
  const li = e.target.closest('li[data-id]'); if (!li) return;
  sel = li.dataset.id; renderTree(); renderProps(); scheduleBuild(0); if (narrow()) showTab('edit');
};
function featMenu(id, anchor) {
  const fs = doc().features; const i = fs.findIndex(f => f.id === id); const f = fs[i];
  menu(anchor, [
    ['Edit', () => { sel = id; renderTree(); renderProps(); scheduleBuild(0); if (narrow()) showTab('edit'); }],
    [f.off ? 'Unsuppress' : 'Suppress', () => { f.off = !f.off; commit(); renderTree(); buildActive(); }],
    ['Move up', () => { if (i > 0) { fs.splice(i - 1, 0, fs.splice(i, 1)[0]); commit(); renderTree(); buildActive(); } }],
    ['Move down', () => { if (i < fs.length - 1) { fs.splice(i + 1, 0, fs.splice(i, 1)[0]); commit(); renderTree(); buildActive(); } }],
    ['Duplicate', () => dupFeature(f)],
    ['Roll back to here', () => { rollback = i + 1; renderTree(); buildActive(); }],
    ['Delete', () => delFeature(id)]
  ]);
}
function dupFeature(f) { const fs = doc().features; const c = JSON.parse(JSON.stringify(f)); c.id = uid(); c.name = f.name + ' copy'; if (f.type === 'stl' && blobs[f.id]) blobs[c.id] = blobs[f.id]; fs.splice(fs.indexOf(f) + 1, 0, c); sel = c.id; commit(); renderTree(); renderProps(); buildActive(); }
function delFeature(id) {
  const fs = doc().features; const i = fs.findIndex(f => f.id === id); if (i < 0) return;
  fs.splice(i, 1); for (const f of fs) if (f.p.ref === id) f.p.ref = '';
  if (sel === id) sel = null; if (rollback != null && rollback > fs.length) rollback = null;
  commit(); renderTree(); renderProps(); buildActive();
}
function menu(anchor, items) {
  closeMenu(); const m = document.createElement('div'); m.className = 'menu'; m.id = 'menu';
  m.innerHTML = items.map((it, i) => it ? `<button data-i="${i}">${esc(it[0])}</button>` : '<hr style="border:0;border-top:1px solid var(--line);margin:4px 0">').join('');
  document.body.append(m);
  const r = anchor.getBoundingClientRect(); const mw = m.offsetWidth, mh = m.offsetHeight;
  m.style.left = Math.max(6, Math.min(innerWidth - mw - 6, r.right - mw)) + 'px'; m.style.top = (r.bottom + mh + 6 > innerHeight ? Math.max(6, r.top - mh - 4) : r.bottom + 4) + 'px';
  m.onclick = e => { const b = e.target.closest('button'); if (!b) return; closeMenu(); items[+b.dataset.i][1](); };
  setTimeout(() => document.addEventListener('pointerdown', outside), 0);
}
function outside(e) { if (!e.target.closest('#menu')) closeMenu(); }
function closeMenu() { $('#menu')?.remove(); document.removeEventListener('pointerdown', outside); }

// ---------------- add feature ----------------
let modalEl = null;
function modal(title, html, onClick) {
  if (!modalEl) { modalEl = document.createElement('div'); modalEl.className = 'modal'; modalEl.innerHTML = '<div class="card"><div class="hd"><h3></h3><button class="btn" data-close>Close</button></div><div class="bd"></div></div>'; document.body.append(modalEl); }
  modalEl.querySelector('h3').textContent = title; modalEl.querySelector('.bd').innerHTML = html; modalEl.classList.add('show');
  modalEl.onclick = e => { if (e.target === modalEl || e.target.closest('[data-close]')) { modalEl.classList.remove('show'); return; } onClick && onClick(e, () => modalEl.classList.remove('show')); };
}
$('#bAdd').onclick = () => {
  if (part().kind === 'mesh') { toast('Make the imported body editable first'); return; }
  const html = GROUPS.map(g => `<div class="grp">${g}</div><div class="addgrid">${Object.entries(DEFS).filter(([, d]) => d.g === g && !d.noAdd).map(([t, d]) => `<button data-add="${t}">${icon(t, '')}${d.label}</button>`).join('')}</div>`).join('') + '<p class="note">New features go after the selected one. Import STL or DXF from the File menu.</p>';
  modal('Add feature', html, (e, close) => { const b = e.target.closest('[data-add]'); if (b) { close(); addFeature(b.dataset.add); } });
};
function addFeature(type, init) {
  const fs = doc().features; const n = fs.filter(f => f.type === type).length + 1;
  const f = feat(type, DEFS[type].label + ' ' + n, null, init?.p, init?.sk);
  if (DEFS[type].g === 'Patterns' && type !== 'mirror') { const i = sel ? fs.findIndex(x => x.id === sel) : fs.length - 1; for (let k = i; k >= 0; k--) if (DEFS[fs[k]?.type]?.solid) { f.p.ref = fs[k].id; break; } }
  if (type === 'hole' || type === 'thread') { const st = activeOut?.stats; if (st && type === 'hole') f.p.z = fx(st.bb.max[2], 2).replace(/\.?0+$/, ''); }
  const i = rollback != null ? rollback : sel ? fs.findIndex(x => x.id === sel) + 1 : fs.length;
  fs.splice(i, 0, f); if (rollback != null) rollback++;
  sel = f.id; commit(); renderTree(); renderProps(); buildActive(); if (narrow()) showTab('edit');
  return f;
}

// ---------------- properties ----------------
function scope() { return resolveVars(doc().vars).scope; }
function hintFor(v) {
  const s = String(v ?? '').trim(); if (s === '' || /^-?\d*\.?\d+$/.test(s)) return ['', ''];
  try { return ['= ' + +evalExpr(s, scope()).toFixed(4), '']; } catch (e) { return [e.message, 'bad']; }
}
function fieldHTML(key, label, kind, opts, val, hint, pre = '') {
  const id = 'fld_' + pre + key;
  if (kind === 's') return `<div class="f"><label for="${id}">${label}</label><select id="${id}" data-${pre ? 'sk' : 'k'}="${key}">${opts.map(o => `<option value="${esc(o[0])}" ${String(val) === o[0] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>${hint ? `<div class="hint">${esc(hint)}</div>` : ''}</div>`;
  if (kind === 'c') return `<div class="f"><label for="${id}">${label}</label><input type="checkbox" id="${id}" data-${pre ? 'sk' : 'k'}="${key}" ${val ? 'checked' : ''} style="width:22px;height:22px"></div>`;
  const [h, cls] = kind === 't' ? ['', ''] : hintFor(val);
  return `<div class="f"><label for="${id}">${label}</label><input id="${id}" class="ex" data-${pre ? 'sk' : 'k'}="${key}" value="${esc(val)}" autocomplete="off" spellcheck="false" ${kind === 't' ? '' : 'inputmode="text"'}><div class="hint ${cls}" data-h="${pre}${key}">${esc(h || hint || '')}</div></div>`;
}
function renderProps() {
  const box = $('#props'); const pt = part();
  if (pt.kind === 'mesh') { box.innerHTML = '<h2>Imported body</h2><p class="note">Reference mesh from a STEP, IGES or STL file. Press Make editable in the feature tree to use it as the base of a feature-built part.</p>'; return; }
  const f = fOf(sel);
  if (!f) { box.innerHTML = `<h2>Property manager</h2><p class="note">Select a feature in the tree to edit it, or press Add.</p><div class="addgrid" style="margin-top:10px">${['extrude', 'revolve', 'box', 'cylinder', 'hole', 'thread'].map(t => `<button data-quick="${t}">${icon(t, '')}${DEFS[t].label}</button>`).join('')}</div>`; return; }
  const d = DEFS[f.type]; const p = f.p; let h = `<h2>${icon(f.type, 'ic')} ${esc(d.label)}<span class="sp"></span><label class="note" style="margin:0;display:flex;gap:6px;align-items:center"><input type="checkbox" id="pTool" ${showTool ? 'checked' : ''}> Show tool</label></h2>`;
  h += `<div class="f"><label for="pName">Name</label><input id="pName" value="${esc(f.name)}"></div>`;
  if (d.solid && !d.fixedOp) {
    const ops = d.threadOps ? [['add', 'External'], ['cut', 'Internal']] : [['add', 'Add'], ['cut', 'Cut'], ['intersect', 'Common']];
    h += `<div class="seg" id="pOp" style="margin:8px 0">${ops.map(o => `<button data-op="${o[0]}" class="${f.op === o[0] ? 'on' : ''} ${o[0] === 'cut' ? 'cut' : ''}">${o[1]}</button>`).join('')}</div>`;
  }
  const err = activeOut?.errors?.[f.id]; if (err) h += `<div class="errbox">${esc(err)}</div>`;
  if (d.sketch) {
    const s = f.sk;
    h += `<div class="grp">Sketch profile${d.revolve ? ' (X = radius, Y = height)' : ''}</div>` + fieldHTML('shape', 'Shape', 's', SHAPE_OPTS.filter(o => o[0] !== 'dxf' || s.shape === 'dxf'), s.shape, '', 'sk');
    for (const fd of SKETCH_FIELDS) if (!fd[4] || fd[4](s)) h += fieldHTML(fd[0], fd[1], fd[2], fd[3], s[fd[0]] ?? '', fd[5], 'sk');
    if (s.shape === 'sketch') { const n = (s.ents || []).length; h += `<p class="note">${n} outline${n === 1 ? '' : 's'} in the sketch.</p>`; }
    if (s.shape === 'dxf') h += `<p class="note">${(s.loops || []).length} outlines from DXF.</p>`;
    h += `<button class="btn" id="pSketch" style="width:100%;margin:6px 0 2px">${s.shape === 'sketch' ? 'Edit sketch' : 'Open in sketcher (converts to custom sketch)'}</button>`;
    h += '<div class="grp">Feature</div>';
  }
  for (const fd of d.fields) {
    const [k, label, kind = 'e', opts, show, hint] = fd; if (show && !show(p, f)) continue;
    if (kind === 'r') {
      const fs = doc().features; const me = fs.indexOf(f);
      const o = (opts === 'body' ? [['body', 'Whole body so far']] : [['', '— pick —']]).concat(fs.slice(0, me).filter(x => DEFS[x.type].solid || ['lpattern', 'cpattern', 'mirror'].includes(x.type)).map(x => [x.id, x.name]));
      h += fieldHTML(k, label, 's', o, p[k] ?? '', hint); continue;
    }
    h += fieldHTML(k, label, kind, opts, p[k] ?? '', hint);
  }
  if (d.solid) {
    h += `<div class="grp">Position</div><div class="trio">${['x', 'y', 'z'].map(k => `<input class="ex" data-k="${k}" value="${esc(p[k] ?? '0')}" aria-label="${k.toUpperCase()}" placeholder="${k.toUpperCase()}">`).join('')}</div>`;
    h += `<div class="grp">Rotation ° (about X, then Y, then Z)</div><div class="trio">${['rx', 'ry', 'rz'].map(k => `<input class="ex" data-k="${k}" value="${esc(p[k] ?? '0')}" aria-label="${k}" placeholder="${k}">`).join('')}</div>`;
    if (d.sketch || f.type === 'hole' || f.type === 'thread') h += `<div class="seg" id="pPlane" style="margin-top:8px"><button data-pl="XY">Top (XY)</button><button data-pl="XZ">Front (XZ)</button><button data-pl="YZ">Right (YZ)</button></div>`;
  }
  if ((f.type === 'fillet' || f.type === 'chamfer') && (p.rule || 'pick') === 'pick') h += `<div class="verdict mid" style="margin:8px 0">${(p.picks || []).length} edge pick${(p.picks || []).length === 1 ? '' : 's'}. Click near an edge in the 3D view to add it; click the same spot again to remove it.</div><button class="btn" id="pClrPicks">Clear picks</button>`;
  if (d.note) h += `<p class="note">${esc(d.note)}</p>`;
  h += `<div style="display:flex;gap:6px;margin-top:12px;flex-wrap:wrap"><button class="btn" id="pDup">Duplicate</button><button class="btn" id="pOff">${f.off ? 'Unsuppress' : 'Suppress'}</button><button class="btn" id="pDel" style="color:var(--cut)">Delete</button></div>`;
  box.innerHTML = h;
}
function renderPropsHints() {
  for (const el of $$('#props [data-h]')) {
    const inp = el.previousElementSibling; if (!inp) continue; const [t, c] = hintFor(inp.value); if (t || c) { el.textContent = t; el.className = 'hint ' + c; }
  }
  const f = fOf(sel); const err = f && activeOut?.errors?.[f.id]; const eb = $('#props .errbox');
  if (err && !eb) renderProps(); else if (!err && eb) eb.remove(); else if (eb) eb.textContent = err;
}
const props = $('#props');
props.addEventListener('input', e => {
  const f = fOf(sel); if (!f) return; const t = e.target;
  if (t.id === 'pName') { f.name = t.value; renderTree(); return; }
  if (t.type === 'checkbox' || t.tagName === 'SELECT') return;
  if (t.dataset.k) f.p[t.dataset.k] = t.value; else if (t.dataset.sk) f.sk[t.dataset.sk] = t.value; else return;
  const h = t.nextElementSibling; if (h && h.dataset.h !== undefined) { const [x, c] = hintFor(t.value); h.textContent = x; h.className = 'hint ' + c; }
  scheduleBuild(260);
});
props.addEventListener('change', e => {
  const t = e.target; if (t.id === 'pTool') { showTool = t.checked; buildActive(); return; }
  const f = fOf(sel); if (!f) return;
  if (t.tagName === 'SELECT' || t.type === 'checkbox') {
    const v = t.type === 'checkbox' ? t.checked : t.value;
    if (t.dataset.k) f.p[t.dataset.k] = v; else if (t.dataset.sk) f.sk[t.dataset.sk] = v;
    if (f.type === 'hole' && t.dataset.k === 'std' && SCREWS[v]) { f.p.d = String(SCREWS[v].clr); f.p.cbd = String(SCREWS[v].head + 1); f.p.csd = String(SCREWS[v].csk); }
    if (f.type === 'hole' && f.p.std === 'custom') { try { const dd = evalExpr(f.p.d, scope()); if (!(evalExpr(f.p.cbd, scope()) > dd)) f.p.cbd = String(+(dd * 1.8).toFixed(2)); if (!(evalExpr(f.p.csd, scope()) > dd)) f.p.csd = String(+(dd * 2).toFixed(2)); if (!(evalExpr(f.p.cbh || '0', scope()) > 0)) f.p.cbh = String(+(dd * 0.9).toFixed(2)); } catch (e) { } }
    if (f.type === 'thread' && t.dataset.k === 'size' && v !== 'custom') f.p.d = v.slice(1);
    renderProps(); buildActive();
  }
  commit();
});
props.addEventListener('click', e => {
  const q = e.target.closest('[data-quick]'); if (q) { addFeature(q.dataset.quick); return; }
  const f = fOf(sel); if (!f) return;
  const op = e.target.closest('[data-op]'); if (op) { f.op = op.dataset.op; commit(); renderProps(); renderTree(); buildActive(); return; }
  const pl = e.target.closest('[data-pl]'); if (pl) { const m = { XY: ['0', '0', '0'], XZ: ['90', '0', '0'], YZ: ['90', '0', '90'] }[pl.dataset.pl]; [f.p.rx, f.p.ry, f.p.rz] = m; if (f.type === 'hole') { const hm = { XY: ['0', '0', '0'], XZ: ['-90', '0', '0'], YZ: ['0', '90', '0'] }[pl.dataset.pl]; [f.p.rx, f.p.ry, f.p.rz] = hm; } commit(); renderProps(); buildActive(); return; }
  if (e.target.id === 'pSketch') editSketch(f);
  if (e.target.id === 'pClrPicks') { f.p.picks = []; commit(); renderProps(); buildActive(); }
  if (e.target.id === 'pDup') dupFeature(f);
  if (e.target.id === 'pDel') delFeature(f.id);
  if (e.target.id === 'pOff') { f.off = !f.off; commit(); renderProps(); renderTree(); buildActive(); }
});
function editSketch(f) {
  const s = f.sk; const sc = scope(); const ev = (x, d = 0) => { try { const v = evalExpr(x, sc); return isFinite(v) ? v : d; } catch (e) { return d; } };
  let ents = s.ents || [];
  if (s.shape !== 'sketch') {
    const rev = DEFS[f.type].revolve; const r = ev(s.fillet);
    if (s.shape === 'rect') { const w = ev(s.w, 20), h = ev(s.h, 10); const x0 = rev ? 0 : -w / 2, y0 = rev ? 0 : -h / 2; ents = [{ t: 'poly', pts: [[x0, y0, r], [x0 + w, y0, r], [x0 + w, y0 + h, r], [x0, y0 + h, r]] }]; }
    else if (s.shape === 'circle') ents = [{ t: 'circle', c: [rev ? ev(s.d, 10) / 2 : 0, rev ? ev(s.d, 10) / 2 : 0], d: ev(s.d, 10) }];
    else if (s.shape === 'polygon') { const n = Math.round(ev(s.n, 6)), d = ev(s.d, 10); const R = s.across === 'flats' ? d / 2 / Math.cos(Math.PI / n) : d / 2; ents = [{ t: 'poly', pts: Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + i * 2 * Math.PI / n; return [+(R * Math.cos(a)).toFixed(4), +(R * Math.sin(a)).toFixed(4), r]; }) }]; }
    else if (s.shape === 'slot') { const Ls = ev(s.w, 30), d = ev(s.d, 10); ents = [{ t: 'poly', pts: [[-Ls / 2, -d / 2, d / 2], [Ls / 2, -d / 2, d / 2], [Ls / 2, d / 2, d / 2], [-Ls / 2, d / 2, d / 2]] }]; }
    else if (s.shape === 'dxf') ents = (s.loops || []).map(l => ({ t: 'poly', pts: l.map(p => [p[0], p[1], 0]) }));
    for (const part of String(s.cutouts || '').split(';')) { const n = part.split(',').map(t => ev(t.trim(), NaN)); if (n.length === 3 && n.every(isFinite) && n[2] > 0) ents.push({ t: 'circle', c: [n[0], n[1]], d: n[2] }); }
  }
  openSketch({ ev: x => evalExpr(x, sc), sk: { ...s, ents }, revolve: !!DEFS[f.type].revolve, title: `${f.name} — sketch`, onDone: ns => { f.sk = { ...s, ...ns, shape: 'sketch', cutouts: '', fillet: '0' }; delete f.sk.loops; commit(); renderProps(); buildActive(); } });
}

// ---------------- variables + settings ----------------
function renderCfg() {
  const pt = part(); const box = $('#cfgBox'); if (!box) return;
  if (pt.kind === 'mesh') { box.innerHTML = ''; return; }
  const d = pt.doc; const list = d.configs || [];
  box.innerHTML = `<h2>Configurations<span class="sp"></span><button class="btn" id="cfgNew" style="height:32px">+ New</button></h2>
  ${list.length ? `<div style="display:flex;gap:6px"><select id="cfgSel" style="flex:1;height:38px;border:1px solid var(--line);background:var(--panel2);border-radius:7px;padding:0 8px;font-size:15px">${list.map((c, i) => `<option value="${i}" ${i === (d.cfg || 0) ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select><button class="btn" id="cfgRen">Rename</button><button class="btn" id="cfgDel" ${list.length < 2 ? 'disabled' : ''}>Delete</button></div>` : ''}
  <p class="note">${list.length ? 'Each configuration keeps its own variable values and suppressed features. Assemblies, drawings and the BOM can use any configuration.' : 'Make size variants of this part (for example M6 / M8, short / long) from the same feature tree.'}</p>`;
}
$('#cfgBox')?.addEventListener('click', e => {
  const pt = part(); const d = pt.doc; if (!d) return;
  if (e.target.id === 'cfgNew') { if (!d.configs?.length) { d.configs = [{ name: 'Default' }]; d.cfg = 0; } storeCfg(d); for (const it of P.asm.items) if (it.part === pt.id && !it.cfg) it.cfg = activeCfg(pt); const base = d.configs[d.cfg || 0]; let n = d.configs.length + 1, nm; do nm = 'Config ' + n++; while (d.configs.some(c => c.name === nm)); d.configs.push({ name: nm, vars: { ...base.vars }, off: [...(base.off || [])] }); d.cfg = d.configs.length - 1; commit(); renderCfg(); renderPartSel(); toast(`Made ${nm}. Change variables or suppress features — they apply to this configuration only.`); }
  if (e.target.id === 'cfgRen') { const c = d.configs[d.cfg || 0]; const inp = document.createElement('input'); inp.value = c.name; inp.style.cssText = 'height:38px;flex:1;font-size:15px;border:1px solid var(--acc);border-radius:7px;padding:0 8px;background:var(--panel2);color:var(--ink)'; const sel = $('#cfgSel'); sel.replaceWith(inp); inp.focus(); inp.select(); const done = () => { const v = inp.value.trim(); if (v && !d.configs.some((x, i) => i !== (d.cfg || 0) && x.name === v)) { for (const it of P.asm.items) if (it.part === pt.id && it.cfg === c.name) it.cfg = v; c.name = v; commit(); } renderCfg(); renderPartSel(); }; inp.onblur = done; inp.onkeydown = ev => { if (ev.key === 'Enter') inp.blur(); }; }
  if (e.target.id === 'cfgDel' && d.configs.length > 1) { const i = d.cfg || 0; const gone = d.configs[i].name; d.configs.splice(i, 1); for (const it of P.asm.items) if (it.part === pt.id && it.cfg === gone) delete it.cfg; d.cfg = 0; loadCfg(d); commit(); renderCfg(); renderVars(); renderTree(); buildActive(); toast('Deleted configuration ' + gone); }
});
$('#cfgBox')?.addEventListener('change', e => { if (e.target.id !== 'cfgSel') return; const d = doc(); storeCfg(d); const prev = activeCfg(part()); d.cfg = +e.target.value; loadCfg(d); for (const it of P.asm.items) if (it.part === part().id && !it.cfg) it.cfg = prev; commit(); renderVars(); renderTree(); renderProps(); renderPartSel(); buildActive(); });
function loadCfg(d) { const c = d.configs[d.cfg || 0]; if (!c) return; if (c.vars) d.vars.forEach(v => { if (v.name in c.vars) v.expr = c.vars[v.name]; }); if (c.off) { const off = new Set(c.off); d.features.forEach(f => { f.off = off.has(f.id); }); } }
function renderVars() {
  renderCfg();
  const d = doc(); const box = $('#vars');
  if (!d) { box.innerHTML = ''; return; }
  const r = resolveVars(d.vars);
  box.innerHTML = (d.vars.length ? '' : '<p class="empty">No variables. Add one, e.g. wall = 2.</p>') + d.vars.map((v, i) => {
    const err = r.errors[v.name]; return `<div class="row" data-i="${i}"><input class="ex" data-v="name" value="${esc(v.name)}" aria-label="Name" spellcheck="false"><input class="ex" data-v="expr" value="${esc(v.expr)}" aria-label="Value" spellcheck="false"><span class="val ${err ? 'bad' : ''}" title="${esc(err || '')}">${err ? 'error' : esc(fx(r.values[v.name], 3).replace(/\.?0+$/, ''))}</span><button class="ib" data-del="${i}" aria-label="Delete variable"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6 6l12 12M18 6 6 18"/></svg></button></div>`;
  }).join('');
  $('#sPrinter').value = PRINTERS[P.printer.name] ? P.printer.name : 'custom'; $('#sBed').value = P.printer.dims.join(' × '); $('#sBed').disabled = !!PRINTERS[P.printer.name];
  $('#sComp').value = d.holeComp ?? '0'; $('#sQual').value = d.quality || 'normal'; $('#sUnits').value = P.units; $('#sPU').value = d.units || 'mm';
}
$('#vars').addEventListener('input', e => { const row = e.target.closest('.row'); if (!row) return; doc().vars[+row.dataset.i][e.target.dataset.v] = e.target.value; scheduleBuild(300); });
$('#vars').addEventListener('change', () => { commit(); updVarVals(); renderPropsHints(); });
function updVarVals() { const d = doc(); const r = resolveVars(d.vars); $$('#vars .row').forEach(row => { const v = d.vars[+row.dataset.i]; if (!v) return; const err = r.errors[v.name]; const s = row.querySelector('.val'); s.className = 'val' + (err ? ' bad' : ''); s.title = err || ''; s.textContent = err ? 'error' : fx(r.values[v.name], 3).replace(/\.?0+$/, ''); }); }
$('#vars').addEventListener('click', e => { const b = e.target.closest('[data-del]'); if (!b) return; doc().vars.splice(+b.dataset.del, 1); commit(); renderVars(); buildActive(); });
$('#bVar').onclick = () => { const d = doc(); let n = 1; while (d.vars.some(v => v.name === 'v' + n)) n++; d.vars.push({ name: 'v' + n, expr: '10' }); commit(); renderVars(); };
$('#sComp').onchange = e => { doc().holeComp = e.target.value; commit(); buildActive(); };
$('#sPrinter').onchange = e => { const n = e.target.value; P.printer = n === 'custom' ? { name: 'Custom printer', dims: [...P.printer.dims] } : { name: n, dims: PRINTERS[n] }; V?.setBed(P.printer.name, P.printer.dims); commit(); renderVars(); renderCheck(); };
$('#sBed').onchange = e => { const n = e.target.value.split(/[x×*, ]+/).map(Number).filter(v => v > 0); if (n.length === 3) { P.printer.dims = n; V?.setBed(P.printer.name, n); commit(); renderCheck(); } else toast('Enter the build volume as X × Y × Z in mm'); };
$('#sUnits').onchange = e => { P.units = e.target.value; commit(); renderCheck(); renderPartView(); toast('Display units: ' + (P.units === 'in' ? 'inches' : 'millimetres') + '. Parts keep their own model units.'); };
$('#sPU').onchange = e => { doc().units = e.target.value; commit(); buildActive(); toast('Numbers in this part now mean ' + (e.target.value === 'in' ? 'inches' : 'millimetres') + '.'); };
$('#sQual').onchange = e => { doc().quality = e.target.value; commit(); buildActive(); };

// ---------------- check (mass, print fit) ----------------
function massOf(st, mat, infill) {
  if (!st) return null; const d = (MATERIALS[mat] || MATERIALS.PLA).d;
  const shell = Math.min(st.volume, st.area * 0.9); const v = shell + (st.volume - shell) * infill / 100; // mm³ of plastic
  const g = d * v / 1000; return { g, m: v / 1000 / 0.024053 / 100, solidG: d * st.volume / 1000 };
}
function overhangShare(out) {
  if (!out?.mesh) return 0; const { pos, tri } = out.mesh; let tot = 0, bad = 0; const zmin = out.stats.bb.min[2];
  const n = tri ? tri.length / 3 : pos.length / 9;
  for (let t = 0; t < n; t++) {
    const ia = tri ? tri[3 * t] : 3 * t, ib = tri ? tri[3 * t + 1] : 3 * t + 1, ic = tri ? tri[3 * t + 2] : 3 * t + 2;
    const ax = pos[3 * ia], ay = pos[3 * ia + 1], az = pos[3 * ia + 2], bx = pos[3 * ib] - ax, by = pos[3 * ib + 1] - ay, bz = pos[3 * ib + 2] - az, cx = pos[3 * ic] - ax, cy = pos[3 * ic + 1] - ay, cz = pos[3 * ic + 2] - az;
    const nx = by * cz - bz * cy, ny = bz * cx - bx * cz, nz = bx * cy - by * cx; const A = Math.hypot(nx, ny, nz) / 2; if (!A) continue; tot += A;
    if (nz / (2 * A) < -0.707 && Math.min(az, az + bz, az + cz) > zmin + 0.3) bad += A;
  }
  return tot ? bad / tot : 0;
}
function renderCheck() {
  const pt = part(); const out = activeOut; const st = out?.stats; const S = P.settings;
  let h = `<h2>Part properties</h2>
  <div class="f"><label for="cName">Part name</label><input id="cName" value="${esc(pt.name)}"></div>
  <div class="f"><label for="cNo">Part number</label><input id="cNo" value="${esc(pt.partNo || '')}"></div>
  <div class="f"><label for="cMat">Material</label><select id="cMat">${Object.keys(MATERIALS).map(m => `<option ${pt.material === m ? 'selected' : ''}>${m}</option>`).join('')}</select><div class="hint">${esc((MATERIALS[pt.material] || {}).note || '')}</div></div>
  <div class="f"><label for="cCol">Colour</label><input id="cCol" type="color" value="${esc(pt.color)}" style="padding:3px"></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0 14px"><button class="btn" id="cDupP">Duplicate part</button><button class="btn" id="cDelP" style="color:var(--cut)" ${P.parts.length < 2 ? 'disabled' : ''}>Delete part</button></div>
  <h2>Print check · ${esc(P.printer.name)}</h2>`;
  if (!st) { h += '<p class="empty">No solid to check yet.</p>'; $('#check').innerHTML = h; return; }
  const sx = st.bb.max[0] - st.bb.min[0], sy = st.bb.max[1] - st.bb.min[1], sz = st.bb.max[2] - st.bb.min[2];
  const [BX, BY, BZ] = P.printer.dims; const fits = (sx <= BX && sy <= BY || sx <= BY && sy <= BX) && sz <= BZ; const fitsRot = Math.hypot(sx, sy) <= Math.hypot(BX, BY) && sz <= BZ && !fits && Math.min(sx, sy) <= Math.min(BX, BY);
  const below = st.bb.min[2] < -0.01; const oh = overhangShare(out);
  const issues = [];
  if (!fits) issues.push(fitsRot ? 'Too big for the plate straight on; it may fit turned diagonally.' : `Larger than the ${BX} × ${BY} × ${BZ} mm build volume. Split it with Plane cut.`);
  if (below) issues.push(`Part goes ${fx(-st.bb.min[2], 2)} mm below the plate. Slicers drop it to the plate on import, so the lowest point becomes the first layer.`);
  if (st.parts > 1) issues.push(`${st.parts} separate bodies — they will print as loose pieces.`);
  if (oh > 0.04) issues.push(`${fx(oh * 100, 0)}% of the surface overhangs more than 45° and will need supports or reorienting. Turn on Overhangs to see where.`);
  const pn = esc(P.printer.name); h += `<div class="verdict ${!fits ? 'bad' : issues.length ? 'mid' : 'good'}">${!fits ? `Does not fit the ${pn} as it is.` : issues.length ? `Fits the ${pn}, with notes below.` : `Fits the ${pn} and prints without supports in this orientation.`}</div>`;
  if (issues.length) h += `<ul class="note" style="padding-left:18px;margin:0 0 10px">${issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul>`;
  const m = massOf(st, pt.material, S.infill);
  h += `<dl class="stats"><dt>Size X × Y × Z</dt><dd>${L(sx)} × ${L(sy)} × ${L(sz)} ${UL()}</dd><dt>Volume</dt><dd>${fx(st.volume / 1000, 2)} cm³</dd><dt>Surface area</dt><dd>${fx(st.area / 100, 1)} cm²</dd>
  <dt>Mass if solid</dt><dd>${fx(m.solidG, 1)} g</dd><dt>Printed mass (est.)</dt><dd>${fx(m.g, 1)} g</dd><dt>Filament (est.)</dt><dd>${fx(m.m, 2)} m</dd><dt>Cost (est.)</dt><dd>${fx(m.g / 1000 * S.costKg, 2)} ${esc(S.currency)}</dd>
  <dt>Overhang area</dt><dd>${fx(oh * 100, 0)} %</dd><dt>Triangles</dt><dd>${st.tris.toLocaleString()}</dd>${st.genus != null ? `<dt>Through-holes (genus)</dt><dd>${st.genus}</dd>` : ''}</dl>
  <p class="note">The estimate assumes about 0.9 mm of solid walls plus ${S.infill}% infill and a typical density of ${(MATERIALS[pt.material] || MATERIALS.PLA).d} g/cm³ (check your spool). Your slicer gives the real figure. Change infill and cost in the BOM tab.</p>`;
  const errs = Object.entries(out.errors || {}).filter(([k]) => fOf(k)); const vErr = Object.entries(out.varErrors || {});
  if (errs.length || vErr.length) h += `<h2 style="margin-top:14px">Problems</h2>${vErr.map(([k, v]) => `<div class="errbox">Variable ${esc(k)}: ${esc(v)}</div>`).join('')}${errs.map(([k, v]) => `<div class="errbox"><b>${esc(fOf(k).name)}</b>: ${esc(v)}</div>`).join('')}`;
  $('#check').innerHTML = h;
}
$('#check').addEventListener('input', e => { const pt = part(); if (e.target.id === 'cName') { pt.name = e.target.value; renderPartSel(); } if (e.target.id === 'cNo') pt.partNo = e.target.value; if (e.target.id === 'cCol') { pt.color = e.target.value; renderPartView(); } });
$('#check').addEventListener('change', e => { const pt = part(); if (e.target.id === 'cMat') { pt.material = e.target.value; renderCheck(); } commit(); });
$('#check').addEventListener('click', e => {
  const pt = part();
  if (e.target.id === 'cDupP') { const c = JSON.parse(JSON.stringify(pt)); c.id = uid(); c.name = pt.name + ' copy'; if (blobs[pt.id]) blobs[c.id] = blobs[pt.id]; for (const f of c.doc?.features || []) { const old = f.id; f.id = uid(); if (blobs[old]) blobs[f.id] = blobs[old]; for (const g of c.doc.features) if (g.p.ref === old) g.p.ref = f.id; } P.parts.push(c); setActive(c.id); }
  if (e.target.id === 'cDelP' && P.parts.length > 1) { const used = P.asm.items.filter(i => i.part === pt.id).length; P.parts = P.parts.filter(p => p !== pt); P.asm.items = P.asm.items.filter(i => i.part !== pt.id); toast(`Deleted ${pt.name}${used ? ` and ${used} assembly placement${used > 1 ? 's' : ''}` : ''}. Undo brings it back.`); setActive(P.parts[0].id); }
});

// ---------------- viewport tools ----------------
$('.tools').addEventListener('click', e => { const b = e.target.closest('[data-v]'); if (b && V) V.view(b.dataset.v); });
let secOn = false, secAxis = 'Z';
$('#tSec').onclick = () => { secOn = !secOn; $('#tSec').classList.toggle('on', secOn); $('#secbar').classList.toggle('show', secOn); updSection(true); };
$('#secAx').onclick = e => { const b = e.target.closest('button'); if (!b) return; secAxis = b.dataset.a; for (const c of $('#secAx').children) c.classList.toggle('on', c === b); updSection(true); };
$('#secPos').oninput = () => updSection(true); $('#secFlip').onchange = () => updSection(true);
function updSection(redraw) {
  if (!V) return; const b = V.bounds(); const i = { X: 0, Y: 1, Z: 2 }[secAxis];
  const lo = b.isEmpty() ? 0 : b.min.getComponent(i), hi = b.isEmpty() ? 1 : b.max.getComponent(i);
  const pos = lo + (hi - lo) * $('#secPos').value / 1000; $('#secVal').textContent = `${secAxis} = ${fx(pos, 2)} mm`;
  const was = V.clipOn; V.setSection(secOn, secAxis, pos, $('#secFlip').checked);
  if (redraw || was !== secOn) { mode === 'asm' ? renderAsm() : renderPartView(); }
}
$('#tEdge').onclick = () => { V.showEdges = !V.showEdges; $('#tEdge').classList.toggle('on', V.showEdges); mode === 'asm' ? renderAsm() : renderPartView(); };
$('#tOver').onclick = () => { V.overhang = !V.overhang; $('#tOver').classList.toggle('on', V.overhang); mode === 'asm' ? renderAsm() : renderPartView(); };
let measOn = false, measPts = [];
$('#tMeas').onclick = () => { measOn = !measOn; $('#tMeas').classList.toggle('on', measOn); measReset(); if (measOn) { $('#measBox').classList.add('show'); $('#measBox').textContent = 'Tap two points on the model.'; } };
function measReset() { measPts = []; V?.clearMeasure(); if (!measOn) $('#measBox').classList.remove('show'); }
if (V) V.onPick = hit => {
  if (measOn) {
    if (!hit) return; if (measPts.length >= 2) { measPts = []; V.clearMeasure(); }
    measPts.push(hit.point.clone()); const r = Math.max(0.4, V.camera.position.distanceTo(hit.point) / 250); V.marker(hit.point, r);
    if (measPts.length === 2) { const [a, b] = measPts; V.line(a, b); const d = a.distanceTo(b); $('#measBox').innerHTML = `Distance ${L(d, 3)} ${UL()}<br>ΔX ${L(Math.abs(b.x - a.x), 3)}  ΔY ${L(Math.abs(b.y - a.y), 3)}  ΔZ ${L(Math.abs(b.z - a.z), 3)}`; }
    else $('#measBox').textContent = `Point 1: ${L(hit.point.x, 2)}, ${L(hit.point.y, 2)}, ${L(hit.point.z, 2)} ${UL()} — tap a second point.`;
    return;
  }
  if (mode === 'part') {
    const f = fOf(sel); if (!f || !hit || !['fillet', 'chamfer'].includes(f.type) || (f.p.rule || 'pick') !== 'pick') return;
    const u = doc().units === 'in' ? 25.4 : 1; const q = [hit.point.x / u, hit.point.y / u, hit.point.z / u].map(v => +v.toFixed(4));
    f.p.picks = f.p.picks || []; const near = f.p.picks.findIndex(p => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 3 / u);
    if (near >= 0) f.p.picks.splice(near, 1); else f.p.picks.push(q);
    commit(); renderProps(); buildActive(); return;
  }
  if (mode === 'asm') { if (mateState) { mateClick(hit); return; } asmSel = hit ? hit.object.userData.id : null; renderAsm(); if (asmSel && narrow()) showTab('inst'); }
};

// ---------------- assembly ----------------
let mateState = null;
const mat4 = it => new THREE.Matrix4().compose(new THREE.Vector3(+it.x || 0, +it.y || 0, +it.z || 0), new THREE.Quaternion().setFromEuler(new THREE.Euler((+it.rx || 0) * Math.PI / 180, (+it.ry || 0) * Math.PI / 180, (+it.rz || 0) * Math.PI / 180, 'ZYX')), new THREE.Vector3(1, 1, 1));
let asmSeq = 0;
async function asmGeos(items) {
  const res = [];
  for (const it of items) {
    const pt = P.parts.find(p => p.id === it.part); if (!pt) continue;
    try { const out = await outFor(pt, it.cfg); const g = geoFor(pt, out, it.cfg); if (g) res.push({ it, pt, g }); } catch (e) { if (e.message !== 'cancelled') toast(pt.name + ': ' + e.message); }
  }
  return res;
}
async function renderAsm() {
  renderComp(); renderInst(); renderMates(); renderMates();
  if (!V || mode !== 'asm') return; const my = ++asmSeq;
  setStatus('Building parts…', 'busy');
  const list = await asmGeos(P.asm.items); if (my !== asmSeq || mode !== 'asm') return;
  const k = +$('#explode').value / 100; let ctr = new THREE.Vector3();
  const boxes = list.map(({ it, g }) => g.geo.boundingBox.clone().applyMatrix4(mat4(it)));
  if (k) { const all = new THREE.Box3(); boxes.forEach(b => all.union(b)); ctr = all.getCenter(new THREE.Vector3()); }
  V.setItems(list.map(({ it, pt, g }, i) => { const m = mat4(it); if (k) { const off = boxes[i].getCenter(new THREE.Vector3()).sub(ctr).multiplyScalar(k * 1.5); m.premultiply(new THREE.Matrix4().makeTranslation(off.x, off.y, off.z)); } return { id: it.id, geo: g.geo, edges: g.edges, color: pt.color, matrix: m, sel: it.id === asmSel }; }));
  const all = new THREE.Box3(); boxes.forEach(b => all.union(b));
  $('#stDims').textContent = all.isEmpty() ? 'Empty assembly' : `${L(all.max.x - all.min.x)} × ${L(all.max.y - all.min.y)} × ${L(all.max.z - all.min.z)} ${UL()}`;
  setStatus(`${P.asm.items.length} component${P.asm.items.length === 1 ? '' : 's'} · ${new Set(P.asm.items.map(i => i.part)).size} unique parts`);
  if (needFit) { needFit = false; V.view('iso'); }
}
function renderComp() {
  $('#insSel').innerHTML = P.parts.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');
  const cnt = {};
  $('#compList').innerHTML = P.asm.items.length ? P.asm.items.map(it => { const pt = P.parts.find(p => p.id === it.part); if (!pt) return ''; cnt[pt.id] = (cnt[pt.id] || 0) + 1; return `<li data-id="${it.id}" class="${it.id === asmSel ? 'sel' : ''}"><span class="swatch" style="background:${esc(pt.color)}"></span><span class="nm">${esc(cfgLabel(pt, it.cfg))} &lt;${cnt[pt.id]}&gt;</span><span class="q">${L(it.x, 0)}, ${L(it.y, 0)}, ${L(it.z, 0)}</span></li>`; }).join('') : '<p class="empty">No components. Pick a part and press Insert.</p>';
}
$('#compList').onclick = e => { const li = e.target.closest('li[data-id]'); if (!li) return; asmSel = li.dataset.id; renderAsm(); if (narrow()) showTab('inst'); };
$('#bIns').onclick = () => { const it = { id: uid(), part: $('#insSel').value, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }; P.asm.items.push(it); asmSel = it.id; commit(); renderAsm(); };
$('#explode').oninput = () => renderAsm();
function renderInst() {
  const it = P.asm.items.find(i => i.id === asmSel); const box = $('#instProps');
  if (!it) { box.innerHTML = '<h2>Placement</h2><p class="note">Tap a component in the list or in the 3D view.</p>'; }
  else {
    const ipt = P.parts.find(p => p.id === it.part);
    box.innerHTML = `<h2>Placement</h2><div class="f"><label for="iPart">Part</label><select id="iPart">${P.parts.map(p => `<option value="${esc(p.id)}" ${p.id === it.part ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
    ${ipt && cfgs(ipt).length > 1 ? `<div class="f"><label for="iCfg">Configuration</label><select id="iCfg">${cfgs(ipt).map(c => `<option ${c === (it.cfg || activeCfg(ipt)) ? 'selected' : ''}>${esc(c)}</option>`).join('')}</select></div>` : ''}
    <div class="grp">Position (${UL()})</div><div class="trio">${['x', 'y', 'z'].map(k => `<input data-i="${k}" inputmode="decimal" value="${+(it[k] / UF()).toFixed(5)}" aria-label="${k}">`).join('')}</div>
    <div class="grp">Rotation ° (X, then Y, then Z)</div><div class="trio">${['rx', 'ry', 'rz'].map(k => `<input data-i="${k}" inputmode="decimal" value="${+it[k]}" aria-label="${k}">`).join('')}</div>
    <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px"><button class="btn" id="iDrop">Drop to plate</button><button class="btn" id="iEdit">Edit part</button><button class="btn" id="iDup">Duplicate</button><button class="btn" id="iDel" style="color:var(--cut)">Remove</button></div>`;
  }
  $('#interf').innerHTML = `<h2>Interference</h2><button class="btn" id="iChk">Check interference</button><div id="iRes"></div><p class="note">Finds solid overlap between components. Matching threads show as overlap because the threads are not phase-matched.</p>`;
}
$('#instProps').addEventListener('input', e => { const it = P.asm.items.find(i => i.id === asmSel); const k = e.target.dataset.i; if (!it || !k) return; const v = parseFloat(e.target.value); if (isFinite(v)) { it[k] = ['x', 'y', 'z'].includes(k) ? v * UF() : v; renderAsm(); } });
$('#instProps').addEventListener('change', e => { const it = P.asm.items.find(i => i.id === asmSel); if (!it) return; if (e.target.id === 'iPart') { it.part = e.target.value; delete it.cfg; renderAsm(); } if (e.target.id === 'iCfg') { it.cfg = e.target.value; renderAsm(); } commit(); });
$('#instProps').addEventListener('click', async e => {
  const it = P.asm.items.find(i => i.id === asmSel); if (!it) return;
  if (e.target.id === 'iDel') { P.asm.items = P.asm.items.filter(i => i !== it); P.asm.mates = (P.asm.mates || []).filter(m => m.mov.item !== it.id && m.fix.item !== it.id); asmSel = null; commit(); renderAsm(); }
  if (e.target.id === 'iDup') { const c = { ...it, id: uid(), x: +it.x + 10 * UF() }; P.asm.items.push(c); asmSel = c.id; commit(); renderAsm(); }
  if (e.target.id === 'iEdit') { setActive(it.part); setMode('part'); }
  if (e.target.id === 'iDrop') { const pt = P.parts.find(p => p.id === it.part); const g = geoFor(pt, await outFor(pt, it.cfg), it.cfg); if (!g) return; const b = g.geo.boundingBox.clone().applyMatrix4(mat4(it)); it.z = +(+it.z - b.min.z).toFixed(4); commit(); renderAsm(); }
});
// ---------------- mates ----------------
function renderMates() {
  const ms = P.asm.mates || (P.asm.mates = []); const nm = id => { const it = P.asm.items.find(i => i.id === id); const pt = it && P.parts.find(p => p.id === it.part); return pt ? pt.name : '(removed)'; };
  $('#mates').innerHTML = `<h2>Mates</h2><div style="display:flex;gap:6px;flex-wrap:wrap"><button class="btn ${mateState?.type === 'face' ? 'on' : ''}" data-mate="face">Face to face</button><button class="btn ${mateState?.type === 'axis' ? 'on' : ''}" data-mate="axis">Concentric</button>${ms.length ? '<button class="btn" id="mApply">Re-apply all</button>' : ''}</div>
  ${mateState ? `<div class="verdict mid" style="margin:8px 0">${mateState.mov ? 'Now click a ' + (mateState.type === 'face' ? 'flat face' : 'round face') + ' on the part that stays put.' : 'Click a ' + (mateState.type === 'face' ? 'flat face' : 'round face (hole, shaft, boss)') + ' on the part to move.'} <a href="#" id="mCancel">Cancel</a></div>` : ''}
  ${ms.length ? '<ul class="pairs">' + ms.map((m, i) => `<li style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><span style="flex:1;min-width:140px">${m.type === 'face' ? 'Face' : 'Concentric'}: ${esc(nm(m.mov.item))} → ${esc(nm(m.fix.item))}</span>${m.type === 'face' ? `<input data-moff="${i}" value="${+(m.off / UF()).toFixed(4)}" inputmode="decimal" aria-label="Offset" title="Offset (${UL()})" style="width:70px;height:34px;border:1px solid var(--line);background:var(--panel2);border-radius:6px;padding:0 6px">` : ''}<button class="btn" data-mflip="${i}" style="height:34px" title="Flip direction">Flip</button><button class="ib" data-mdel="${i}" aria-label="Delete mate">✕</button></li>`).join('') + '</ul>' : '<p class="note">Mates snap one part to another. They apply in order and only move the first part you click. Bolt in a hole: Concentric, then Face to face.</p>'}`;
}
function localRef(hit) {
  const it = P.asm.items.find(i => i.id === hit.object.userData.id); if (!it) return null;
  const inv = mat4(it).invert(); const pL = hit.point.clone().applyMatrix4(inv); const nL = hit.face.normal.clone().normalize();
  return { it, pL, nL, tri: hit.faceIndex };
}
function cylAxis(it, tri) {
  const pt = P.parts.find(p => p.id === it.part); const g = geoCache[ck(pt, it.cfg)]; if (!g) return null;
  const { pos, tri: T } = g.mesh; const nt = T ? T.length / 3 : pos.length / 9; const V = (t, k) => { const i = T ? T[3 * t + k] : 3 * t + k; return new THREE.Vector3(pos[3 * i], pos[3 * i + 1], pos[3 * i + 2]); };
  if (!g.adj) { const key = v => Math.round(v.x * 1e3) + ',' + Math.round(v.y * 1e3) + ',' + Math.round(v.z * 1e3); const E = new Map(); g.adj = Array.from({ length: nt }, () => []); g.nrm = []; for (let t = 0; t < nt; t++) { const a = V(t, 0), b = V(t, 1), c = V(t, 2); g.nrm.push(b.clone().sub(a).cross(c.clone().sub(a)).normalize()); const ks = [key(a), key(b), key(c)]; for (let k = 0; k < 3; k++) { const e = [ks[k], ks[(k + 1) % 3]].sort().join('|'); const o = E.get(e); if (o !== undefined) { g.adj[t].push(o); g.adj[o].push(t); } else E.set(e, t); } } }
  const seen = new Set([tri]), q = [tri]; const cos = Math.cos(25 * Math.PI / 180);
  while (q.length && seen.size < 4000) { const t = q.pop(); for (const o of g.adj[t]) if (!seen.has(o) && g.nrm[o].dot(g.nrm[t]) > cos) { seen.add(o); q.push(o); } }
  const M = [[0, 0, 0], [0, 0, 0], [0, 0, 0]]; for (const t of seen) { const n = g.nrm[t]; const v = [n.x, n.y, n.z]; for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) M[i][j] += v[i] * v[j]; }
  // smallest eigenvector via inverse iteration on M + tiny shift
  let x = new THREE.Vector3(0.31, 0.47, 0.83); const A = new THREE.Matrix3().set(M[0][0] + 1e-6, M[0][1], M[0][2], M[1][0], M[1][1] + 1e-6, M[1][2], M[2][0], M[2][1], M[2][2] + 1e-6); const Ai = A.clone().invert();
  for (let i = 0; i < 30; i++) x.applyMatrix3(Ai).normalize();
  let spread = 0; for (const t of seen) spread = Math.max(spread, Math.abs(g.nrm[t].dot(g.nrm[tri]) - 1)); if (spread < 0.05) return null; // flat region
  const d = x; const u = new THREE.Vector3().crossVectors(d, Math.abs(d.z) < 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0)).normalize(), w = new THREE.Vector3().crossVectors(d, u);
  let Sx = 0, Sy = 0, Sxx = 0, Syy = 0, Sxy = 0, Sxz = 0, Syz = 0, Sz = 0, n = 0;
  for (const t of seen) for (let k = 0; k < 3; k++) { const p = V(t, k); const X = p.dot(u), Y = p.dot(w), Z = X * X + Y * Y; Sx += X; Sy += Y; Sxx += X * X; Syy += Y * Y; Sxy += X * Y; Sxz += X * Z; Syz += Y * Z; Sz += Z; n++; }
  const m3 = new THREE.Matrix3().set(Sxx, Sxy, Sx, Sxy, Syy, Sy, Sx, Sy, n).invert(); const sol = new THREE.Vector3(Sxz, Syz, Sz).applyMatrix3(m3);
  const cx = sol.x / 2, cy = sol.y / 2; const c = u.clone().multiplyScalar(cx).add(w.clone().multiplyScalar(cy));
  return { c, d };
}
async function mateClick(hit) {
  if (!hit) return; const r = localRef(hit); if (!r) return;
  let ref = { item: r.it.id, p: r.pL.toArray(), n: r.nL.toArray() };
  if (mateState.type === 'axis') { const ax = cylAxis(r.it, r.tri); if (!ax) { toast('That face is flat. Click a round face: a hole, shaft or boss.'); return; } ref = { item: r.it.id, p: ax.c.toArray(), n: ax.d.toArray() }; }
  if (!mateState.mov) { mateState.mov = ref; renderMates(); return; }
  if (ref.item === mateState.mov.item) { toast('Pick a face on a different component'); return; }
  const m = { id: uid(), type: mateState.type, mov: mateState.mov, fix: ref, off: 0, flip: false };
  P.asm.mates.push(m); mateState = null; applyMate(m); commit(); renderAsm();
}
function applyMate(m) {
  const A = P.asm.items.find(i => i.id === m.mov.item), B = P.asm.items.find(i => i.id === m.fix.item); if (!A || !B) return false;
  const MA = mat4(A), MB = mat4(B); const qA = new THREE.Quaternion().setFromRotationMatrix(MA), qB = new THREE.Quaternion().setFromRotationMatrix(MB);
  const nA = new THREE.Vector3(...m.mov.n).applyQuaternion(qA).normalize(), nB = new THREE.Vector3(...m.fix.n).applyQuaternion(qB).normalize();
  const pB = new THREE.Vector3(...m.fix.p).applyMatrix4(MB);
  let target = m.type === 'face' ? nB.clone().negate() : (nA.dot(nB) >= 0 ? nB.clone() : nB.clone().negate());
  if (m.flip) target.negate();
  const q = new THREE.Quaternion().setFromUnitVectors(nA, target); const qN = q.multiply(qA);
  const T = new THREE.Vector3(+A.x, +A.y, +A.z); const pA = new THREE.Vector3(...m.mov.p).applyQuaternion(qN).add(T);
  if (m.type === 'face') { const dist = nB.dot(pA.clone().sub(pB)); T.add(nB.clone().multiplyScalar((m.off || 0) - dist)); }
  else { const dlt = pB.clone().sub(pA); const along = nB.clone().multiplyScalar(dlt.dot(nB)); T.add(dlt.sub(along)); }
  const e = new THREE.Euler().setFromQuaternion(qN, 'ZYX'); const r2 = v => +(+v).toFixed(6);
  Object.assign(A, { x: r2(T.x), y: r2(T.y), z: r2(T.z), rx: r2(e.x * 180 / Math.PI), ry: r2(e.y * 180 / Math.PI), rz: r2(e.z * 180 / Math.PI) });
  return true;
}
$('#mates').addEventListener('click', e => {
  const b = e.target.closest('[data-mate]'); if (b) { mateState = mateState?.type === b.dataset.mate ? null : { type: b.dataset.mate }; $('#explode').value = 0; renderAsm(); renderMates(); return; }
  if (e.target.id === 'mCancel') { e.preventDefault(); mateState = null; renderMates(); return; }
  if (e.target.id === 'mApply') { for (const m of P.asm.mates) applyMate(m); commit(); renderAsm(); return; }
  const f = e.target.closest('[data-mflip]'); if (f) { const m = P.asm.mates[+f.dataset.mflip]; m.flip = !m.flip; applyMate(m); commit(); renderAsm(); return; }
  const d = e.target.closest('[data-mdel]'); if (d) { P.asm.mates.splice(+d.dataset.mdel, 1); commit(); renderMates(); }
});
$('#mates').addEventListener('change', e => { const i = e.target.dataset.moff; if (i === undefined) return; const v = parseFloat(e.target.value); if (!isFinite(v)) return; const m = P.asm.mates[+i]; m.off = v * UF(); applyMate(m); commit(); renderAsm(); });

$('#interf').addEventListener('click', async e => {
  if (e.target.id !== 'iChk') return; const r = $('#iRes'); r.innerHTML = '<p class="note">Checking…</p>';
  const items = P.asm.items.map(it => { const pt = P.parts.find(p => p.id === it.part); if (!pt) return null; const d = pt.kind === 'mesh' ? partDoc([], [{ id: pt.id, type: 'stl', op: 'add', p: { s: '100' } }]) : docFor(pt, it.cfg); const meshes = pt.kind === 'mesh' ? { [pt.id]: { pos: blobs[pt.id] } } : meshesFor(pt.doc); return { id: it.id, key: ck(pt, it.cfg), doc: d, meshes, T: [+it.x, +it.y, +it.z, +it.rx, +it.ry, +it.rz], label: cfgLabel(pt, it.cfg) }; }).filter(Boolean);
  try {
    const res = await K.call({ kind: 'interfere', items }); const pairs = res.pairs;
    r.innerHTML = pairs.length ? `<p class="note" style="color:var(--cut)">${pairs.length} interference${pairs.length > 1 ? 's' : ''} found.</p><ul class="pairs">${pairs.map(p => `<li>${esc(p.la)} ↔ ${esc(p.lb)} — ${fx(p.v, 2)} mm³</li>`).join('')}</ul>` : '<p class="note" style="color:var(--ok)">No interference between components.</p>';
  } catch (err) { r.innerHTML = `<div class="errbox">${esc(err.message)}</div>`; }
});

// ---------------- drawing ----------------
const GDT = [['⌖', 'Position'], ['⏥', 'Flatness'], ['⏤', 'Straightness'], ['○', 'Circularity'], ['⌭', 'Cylindricity'], ['⌒', 'Profile of a line'], ['⌓', 'Profile of a surface'], ['⟂', 'Perpendicularity'], ['∥', 'Parallelism'], ['∠', 'Angularity'], ['◎', 'Concentricity'], ['⌯', 'Symmetry'], ['↗', 'Circular runout'], ['⌰', 'Total runout']];
{ let dg = null;
  $('#sheetWrap').addEventListener('pointerdown', e => { const g = e.target.closest('[data-drag]'); const svg = $('#sheet'); if (!g || !svg) return; e.preventDefault(); const m = svg.getScreenCTM().inverse(); const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); dg = { g, id: g.dataset.drag, x: p.x, y: p.y, m, dx: 0, dy: 0 }; g.setPointerCapture?.(e.pointerId); });
  $('#sheetWrap').addEventListener('pointermove', e => { if (!dg) return; const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(dg.m); dg.dx = p.x - dg.x; dg.dy = p.y - dg.y; dg.g.setAttribute('transform', `translate(${dg.dx} ${dg.dy})`); });
  $('#sheetWrap').addEventListener('pointerup', () => { if (!dg) return; const D = P.dwg; const i = +dg.id.slice(3); const arr = dg.id.startsWith('gdt') ? D.gdt : D.datums; const o = arr && arr[i]; if (o && Math.hypot(dg.dx, dg.dy) > 0.5) { const [SW, SH] = SHEETS[D.sheet] || SHEETS['ANSI-B']; o.x = Math.max(0, Math.min(SW - 10, (o.x ?? 24) + dg.dx)); o.y = Math.max(0, Math.min(SH - 8, (o.y ?? 100) + dg.dy)); dg = null; commit(); renderDwg(); } else dg = null; });
}
let dwgSeq = 0, lastSheet = null;
function renderDwgSet() {
  const D = P.dwg; const srcOpts = [['asm', 'Assembly'], ...P.parts.flatMap(p => cfgs(p).length > 1 ? cfgs(p).map(c => [p.id + '|' + c, `${p.name} (${c})`]) : [[p.id, p.name]])];
  $('#dwgSet').innerHTML = `<h2>Drawing</h2>
  <div class="f"><label for="dSrc">Model</label><select id="dSrc">${srcOpts.map(o => `<option value="${esc(o[0])}" ${D.src === o[0] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></div>
  <div class="f"><label for="dSheet">Sheet</label><select id="dSheet">${Object.entries(SHEETS).map(([k, v]) => `<option value="${k}" ${D.sheet === k ? 'selected' : ''}>${v[2]}</option>`).join('')}</select></div>
  <div class="f"><label for="dScale">Scale</label><select id="dScale"><option value="auto">Auto (largest that fits)</option>${[10, 5, 4, 2, 1, 0.5, 0.25, 0.2, 0.1].map(s => `<option value="${s}" ${String(D.scale) === String(s) ? 'selected' : ''}>${scaleLabel(s)}</option>`).join('')}</select></div>
  <div class="grp">Views (third-angle)</div>${['front', 'top', 'right', 'section', 'iso'].map(v => `<label class="note" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" data-view="${v}" ${D.views[v] ? 'checked' : ''} style="width:20px;height:20px"> ${v === 'iso' ? 'Isometric (shaded)' : v === 'section' ? 'Section A–A (through the middle, seen from the front)' : v[0].toUpperCase() + v.slice(1)}</label>`).join('')}
  ${D.src !== 'asm' ? `<label class="note" style="display:flex;gap:8px;align-items:center;margin:6px 0"><input type="checkbox" id="dHoles" ${D.holes !== false ? 'checked' : ''} style="width:20px;height:20px"> Centre marks and hole callouts (top view)</label>` : ''}
  <div class="grp">GD&amp;T</div>
  ${(D.gdt || []).map((g, i) => `<div style="border:1px solid var(--line);border-radius:8px;padding:6px;margin:6px 0;display:grid;grid-template-columns:minmax(0,1fr) 44px 58px 32px;gap:5px;align-items:center">
    <select data-g="${i}" data-gk="sym" aria-label="Characteristic" style="height:36px;min-width:0">${GDT.map(s => `<option value="${s[0]}" ${g.sym === s[0] ? 'selected' : ''}>${s[0]} ${s[1]}</option>`).join('')}</select>
    <label class="note" style="display:flex;align-items:center;gap:3px;margin:0"><input type="checkbox" data-g="${i}" data-gk="dia" ${g.dia ? 'checked' : ''}>Ø</label>
    <select data-g="${i}" data-gk="mod" aria-label="Material condition" style="height:36px"><option value="">—</option>${['Ⓜ', 'Ⓛ', 'Ⓢ'].map(m => `<option ${g.mod === m ? 'selected' : ''}>${m}</option>`).join('')}</select>
    <button class="ib" data-gdel="${i}" aria-label="Delete frame">✕</button>
    <input data-g="${i}" data-gk="tol" value="${esc(g.tol)}" aria-label="Tolerance" placeholder="Tolerance" style="height:36px;min-width:0;grid-column:1/3">
    <input data-g="${i}" data-gk="dat" value="${esc(g.dat)}" placeholder="A|B|C" aria-label="Datums" style="height:36px;min-width:0;grid-column:3/5"></div>`).join('')}
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin:6px 0"><button class="btn" id="dAddG">+ Frame</button><button class="btn" id="dAddD">+ Datum</button>${(D.datums || []).length ? `<input id="dDats" value="${esc((D.datums || []).map(d => d.l).join(' '))}" aria-label="Datum letters" style="width:90px;height:36px" title="Datum letters, space separated">` : ''}</div>
  <p class="note">Drag frames and datum symbols on the sheet to place them.</p>
  <div class="f"><label for="dTitle">Title</label><input id="dTitle" value="${esc(D.title || '')}" placeholder="Uses the model name"></div>
  <div class="f"><label for="dBy">Drawn by</label><input id="dBy" value="${esc(D.drawnBy || '')}"></div>
  <div class="f" style="align-items:start"><label for="dNotes">Notes</label><textarea id="dNotes" rows="3" style="width:100%;border:1px solid var(--line);background:var(--panel2);border-radius:6px;padding:6px 8px;font:15px 'IBM Plex Sans',sans-serif;color:var(--ink)">${esc(D.notes || '')}</textarea></div>
  <div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:10px"><button class="btn pri" id="dPdf">Save PDF</button><button class="btn" id="dPng">Save PNG</button><button class="btn" id="dSvg">Save SVG</button></div>
  <p class="note">Views show visible edges and silhouettes. Holes found in the top view get centre marks and callouts; the assembly drawing carries the BOM table.</p>`;
}
async function renderDwg() {
  renderDwgSet(); const my = ++dwgSeq; const wrap = $('#sheetWrap'); wrap.innerHTML = '<p class="note" style="text-align:center;padding:40px">Building views…</p>';
  const D = P.dwg; let objs = [], meta = {};
  const isAsm = D.src === 'asm';
  const [srcId, srcCfg] = String(D.src).split('|');
  const items = isAsm ? P.asm.items : [{ id: 'one', part: srcId, cfg: srcCfg, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 }];
  const list = await asmGeos(items); if (my !== dwgSeq) return;
  if (!list.length) { wrap.innerHTML = '<p class="note" style="text-align:center;padding:40px">Nothing to draw. Add components to the assembly or pick a part.</p>'; return; }
  objs = list.map(({ it, pt, g }) => ({ geo: g.geo, ed: edFor(g), matrix: mat4(it), color: pt.color }));
  const src = isAsm ? null : P.parts.find(p => p.id === srcId);
  if (!isAsm && !src) { wrap.innerHTML = '<p class="note" style="padding:40px;text-align:center">Pick a model.</p>'; return; }
  const bom = isAsm ? bomRows().filter(r => r.qty > 0).map((r, i) => ({ item: i + 1, partNo: r.pt.partNo, name: r.label, qty: r.qty, material: r.pt.material })) : [];
  const massTot = isAsm ? bomRows().reduce((s, r) => s + (r.m ? r.m.g * r.qty : 0), 0) : (() => { const o = cache[ck(src, srcCfg)]?.out; const m = massOf(o?.stats, src.material, P.settings.infill); return m ? m.g : null; })();
  let holes = [], bbz = [0, 0];
  if (!isAsm && D.holes !== false && list[0]) { try { holes = findHoles(edFor(list[0].g)); } catch (e) { } const bb = list[0].g.geo.boundingBox; bbz = [bb.min.z, bb.max.z]; }
  meta = { holes, bbz, gdt: D.gdt || [], datums: D.datums || [], uf: UF(), ul: UL(), title: D.title || (isAsm ? P.name : cfgLabel(src, srcCfg)), partNo: isAsm ? '' : src.partNo, material: isAsm ? 'See BOM' : src.material, mass: massTot ? fx(massTot, 1) + ' g' : '—', drawnBy: D.drawnBy, date: new Date().toISOString().slice(0, 10), notes: D.notes, sheet: D.sheet, scale: D.scale, views: D.views, bom };
  try { lastSheet = composeSheet(objs, meta); } catch (e) { wrap.innerHTML = `<div class="errbox">${esc(e.message)}</div>`; return; }
  if (my !== dwgSeq) return;
  wrap.innerHTML = sheetSVG(lastSheet).replace('<svg ', '<svg id="sheet" ');
}
$('#dwgSet').addEventListener('change', e => {
  const D = P.dwg; const t = e.target;
  if (t.id === 'dSrc') D.src = t.value; if (t.id === 'dSheet') D.sheet = t.value; if (t.id === 'dScale') D.scale = t.value === 'auto' ? 'auto' : +t.value;
  if (t.dataset.view) D.views[t.dataset.view] = t.checked; if (t.id === 'dHoles') D.holes = t.checked;
  if (t.dataset.g !== undefined) { const g = D.gdt[+t.dataset.g]; g[t.dataset.gk] = t.type === 'checkbox' ? t.checked : t.value; }
  if (t.id === 'dDats') { const ls = t.value.trim().split(/\s+/).filter(Boolean); D.datums = ls.map((l, i) => ({ ...(D.datums[i] || {}), l: l.slice(0, 2).toUpperCase() })); } if (t.id === 'dTitle') D.title = t.value; if (t.id === 'dBy') D.drawnBy = t.value; if (t.id === 'dNotes') D.notes = t.value;
  commit(); renderDwg();
});
$('#dwgSet').addEventListener('click', async e => {
  if (!lastSheet) return; const nm = (P.dwg.title || P.name || 'drawing').replace(/[^\w\- ]+/g, '').trim() || 'drawing';
  if (e.target.id === 'dPng') { const b = await sheetPNG(lastSheet, 200); saveFile(nm + '.png', b, toast); }
  if (e.target.id === 'dPdf') { const c = await sheetCanvas(lastSheet, 220); const url = c.toDataURL('image/jpeg', 0.93); const jpg = b64.dec(url.split(',')[1]); saveFile(nm + '.pdf', pdfFromJpeg(jpg, lastSheet.W, lastSheet.H, c.width, c.height), toast); }
  const D = P.dwg; const [SW, SH] = SHEETS[D.sheet] || SHEETS['ANSI-B'];
  if (e.target.id === 'dAddG') { D.gdt = D.gdt || []; D.gdt.push({ sym: '⌖', dia: true, tol: '0.1', mod: 'Ⓜ', dat: 'A|B|C', x: 24, y: SH - 75 - D.gdt.length * 10 }); commit(); renderDwg(); }
  if (e.target.id === 'dAddD') { D.datums = D.datums || []; const l = String.fromCharCode(65 + D.datums.length); D.datums.push({ l, x: 24 + D.datums.length * 14, y: SH - 95 }); commit(); renderDwg(); }
  const gd = e.target.closest('[data-gdel]'); if (gd) { D.gdt.splice(+gd.dataset.gdel, 1); commit(); renderDwg(); }
  if (e.target.id === 'dSvg') saveFile(nm + '.svg', new Blob([sheetSVG(lastSheet)], { type: 'image/svg+xml' }), toast);
});

// ---------------- BOM ----------------
function bomRows() {
  const used = P.asm.items.length > 0; const rows = [];
  for (const pt of P.parts) {
    const list = used ? [...new Set(P.asm.items.filter(i => i.part === pt.id).map(i => i.cfg || activeCfg(pt)))] : [activeCfg(pt)];
    if (!list.length) list.push(activeCfg(pt));
    for (const cfg of list) {
      const qty = used ? P.asm.items.filter(i => i.part === pt.id && (i.cfg || activeCfg(pt)) === cfg).length : 1;
      const out = cache[ck(pt, cfg)]?.key === keyOf(pt, cfg) ? cache[ck(pt, cfg)].out : null;
      rows.push({ pt, cfg, label: cfgLabel(pt, cfg), qty, st: out?.stats, m: massOf(out?.stats, pt.material, P.settings.infill) });
    }
  }
  return rows;
}
async function renderBom() {
  const S = P.settings;
  $('#bomSet').innerHTML = `<h2>Bill of materials</h2>
  <div class="f"><label for="bInf">Infill %</label><input id="bInf" inputmode="decimal" value="${S.infill}"></div>
  <div class="f"><label for="bCost">Filament cost / kg</label><input id="bCost" inputmode="decimal" value="${S.costKg}"></div>
  <div class="f"><label for="bCur">Currency</label><input id="bCur" value="${esc(S.currency)}"></div>
  <button class="btn pri" id="bCsv" style="margin-top:8px">Save CSV</button>
  <p class="note">Quantities come from the assembly. Mass, filament and cost are estimates from part volume and surface; slice for exact numbers.</p>`;
  const wrap = $('#bomWrap'); wrap.innerHTML = '<p class="note" style="padding:30px;text-align:center">Building parts…</p>';
  for (const pt of P.parts) for (const c of new Set([activeCfg(pt), ...P.asm.items.filter(i => i.part === pt.id).map(i => i.cfg || activeCfg(pt))])) { try { await outFor(pt, c); } catch (e) { } }
  if (mode !== 'bom') return;
  const rows = bomRows(); let tq = 0, tg = 0, tm = 0, tc = 0;
  const body = rows.map((r, i) => {
    const st = r.st; const sz = st ? `${L(st.bb.max[0] - st.bb.min[0])} × ${L(st.bb.max[1] - st.bb.min[1])} × ${L(st.bb.max[2] - st.bb.min[2])}` : '—';
    const g = r.m ? r.m.g * r.qty : 0, m = r.m ? r.m.m * r.qty : 0, c = g / 1000 * S.costKg; tq += r.qty; tg += g; tm += m; tc += c;
    return `<tr data-p="${esc(r.pt.id)}" style="${r.qty ? '' : 'opacity:.55'}"><td class="n">${i + 1}</td><td><input data-b="partNo" value="${esc(r.pt.partNo || '')}" aria-label="Part number"></td><td><input data-b="name" value="${esc(r.pt.name)}" aria-label="Name">${cfgs(r.pt).length > 1 ? `<div class="note" style="margin:2px 0 0">${esc(r.cfg)}</div>` : ''}</td><td class="n">${r.qty}</td>
    <td><select data-b="material" aria-label="Material">${Object.keys(MATERIALS).map(k => `<option ${k === r.pt.material ? 'selected' : ''}>${k}</option>`).join('')}</select></td><td><input type="color" data-b="color" value="${esc(r.pt.color)}" aria-label="Colour"></td>
    <td class="n">${sz}</td><td class="n">${st ? fx(st.volume / 1000, 2) : '—'}</td><td class="n">${r.m ? fx(r.m.g, 1) : '—'}</td><td class="n">${fx(g, 1)}</td><td class="n">${fx(m, 2)}</td><td class="n">${fx(c, 2)}</td></tr>`;
  }).join('');
  wrap.innerHTML = `<div class="scroll"><table class="bom"><thead><tr><th>Item</th><th>Part no.</th><th>Name</th><th>Qty</th><th>Material</th><th>Colour</th><th>Size ${UL()} (X × Y × Z)</th><th>Volume cm³</th><th>Mass each g</th><th>Total g</th><th>Filament m</th><th>Cost ${esc(S.currency)}</th></tr></thead><tbody>${body}</tbody>
  <tfoot><tr><td></td><td></td><td>Total</td><td class="n">${tq}</td><td></td><td></td><td></td><td></td><td></td><td class="n">${fx(tg, 1)}</td><td class="n">${fx(tm, 2)}</td><td class="n">${fx(tc, 2)}</td></tr></tfoot></table></div>`;
}
$('#bomWrap').addEventListener('change', e => { const tr = e.target.closest('tr[data-p]'); if (!tr) return; const pt = P.parts.find(p => p.id === tr.dataset.p); pt[e.target.dataset.b] = e.target.value; commit(); renderPartSel(); renderBom(); });
$('#bomSet').addEventListener('change', e => { const S = P.settings; if (e.target.id === 'bInf') S.infill = Math.max(0, Math.min(100, parseFloat(e.target.value) || 0)); if (e.target.id === 'bCost') S.costKg = parseFloat(e.target.value) || 0; if (e.target.id === 'bCur') S.currency = e.target.value; commit(); renderBom(); });
$('#bomSet').addEventListener('click', e => {
  if (e.target.id !== 'bCsv') return; const S = P.settings; const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const lines = [['Item', 'Part no.', 'Name', 'Qty', 'Material', `Size X ${UL()}`, `Size Y ${UL()}`, `Size Z ${UL()}`, 'Volume cm3', 'Mass each g (est.)', 'Total g (est.)', 'Filament m (est.)', `Cost ${S.currency} (est.)`].map(q).join(',')];
  bomRows().forEach((r, i) => { const st = r.st; const g = r.m ? r.m.g * r.qty : 0; lines.push([i + 1, r.pt.partNo, r.label, r.qty, r.pt.material, st ? L(st.bb.max[0] - st.bb.min[0], 2) : '', st ? L(st.bb.max[1] - st.bb.min[1], 2) : '', st ? L(st.bb.max[2] - st.bb.min[2], 2) : '', st ? fx(st.volume / 1000, 3) : '', r.m ? fx(r.m.g, 2) : '', fx(g, 2), r.m ? fx(r.m.m * r.qty, 2) : '', fx(g / 1000 * S.costKg, 2)].map(q).join(',')); });
  saveFile((P.name || 'bom').replace(/[^\w\- ]+/g, '') + ' BOM.csv', new Blob([lines.join('\r\n')], { type: 'text/csv' }), toast);
});

// ---------------- files ----------------
const fileName = s => (s || 'part').replace(/[^\w\- ]+/g, '').trim() || 'part';
async function partObj(pt, matrix, cfg) { const out = await outFor(pt, cfg); if (!out?.mesh) throw new Error(pt.name + ' has no solid'); return { name: pt.name, pos: out.mesh.pos, tri: out.mesh.tri, matrix: matrix ? matrix.elements : null }; }
async function asmObjs() { const objs = []; for (const it of P.asm.items) { const pt = P.parts.find(p => p.id === it.part); if (pt) objs.push(await partObj(pt, mat4(it), it.cfg)); } if (!objs.length) throw new Error('Assembly is empty'); return objs; }
$('#bExport').onclick = e => menu(e.currentTarget, [
  [`${part().name} → STL`, async () => { try { saveFile(fileName(part().name) + '.stl', new Blob([stl([await partObj(part())])]), toast); } catch (er) { toast(er.message); } }],
  [`${part().name} → 3MF`, async () => { try { saveFile(fileName(part().name) + '.3mf', threeMF([await partObj(part())]), toast); } catch (er) { toast(er.message); } }],
  ['Assembly → 3MF (one object per part)', async () => { try { saveFile(fileName(P.name) + '.3mf', threeMF(await asmObjs()), toast); } catch (er) { toast(er.message); } }],
  ['Assembly → STL (merged)', async () => { try { saveFile(fileName(P.name) + '.stl', new Blob([stl(await asmObjs())]), toast); } catch (er) { toast(er.message); } }]
]);
$('#bFile').onclick = e => menu(e.currentTarget, [
  ['Templates…', showTemplates],
  ['Open project…', () => $('#fOpen').click()],
  ['Save project', () => saveFile(fileName(P.name) + '.partstudio.json', new Blob([serialize(true)], { type: 'application/json' }), toast)],
  null,
  ['Import STEP / IGES…', () => $('#fStep').click()],
  ['Import STL into this part…', () => $('#fStl').click()],
  ['Import DXF as sketch…', () => $('#fDxf').click()],
  null,
  ['New empty project', () => { snapUndo(); loadProject({ v: 1, name: 'Project', parts: [newPart('Part 1', partDoc([], [feat('box', 'Box 1', 'add')]))], asm: { items: [] } }); afterLoad('part'); }],
  ['Open sample assembly', () => { snapUndo(); loadProject(sampleProject()); afterLoad('asm'); }]
]);
function snapUndo() { const s = last; return s; }
function afterLoad(m) { $('#docName').value = P.name; V?.setBed(P.printer.name, P.printer.dims); renderPartSel(); needFit = true; activeOut = null; save(); setMode(m); }
function showTemplates() {
  modal('Templates', `<div class="tpl">${TEMPLATES.map(t => `<button data-tpl="${t.id}"><b>${esc(t.name)}</b><span>${esc(t.desc)}</span></button>`).join('')}</div><p class="note">Part templates are added to this project as a new part. The sample assembly replaces the project (your current one stays in Undo).</p>`, (e, close) => {
    const b = e.target.closest('[data-tpl]'); if (!b) return; close(); const t = TEMPLATES.find(x => x.id === b.dataset.tpl);
    if (t.project) { const prev = last; loadProject(sampleProject()); undoS = [prev]; updUndo(); afterLoad('asm'); return; }
    const p = t.make(); P.parts.push(p); setActive(p.id); setMode('part'); renderPartSel();
  });
}
$('#fOpen').onchange = async e => { const f = e.target.files[0]; e.target.value = ''; if (!f) return; try { const prev = last; loadProject(await f.text()); undoS = [prev]; updUndo(); afterLoad(P.asm.items.length ? 'asm' : 'part'); toast('Opened ' + f.name); } catch (er) { toast(er.message); } };
$('#fStl').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (part().kind === 'mesh') { toast('Make the imported body editable first'); return; }
  try { const soup = readSTL(await f.arrayBuffer()); const nf = addFeature('stl'); nf.name = f.name.replace(/\.stl$/i, ''); blobs[nf.id] = soup; commit(); renderTree(); buildActive(); toast(`Imported ${(soup.length / 9).toLocaleString()} triangles`); } catch (er) { toast(er.message); }
};
$('#fDxf').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  if (part().kind === 'mesh') { toast('Make the imported body editable first'); return; }
  try {
    const r = readDXF(await f.text()); if (!r.loops.length) { toast('No closed outlines found in this DXF'); return; }
    const ents = r.loops.map(l => ({ t: 'poly', pts: l.map(p => [+p[0].toFixed(4), +p[1].toFixed(4), 0]) }));
    addFeature('extrude', { p: { h: '5' }, sk: { shape: 'sketch', ents } });
    toast(`${r.loops.length} outline${r.loops.length > 1 ? 's' : ''} imported${r.open ? `; ${r.open} open chain${r.open > 1 ? 's were' : ' was'} skipped` : ''}. Edit the sketch to change it.`);
  } catch (er) { toast('Could not read DXF: ' + er.message); }
};
$('#fStep').onchange = async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  const fmt = /\.(igs|iges)$/i.test(f.name) ? 'iges' : 'step'; setStatus('Reading ' + f.name + '…', 'busy'); toast('Reading ' + f.name + ' — large files take a while');
  const w = window.__PS_STEP ? new Worker(URL.createObjectURL(new Blob([window.__PS_STEP], { type: 'text/javascript' }))) : new Worker(new URL('./step-worker.js', import.meta.url)); const buf = await f.arrayBuffer();
  w.onmessage = ev => {
    w.terminate(); const d = ev.data; if (d.error) { toast(d.error); setStatus(d.error, 'bad'); return; }
    if (!d.parts.length) { toast('No solids in this file'); return; }
    const base = f.name.replace(/\.(step|stp|iges|igs)$/i, ''); const ids = [];
    d.parts.forEach((pp, i) => { const id = uid(); blobs[id] = pp.soup; const col = pp.color ? '#' + pp.color.map(c => Math.round(c * 255).toString(16).padStart(2, '0')).join('') : '#9aa8b8'; P.parts.push({ id, name: pp.name || (d.parts.length > 1 ? `${base} ${i + 1}` : base), kind: 'mesh', partNo: '', material: 'PLA', color: col, doc: null }); ids.push(id); });
    if (d.parts.length > 1) for (const id of ids) P.asm.items.push({ id: uid(), part: id, x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0 });
    commit(); renderPartSel(); toast(`Imported ${d.parts.length} bod${d.parts.length > 1 ? 'ies' : 'y'} from ${f.name}`);
    if (d.parts.length > 1) { needFit = true; setMode('asm'); } else setActive(ids[0]);
  };
  w.onerror = er => { w.terminate(); toast('STEP reader failed: ' + (er.message || 'unknown error')); };
  w.postMessage({ format: fmt, buffer: buf }, [buf]);
};
function makeEditable() {
  const pt = part(); if (pt.kind !== 'mesh') return; const f = feat('stl', pt.name + ' body', 'add'); blobs[f.id] = blobs[pt.id];
  pt.kind = 'feature'; pt.doc = partDoc([], [f], 'mm'); commit(); sel = f.id; renderTree(); renderProps(); buildActive();
}

// ---------------- global ----------------
$('#docName').oninput = e => { P.name = e.target.value; }; $('#docName').onchange = commit;
$('#bUndo').onclick = undo; $('#bRedo').onclick = redo;
window.addEventListener('keydown', e => {
  if ($('#mSketch').classList.contains('show')) return; const inField = /INPUT|SELECT|TEXTAREA/.test(document.activeElement?.tagName);
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !inField) { e.preventDefault(); e.shiftKey ? redo() : undo(); }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y' && !inField) { e.preventDefault(); redo(); }
  if ((e.key === 'Delete') && !inField && mode === 'part' && sel) delFeature(sel);
  if (e.key === 'Escape') { closeMenu(); modalEl?.classList.remove('show'); if (mateState) { mateState = null; renderMates(); } }
});
function renderAll() { $('#docName').value = P.name; renderPartSel(); setMode(mode); }

// ---------------- boot ----------------
let boot = null; try { boot = localStorage.getItem('partstudio.project'); } catch (e) { }
let startMode = 'asm';
try { if (boot) { loadProject(boot); startMode = 'part'; } else loadProject(sampleProject()); } catch (e) { loadProject(sampleProject()); }
$('#docName').value = P.name; V?.setBed(P.printer.name, P.printer.dims); renderPartSel(); setMode(startMode);
window.__ps = { get P() { return P; }, K, V, setMode, setActive, addFeature, buildActive, get activeOut() { return activeOut; }, cache };
}
