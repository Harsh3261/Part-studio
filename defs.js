// Feature definitions, materials, templates and the sample project.
import { SCREWS, COARSE, UNC } from './kernel.js';

const blank = () => '';
export const MATERIALS = {
  PLA: { d: 1.24, note: 'Prints on any printer' },
  PETG: { d: 1.27, note: 'Prints on any printer; slightly flexible, tougher than PLA' },
  TPU: { d: 1.21, note: 'Flexible; print slowly, direct drive preferred' },
  ABS: { d: 1.04, note: 'Needs an enclosed printer' },
  ASA: { d: 1.07, note: 'Needs an enclosed printer; UV resistant' },
  'PA (nylon)': { d: 1.14, note: 'Needs an enclosure and dry filament' },
  'PLA-CF': { d: 1.29, note: 'Needs a hardened nozzle' },
  'PETG-CF': { d: 1.3, note: 'Needs a hardened nozzle' }
};
// Build volumes in mm (X, Y, Z) from the makers' published specifications.
export const PRINTERS = {
  'Bambu Lab A1 mini': [180, 180, 180], 'Bambu Lab A1': [256, 256, 256], 'Bambu Lab P1S / P1P / X1': [256, 256, 256],
  'Prusa MINI+': [180, 180, 180], 'Prusa MK4 / MK4S': [250, 210, 220], 'Creality Ender-3 V2': [220, 220, 250]
};

const SHAPES = [['rect', 'Rectangle'], ['circle', 'Circle'], ['slot', 'Slot'], ['polygon', 'Regular polygon'], ['sketch', 'Custom sketch'], ['dxf', 'Imported DXF']];
const screwOpts = [['custom', 'Custom Ø'], ...Object.keys(SCREWS).map(k => [k, k + ' clearance'])];
const threadOpts = [...Object.keys(COARSE).map(k => [k, k + ' × ' + COARSE[k]]), ...Object.keys(UNC).map(k => [k, k + ' UNC']), ['custom', 'Custom']];

// field: [key, label, kind ('e' expr | 's' select | 'c' check | 'r' feature ref), options, showIf(p, f)]
export const DEFS = {
  box: { label: 'Box', g: 'Primitives', solid: true, def: { w: '30', d: '20', h: '10', r: '0', anchor: 'bottom' },
    fields: [['w', 'Width (X)'], ['d', 'Depth (Y)'], ['h', 'Height (Z)'], ['r', 'Corner radius'], ['anchor', 'Origin', 's', [['bottom', 'Bottom centre'], ['center', 'Centre'], ['corner', 'Corner']]]] },
  cylinder: { label: 'Cylinder', g: 'Primitives', solid: true, def: { d: '20', h: '10', d2: '', anchor: 'bottom' },
    fields: [['d', 'Diameter'], ['h', 'Height'], ['d2', 'Top Ø (cone)', 'e', null, null, 'Blank = same as bottom'], ['anchor', 'Origin', 's', [['bottom', 'Bottom centre'], ['center', 'Centre']]]] },
  sphere: { label: 'Sphere', g: 'Primitives', solid: true, def: { d: '20' }, fields: [['d', 'Diameter']] },
  tube: { label: 'Tube', g: 'Primitives', solid: true, def: { od: '20', id: '14', h: '10' }, fields: [['od', 'Outside Ø'], ['id', 'Inside Ø'], ['h', 'Height']] },
  extrude: { label: 'Extrude', g: 'Sketch', solid: true, sketch: true, def: { h: '10', taper: '', twist: '0', mid: false },
    defSk: { shape: 'rect', w: '30', h: '20', d: '20', n: '6', across: 'flats', fillet: '0', cutouts: '', ents: [{ t: 'poly', pts: [[-15, -10, 0], [15, -10, 0], [15, 10, 0], [-15, 10, 0]] }] },
    fields: [['h', 'Depth'], ['taper', 'Top size %', 'e', null, null, 'Blank = 100 (straight)'], ['twist', 'Twist °'], ['mid', 'Symmetric about sketch', 'c']] },
  revolve: { label: 'Revolve', g: 'Sketch', solid: true, sketch: true, revolve: true, def: { angle: '360' },
    defSk: { shape: 'sketch', w: '10', h: '20', d: '10', n: '6', fillet: '0', cutouts: '', ents: [{ t: 'poly', pts: [[0, 0, 0], [12, 0, 0], [12, 4, 0], [6, 8, 0], [6, 20, 0], [0, 20, 0]] }] },
    fields: [['angle', 'Angle °']] },
  hole: { label: 'Hole', g: 'Features', solid: true, fixedOp: 'cut', def: { std: 'M3', kind: 'simple', d: '3.4', depth: '', cbd: '6.5', cbh: '3', csd: '6.72', z: '0' },
    fields: [['std', 'Size', 's', screwOpts], ['d', 'Diameter', 'e', null, p => p.std === 'custom'],
      ['kind', 'Type', 's', [['simple', 'Simple'], ['cbore', 'Counterbore (socket head)'], ['csink', 'Countersink 90°']]],
      ['depth', 'Depth', 'e', null, null, 'Blank = through all'],
      ['cbd', 'Counterbore Ø', 'e', null, p => p.kind === 'cbore' && p.std === 'custom'], ['cbh', 'Counterbore depth', 'e', null, p => p.kind === 'cbore', 'Blank = head height'],
      ['csd', 'Countersink Ø', 'e', null, p => p.kind === 'csink' && p.std === 'custom']],
    note: 'The hole starts at the position point and goes down (−Z). Rotate it to drill sideways. Clearance sizes are ISO 273 medium; counterbores fit ISO 4762 heads + 1 mm; countersinks fit ISO 10642 heads.' },
  thread: { label: 'Thread', g: 'Features', solid: true, threadOps: true, def: { size: 'M8', d: '8', pitch: '', len: '12', hand: 'right', clr: '0.15' },
    fields: [['size', 'Size', 's', threadOpts], ['d', 'Major Ø', 'e', null, p => p.size === 'custom'], ['pitch', 'Pitch', 'e', null, null, 'Blank = standard coarse pitch. In inch parts: 1/20 for 20 TPI'],
      ['len', 'Length'], ['hand', 'Hand', 's', [['right', 'Right-hand'], ['left', 'Left-hand']]], ['clr', 'Radial clearance', 'e', null, (p, f) => f.op === 'cut', 'Internal threads only']],
    note: 'Helical ISO 68-1 style profile, made for printing — not gauge-accurate. Starts at the position point and runs up (+Z). External threads are chamfered at both ends. Below about M5 printed threads are weak; print large threads with 0.12–0.16 mm layers.' },
  fillet: { label: 'Fillet', g: 'Features', def: { r: '2', rule: 'pick', picks: [] },
    fields: [['r', 'Radius'], ['rule', 'Edges', 's', [['pick', 'Picked on the model'], ['top', 'All top edges'], ['bottom', 'All bottom edges'], ['vertical', 'All vertical edges'], ['outside', 'All outside edges'], ['inside', 'All inside edges'], ['all', 'All edges']]]],
    note: 'Rounds straight edges between flat faces. With Picked on the model, click near each edge in the 3D view to add or remove it. Curved edges (hole rims, rounded corners) are skipped — round those in the sketch or with a countersink instead.' },
  chamfer: { label: 'Chamfer', g: 'Features', def: { r: '1', rule: 'pick', picks: [] },
    fields: [['r', 'Size'], ['rule', 'Edges', 's', [['pick', 'Picked on the model'], ['top', 'All top edges'], ['bottom', 'All bottom edges'], ['vertical', 'All vertical edges'], ['outside', 'All outside edges'], ['inside', 'All inside edges'], ['all', 'All edges']]]],
    note: 'Equal-distance chamfer on straight edges between flat faces; curved edges are skipped. A bottom-edge chamfer of about 0.4 mm also hides elephant foot.' },
  shell: { label: 'Shell', g: 'Features', def: { t: '2', open: 'top' },
    fields: [['t', 'Wall'], ['open', 'Open face', 's', [['none', 'Closed (hollow)'], ['top', 'Top'], ['bottom', 'Bottom']]]],
    note: 'Hollows the whole solid built so far. Slow on detailed parts — put Shell before holes and small details.' },
  round: { label: 'Round edges', g: 'Features', def: { r: '1' }, fields: [['r', 'Radius']],
    note: 'Rounds every outside edge of the solid built so far. Inside corners stay sharp. Slow on detailed parts — keep it early in the tree.' },
  planecut: { label: 'Plane cut', g: 'Features', def: { axis: 'Z', off: '5', keep: 'below' },
    fields: [['axis', 'Plane normal', 's', [['X', 'X'], ['Y', 'Y'], ['Z', 'Z']]], ['off', 'Offset'], ['keep', 'Keep', 's', [['below', 'Below / behind'], ['above', 'Above / in front']]]],
    note: 'Cuts the solid with a flat plane — handy for splitting tall parts or test-printing a section.' },
  lpattern: { label: 'Linear pattern', g: 'Patterns', def: { ref: '', n: '3', dx: '10', dy: '0', dz: '0', n2: '1', ex: '0', ey: '10' },
    fields: [['ref', 'Feature to repeat', 'r'], ['n', 'Count (dir. 1)'], ['dx', 'Spacing X'], ['dy', 'Spacing Y'], ['dz', 'Spacing Z'], ['n2', 'Count (dir. 2)'], ['ex', 'Dir. 2 spacing X'], ['ey', 'Dir. 2 spacing Y']] },
  cpattern: { label: 'Circular pattern', g: 'Patterns', def: { ref: '', n: '6', angle: '360', cx: '0', cy: '0' },
    fields: [['ref', 'Feature to repeat', 'r'], ['n', 'Count'], ['angle', 'Total angle °'], ['cx', 'Axis X'], ['cy', 'Axis Y']], note: 'Repeats around a vertical (Z) axis.' },
  mirror: { label: 'Mirror', g: 'Patterns', def: { ref: 'body', plane: 'YZ', off: '0' },
    fields: [['ref', 'Mirror', 'r', 'body'], ['plane', 'Mirror plane', 's', [['YZ', 'YZ (flip X)'], ['XZ', 'XZ (flip Y)'], ['XY', 'XY (flip Z)']]], ['off', 'Plane offset']] },
  scale: { label: 'Scale', g: 'Other', def: { sx: '100', sy: '', sz: '' }, fields: [['sx', 'Scale X %'], ['sy', 'Scale Y %', 'e', null, null, 'Blank = same as X'], ['sz', 'Scale Z %', 'e', null, null, 'Blank = same as X']],
    note: 'Scales the whole solid — use it for shrink compensation.' },
  stl: { label: 'Imported mesh', g: 'Other', solid: true, noAdd: true, def: { s: '100' }, fields: [['s', 'Scale %']] }
};
export const GROUPS = ['Sketch', 'Primitives', 'Features', 'Patterns', 'Other'];

export const ICONS = {
  box: 'M4 8l8-4 8 4v8l-8 4-8-4z M4 8l8 4 8-4 M12 12v8',
  cylinder: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3z M5 6c0 1.7 3.1 3 7 3s7-1.3 7-3',
  sphere: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18 M3 12c0 2 4 3.5 9 3.5s9-1.5 9-3.5',
  tube: 'M5 6c0-1.7 3.1-3 7-3s7 1.3 7 3v12c0 1.7-3.1 3-7 3s-7-1.3-7-3z M9 6c0-.8 1.3-1.3 3-1.3s3 .5 3 1.3-1.3 1.3-3 1.3-3-.5-3-1.3',
  extrude: 'M4 15h10l6-4H10z M4 15V7l6-4h10v8 M14 15V7 M14 7l6-4 M4 7h10',
  revolve: 'M12 3v18 M8 5c-3 1-4 4-4 7s1 6 4 7 M16 5c3 1 4 4 4 7s-1 6-4 7 M17 3l-1 2 2 1',
  hole: 'M3 9l9-4 9 4v6l-9 4-9-4z M9 10.5c0 .8 1.3 1.5 3 1.5s3-.7 3-1.5-1.3-1.5-3-1.5-3 .7-3 1.5',
  thread: 'M8 3h8v18H8z M8 6l8 2 M8 10l8 2 M8 14l8 2 M8 18l8 2',
  shell: 'M3 8h18v12H3z M6 8v9h12V8',
  round: 'M4 20V10a6 6 0 0 1 6-6h10',
  fillet: 'M4 20V12a8 8 0 0 1 8-8h8 M4 20h16',
  chamfer: 'M4 20V10l6-6h10 M4 20h16',
  planecut: 'M3 14l18-4 M6 18l4-8h8l-4 8z',
  lpattern: 'M3 9h4v4H3z M10 9h4v4h-4z M17 9h4v4h-4z',
  cpattern: 'M12 3v3 M12 18v3 M3 12h3 M18 12h3 M5.6 5.6l2.1 2.1 M16.3 16.3l2.1 2.1 M5.6 18.4l2.1-2.1 M16.3 7.7l2.1-2.1',
  mirror: 'M12 3v18 M9 6L4 12l5 6z M15 6l5 6-5 6z',
  scale: 'M4 20h7v-7H4z M4 4h16v16 M14 10l6-6 M15 4h5v5',
  stl: 'M4 18l8-14 8 14z M8 11h8',
  part: 'M4 8l8-4 8 4v8l-8 4-8-4z'
};
export const icon = (t, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"><path d="${ICONS[t] || ICONS.part}"/></svg>`;

export const SHAPE_OPTS = SHAPES;
export const SKETCH_FIELDS = [
  ['w', 'Width', 'e', null, s => s.shape === 'rect'], ['h', 'Height', 'e', null, s => s.shape === 'rect'],
  ['w', 'Length', 'e', null, s => s.shape === 'slot'], ['d', 'Width', 'e', null, s => s.shape === 'slot'],
  ['d', 'Diameter', 'e', null, s => s.shape === 'circle'],
  ['n', 'Sides', 'e', null, s => s.shape === 'polygon'], ['d', 'Size', 'e', null, s => s.shape === 'polygon'],
  ['across', 'Size is across', 's', [['flats', 'Flats'], ['corners', 'Corners']], s => s.shape === 'polygon'],
  ['fillet', 'Corner radius', 'e', null, s => ['rect', 'slot', 'polygon'].includes(s.shape)],
  ['cutouts', 'Round cut-outs', 't', null, s => ['rect', 'circle', 'slot', 'polygon'].includes(s.shape), 'x, y, Ø; x, y, Ø …']
];

let n = 0;
export const uid = () => Date.now().toString(36).slice(-5) + (n++).toString(36) + Math.random().toString(36).slice(2, 5);

export function feat(type, name, op, p = {}, sk) {
  const d = DEFS[type];
  const f = { id: uid(), type, name, op: op || (d.fixedOp || (d.solid ? 'add' : '')), off: false, p: { ...d.def, x: '0', y: '0', z: d.def.z ?? '0', rx: '0', ry: '0', rz: '0', ...p } };
  if (d.sketch) f.sk = JSON.parse(JSON.stringify({ ...d.defSk, ...(sk || {}) }));
  return f;
}
export const partDoc = (vars = [], features = [], units = 'mm') => ({ vars, features, holeComp: '0', quality: 'normal', units });
export function newPart(name, doc, extra = {}) { return { id: uid(), name, kind: 'feature', partNo: '', material: 'PLA', color: '#8fa7c4', doc: doc || partDoc(), ...extra }; }

// ---------- Templates ----------
function plate() {
  const v = [{ name: 'L', expr: '80' }, { name: 'W', expr: '50' }, { name: 'T', expr: '6' }, { name: 'inset', expr: '8' }];
  const h = feat('hole', 'Bolt hole', 'cut', { std: 'custom', d: '9', x: '-L/2+inset', y: '-W/2+inset', z: 'T' });
  return newPart('Base plate', partDoc(v, [
    feat('box', 'Plate', 'add', { w: 'L', d: 'W', h: 'T', r: '5' }), h,
    feat('lpattern', 'Hole pattern', '', { ref: h.id, n: '2', dx: 'L-2*inset', dy: '0', n2: '2', ex: '0', ey: 'W-2*inset' }),
    feat('extrude', 'Centre slot', 'cut', { h: 'T' }, { shape: 'slot', w: '36', d: '10' })
  ]), { partNo: 'PS-100', color: '#8fa7c4' });
}
function spacer() {
  const v = [{ name: 'H', expr: '10' }];
  return newPart('Spacer', partDoc(v, [feat('tube', 'Spacer', 'add', { od: '14', id: '9', h: 'H' })]), { partNo: 'PS-101', color: '#d9924a' });
}
function bolt() {
  const v = [{ name: 'L', expr: '25' }, { name: 'AF', expr: '13' }, { name: 'k', expr: '5.3' }];
  return newPart('Hex bolt M8', partDoc(v, [
    feat('extrude', 'Head', 'add', { h: 'k' }, { shape: 'polygon', n: '6', d: 'AF', across: 'flats' }),
    feat('thread', 'Thread M8', 'add', { size: 'M8', len: 'L', z: 'k' })
  ]), { partNo: 'PS-102', color: '#6f7782', note: 'Head AF 13, k 5.3 per ISO 4017 nominal' });
}
function nut() {
  const v = [{ name: 'AF', expr: '13' }, { name: 'm', expr: '6.8' }];
  return newPart('Hex nut M8', partDoc(v, [
    feat('extrude', 'Body', 'add', { h: 'm' }, { shape: 'polygon', n: '6', d: 'AF', across: 'flats' }),
    feat('thread', 'Thread M8', 'cut', { size: 'M8', len: 'm' })
  ]), { partNo: 'PS-103', color: '#a4abb5' });
}
function box() {
  const v = [{ name: 'L', expr: '90' }, { name: 'W', expr: '60' }, { name: 'H', expr: '35' }, { name: 'wall', expr: '2' }];
  const so = feat('tube', 'Standoff', 'add', { od: '7', id: '2.5', h: '8', x: '-L/2+wall+5', y: '-W/2+wall+5', z: 'wall' });
  return newPart('Project box', partDoc(v, [
    feat('box', 'Outer', 'add', { w: 'L', d: 'W', h: 'H', r: '5' }),
    feat('shell', 'Hollow', '', { t: 'wall', open: 'top' }), so,
    feat('lpattern', 'Standoffs', '', { ref: so.id, n: '2', dx: 'L-2*wall-10', n2: '2', ey: 'W-2*wall-10' }),
    feat('box', 'USB opening', 'cut', { w: '12', d: 'wall*4', h: '6', r: '0', y: '-W/2', z: 'wall+10' })
  ]), { partNo: 'PS-200' });
}
function standoff() {
  const v = [{ name: 'AF', expr: '5.5' }, { name: 'L', expr: '20' }];
  return newPart('Hex standoff M3', partDoc(v, [
    feat('extrude', 'Body', 'add', { h: 'L' }, { shape: 'polygon', n: '6', d: 'AF', across: 'flats' }),
    feat('hole', 'Tap hole', 'cut', { std: 'custom', d: '2.5', z: 'L' })
  ]), { partNo: 'PS-201', note: '2.5 mm = ISO tap drill for M3 × 0.5' });
}
function knob() {
  const r = feat('revolve', 'Body', 'add', {}, { shape: 'sketch', ents: [{ t: 'poly', pts: [[0, 0, 0], [15, 0, 1], [15, 12, 0], [12, 16, 2], [0, 16, 0]] }] });
  const g = feat('cylinder', 'Grip flute', 'cut', { d: '3', h: '12', x: '15.6' });
  return newPart('Knob', partDoc([], [r, g,
    feat('cpattern', 'Flutes', '', { ref: g.id, n: '18' }),
    feat('cylinder', 'Shaft bore', 'cut', { d: '6.2', h: '12' }),
    feat('box', 'D flat', 'add', { w: '7', d: '2', h: '12', y: '2.6' })
  ]), { partNo: 'PS-202', color: '#3c4a5c', note: 'For a 6 mm D-shaft' });
}
function bracket() {
  const v = [{ name: 't', expr: '4' }, { name: 'a', expr: '40' }, { name: 'b', expr: '30' }, { name: 'w', expr: '25' }];
  const e = feat('extrude', 'L profile', 'add', { h: 'w', mid: true, rx: '90' }, { shape: 'sketch', ents: [{ t: 'poly', pts: [[0, 0, 1], [40, 0, 1], [40, 4, 1], [4, 4, 3], [4, 30, 1], [0, 30, 1]] }] });
  return newPart('L bracket', partDoc(v, [e,
    feat('hole', 'Base hole', 'cut', { std: 'M4', kind: 'csink', x: '26', y: '0', z: 't' }),
    feat('hole', 'Wall hole', 'cut', { std: 'M4', kind: 'csink', x: 't', y: '0', z: '19', ry: '90' })
  ]), { partNo: 'PS-203', note: 'Profile sketch uses fixed numbers; edit it in the sketch' });
}
export const TEMPLATES = [
  { id: 'sample', name: 'Sample clamp assembly', desc: 'Plate, spacers, M8 bolts and nuts placed in an assembly, with a drawing and BOM.', project: true },
  { id: 'plate', name: 'Base plate', desc: 'Plate with a 2×2 hole pattern and a slot.', make: plate },
  { id: 'box', name: 'Project box', desc: 'Shelled enclosure with standoffs and a USB opening.', make: box },
  { id: 'bracket', name: 'L bracket', desc: 'Sketched L profile with countersunk M4 holes.', make: bracket },
  { id: 'standoff', name: 'Hex standoff M3', desc: 'Hex body with an M3 tap hole.', make: standoff },
  { id: 'bolt', name: 'Hex bolt M8', desc: 'Hex head with a printable M8 thread.', make: bolt },
  { id: 'nut', name: 'Hex nut M8', desc: 'Hex nut with an internal M8 thread.', make: nut },
  { id: 'knob', name: 'Knob', desc: 'Revolved knob with flutes and a D-shaft bore.', make: knob },
  { id: 'blank', name: 'Blank part', desc: 'Empty feature tree.', make: () => newPart('Part', partDoc([], [feat('box', 'Box 1', 'add')])) }
];

export function sampleProject() {
  const P = plate(), S = spacer(), B = bolt(), N = nut();
  const items = [];
  const xs = [-32, 32], ys = [-17, 17];
  for (const x of xs) for (const y of ys) {
    items.push({ id: uid(), part: N.id, x, y, z: 0, rx: 0, ry: 0, rz: 0 });
    items.push({ id: uid(), part: S.id, x, y, z: 6.8, rx: 0, ry: 0, rz: 0 });
    items.push({ id: uid(), part: B.id, x, y, z: 28.1, rx: 180, ry: 0, rz: 0 });
  }
  items.unshift({ id: uid(), part: P.id, x: 0, y: 0, z: 16.8, rx: 0, ry: 0, rz: 0 });
  return {
    v: 1, name: 'Clamp assembly', parts: [P, S, B, N], active: P.id,
    asm: { items }, settings: { infill: 15, costKg: 25, currency: 'CAD' },
    dwg: { src: 'asm', sheet: 'ANSI-B', scale: 'auto', drawnBy: '', notes: 'General tolerances: ISO 2768-m\nAll dimensions in mm', views: { front: true, top: true, right: true, iso: true, section: false }, gdt: [], datums: [] }
  };
}
export { blank };
