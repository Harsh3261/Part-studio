// 3D viewport: physically based shading, studio environment, A1 mini plate, section, overhang map, measure, picking.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

THREE.Object3D.DEFAULT_UP.set(0, 0, 1);
export let BED = [180, 180, 180]; export let BEDNAME = 'Bambu Lab A1 mini';

export function geoFromMesh(m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  if (m.tri) g.setIndex(new THREE.BufferAttribute(m.tri, 1));
  const c = toCreasedNormals(g, 32 * Math.PI / 180);
  c.computeBoundingBox(); c.computeBoundingSphere();
  return c;
}
export function edgesFrom(geo) { return new THREE.EdgesGeometry(geo, 28); }

function plateTexture(dark) {
  const [bx, by] = BED; const s = 2048 / Math.max(bx, by);
  const c = document.createElement('canvas'); c.width = Math.round(bx * s); c.height = Math.round(by * s);
  const x = c.getContext('2d');
  x.fillStyle = dark ? '#26282c' : '#c9cdd3'; x.fillRect(0, 0, c.width, c.height);
  const line = (a, b, cc, dd, major) => { x.strokeStyle = major ? (dark ? 'rgba(255,255,255,.22)' : 'rgba(0,0,0,.25)') : (dark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.09)'); x.lineWidth = major ? 3 : 2; x.beginPath(); x.moveTo(a, b); x.lineTo(cc, dd); x.stroke(); };
  for (let i = 0; i <= bx; i += 10) line(i * s, 0, i * s, c.height, i % 50 === 0);
  for (let i = 0; i <= by; i += 10) line(0, c.height - i * s, c.width, c.height - i * s, i % 50 === 0);
  x.fillStyle = dark ? 'rgba(255,255,255,.35)' : 'rgba(0,0,0,.4)'; x.font = '600 40px "IBM Plex Sans",sans-serif';
  x.fillText(`${BEDNAME}  ·  ${bx} × ${by} mm`, 30, c.height - 34);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t;
}

export class Viewer {
  constructor(host) {
    this.host = host;
    const r = this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    r.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    r.outputColorSpace = THREE.SRGBColorSpace; r.toneMapping = THREE.ACESFilmicToneMapping; r.toneMappingExposure = 1.05;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFSoftShadowMap; r.localClippingEnabled = true;
    host.prepend(r.domElement);
    this.scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(r); this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.camera = new THREE.PerspectiveCamera(35, 1, 0.5, 20000);
    this.controls = new OrbitControls(this.camera, r.domElement);
    this.controls.enableDamping = true; this.controls.dampingFactor = 0.12; this.controls.screenSpacePanning = true;
    this.controls.addEventListener('change', () => this.render());
    this.key = new THREE.DirectionalLight(0xffffff, 1.6); this.key.castShadow = true;
    this.key.shadow.mapSize.set(2048, 2048); this.key.shadow.bias = -0.0004; this.key.shadow.normalBias = 0.6;
    this.scene.add(this.key, this.key.target, new THREE.HemisphereLight(0xffffff, 0x444a55, 0.5));
    this.dark = matchMedia('(prefers-color-scheme: dark)').matches;
    this.bed = new THREE.Group(); this.scene.add(this.bed); this.makeBed();
    this.content = new THREE.Group(); this.scene.add(this.content);
    this.overlay = new THREE.Group(); this.scene.add(this.overlay);
    this.clip = new THREE.Plane(new THREE.Vector3(0, 0, -1), 1e5); this.clipOn = false;
    this.showEdges = true; this.overhang = false;
    this.items = []; this.pickables = [];
    this.camera.position.set(220, -260, 200); this.controls.target.set(0, 0, 20);
    new ResizeObserver(() => this.resize()).observe(host); this.resize();
    const loop = () => { if (this.controls.update()) this.render(); requestAnimationFrame(loop); }; loop();
    let down = null;
    r.domElement.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
    r.domElement.addEventListener('pointerup', e => {
      if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;
      const hit = this.raycast(e); this.onPick && this.onPick(hit, e);
    });
  }
  setBed(name, dims) { BEDNAME = name; BED = dims; this.makeBed(); this.render(); }
  setTheme(dark) { if (dark === this.dark) return; this.dark = dark; this.makeBed(); this.render(); }
  makeBed() {
    for (const c of [...this.bed.children]) { this.bed.remove(c); c.geometry?.dispose(); }
    const tex = plateTexture(this.dark);
    const [bx, by, bz] = BED;
    const plate = new THREE.Mesh(new THREE.BoxGeometry(bx, by, 2), [0, 0, 0, 0, 0, 0].map((_, i) => i === 4
      ? new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0.1 })
      : new THREE.MeshStandardMaterial({ color: this.dark ? 0x1c1d20 : 0xa7acb3, roughness: 0.7 })));
    plate.position.z = -1.02; plate.receiveShadow = true; this.bed.add(plate);
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(bx, by), new THREE.ShadowMaterial({ opacity: this.dark ? 0.45 : 0.25 }));
    sh.position.z = 0.01; sh.receiveShadow = true; this.bed.add(sh);
    const vol = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(bx, by, bz)), new THREE.LineDashedMaterial({ color: this.dark ? 0x5a6270 : 0x8a919b, dashSize: 4, gapSize: 3, transparent: true, opacity: 0.6 }));
    vol.position.z = bz / 2; vol.computeLineDistances(); this.bed.add(vol);
    const ax = (c, v) => { const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.05), new THREE.Vector3(...v)]); return new THREE.Line(g, new THREE.LineBasicMaterial({ color: c })); };
    this.bed.add(ax(0xe0524a, [25, 0, 0.05]), ax(0x4cbf6e, [0, 25, 0.05]), ax(0x4a8fe0, [0, 0, 25]));
  }
  resize() {
    const w = this.host.clientWidth, h = this.host.clientHeight; if (!w || !h) return;
    this.renderer.setSize(w, h, false); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.render();
  }
  render() {
    if (this._raf) return;
    this._raf = requestAnimationFrame(() => { this._raf = 0; this.renderer.render(this.scene, this.camera); });
  }
  clear() {
    for (const c of [...this.content.children]) this.content.remove(c);
    this.items = []; this.pickables = []; this.clearMeasure();
  }
  material(color, opts = {}) {
    return new THREE.MeshPhysicalMaterial({ color, roughness: 0.42, metalness: 0.02, clearcoat: 0.25, clearcoatRoughness: 0.5, side: THREE.FrontSide,
      clippingPlanes: this.clipOn ? [this.clip] : [], polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, ...opts });
  }
  // items: [{id, geo, edges, color, matrix (THREE.Matrix4), sel, ghost}]
  setItems(items) {
    this.clear();
    for (const it of items) {
      const g = new THREE.Group(); g.userData.id = it.id;
      if (it.matrix) { g.matrixAutoUpdate = false; g.matrix.copy(it.matrix); }
      if (it.ghost) {
        const m = new THREE.Mesh(it.geo, new THREE.MeshBasicMaterial({ color: it.color, transparent: true, opacity: 0.22, depthWrite: false }));
        const e = new THREE.LineSegments(it.edges, new THREE.LineBasicMaterial({ color: it.color, transparent: true, opacity: 0.85 }));
        g.add(m, e); this.content.add(g); continue;
      }
      let geo = it.geo;
      const mat = this.material(it.color, it.sel ? { emissive: new THREE.Color(0x2a6fd6), emissiveIntensity: 0.35 } : {});
      if (this.overhang) { geo = this.overhangGeo(geo, it.matrix); mat.vertexColors = true; mat.color.set(0xffffff); }
      const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.id = it.id;
      g.add(mesh); this.pickables.push(mesh);
      if (this.clipOn) { const back = new THREE.Mesh(it.geo, new THREE.MeshBasicMaterial({ color: 0xd9534a, side: THREE.BackSide, clippingPlanes: [this.clip] })); g.add(back); }
      if (this.showEdges && it.edges) g.add(new THREE.LineSegments(it.edges, new THREE.LineBasicMaterial({ color: this.dark ? 0x0b0c0e : 0x22262c, transparent: true, opacity: 0.75, clippingPlanes: this.clipOn ? [this.clip] : [] })));
      this.content.add(g); this.items.push(it);
    }
    this.updateLight(); this.render();
  }
  overhangGeo(geo, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    const p = g.attributes.position; const col = new Float32Array(p.count * 3);
    const base = new THREE.Color(0x9aa6b4), warn = new THREE.Color(0xf0a63a), bad = new THREE.Color(0xe0453a);
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    const nm = matrix ? new THREE.Matrix3().getNormalMatrix(matrix) : null;
    const box = new THREE.Box3().setFromBufferAttribute(p); if (matrix) box.applyMatrix4(matrix);
    for (let i = 0; i < p.count; i += 3) {
      a.fromBufferAttribute(p, i); b.fromBufferAttribute(p, i + 1); c.fromBufferAttribute(p, i + 2);
      if (matrix) { a.applyMatrix4(matrix); b.applyMatrix4(matrix); c.applyMatrix4(matrix); }
      n.subVectors(c, b).cross(a.clone().sub(b)).normalize().negate();
      const minz = Math.min(a.z, b.z, c.z);
      let k = base; if (minz > box.min.z + 0.3) { if (n.z < -0.866) k = bad; else if (n.z < -0.707) k = warn; }
      for (let j = 0; j < 3; j++) { col[3 * (i + j)] = k.r; col[3 * (i + j) + 1] = k.g; col[3 * (i + j) + 2] = k.b; }
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3)); return g;
  }
  bounds() {
    this.scene.updateMatrixWorld(true); const b = new THREE.Box3();
    this.content.traverse(o => { if (o.isMesh && o.material && !o.material.transparent) { const bb = o.geometry.boundingBox || (o.geometry.computeBoundingBox(), o.geometry.boundingBox); b.union(bb.clone().applyMatrix4(o.matrixWorld)); } });
    return b;
  }
  updateLight() {
    const b = this.bounds(); const c = b.isEmpty() ? new THREE.Vector3() : b.getCenter(new THREE.Vector3());
    const r = b.isEmpty() ? 100 : Math.max(60, b.getSize(new THREE.Vector3()).length());
    this.key.position.set(c.x + r * 0.6, c.y - r * 0.9, c.z + r * 1.6); this.key.target.position.copy(c);
    const s = this.key.shadow.camera; s.left = s.bottom = -r; s.right = s.top = r; s.near = 1; s.far = r * 5; s.updateProjectionMatrix();
  }
  view(name) {
    const b = this.bounds(); const empty = b.isEmpty();
    const c = empty ? new THREE.Vector3(0, 0, 20) : b.getCenter(new THREE.Vector3());
    const rad = empty ? 110 : Math.max(8, b.getSize(new THREE.Vector3()).length() / 2);
    const dirs = { iso: [1, -1.15, 0.85], top: [0, -0.0001, 1], front: [0, -1, 0], right: [1, 0, 0], back: [0, 1, 0], bottom: [0, 0.0001, -1] };
    const d = new THREE.Vector3(...(dirs[name] || dirs.iso)).normalize();
    const dist = rad / Math.sin(this.camera.fov * Math.PI / 360) * (this.camera.aspect < 1 ? 1.25 / this.camera.aspect : 1.1);
    if (name === 'fit') { const cur = this.camera.position.clone().sub(this.controls.target).normalize(); d.copy(cur); }
    this.controls.target.copy(c); this.camera.position.copy(c).addScaledVector(d, dist);
    this.camera.near = dist / 200; this.camera.far = dist * 20; this.camera.updateProjectionMatrix(); this.controls.update(); this.render();
  }
  setSection(on, axis, pos, flip) {
    this.clipOn = on;
    const n = { X: [1, 0, 0], Y: [0, 1, 0], Z: [0, 0, 1] }[axis];
    const s = flip ? 1 : -1;
    this.clip.normal.set(n[0] * s, n[1] * s, n[2] * s); this.clip.constant = -s * pos;
  }
  raycast(e) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const v = new THREE.Vector2((e.clientX - rect.left) / rect.width * 2 - 1, -(e.clientY - rect.top) / rect.height * 2 + 1);
    const rc = new THREE.Raycaster(); rc.setFromCamera(v, this.camera);
    const hits = rc.intersectObjects(this.pickables, false).filter(h => !this.clipOn || this.clip.distanceToPoint(h.point) >= 0);
    return hits[0] || null;
  }
  clearMeasure() { for (const c of [...this.overlay.children]) this.overlay.remove(c); this.render(); }
  marker(p, r) {
    const m = new THREE.Mesh(new THREE.SphereGeometry(r, 16, 12), new THREE.MeshBasicMaterial({ color: 0xff7a1a, depthTest: false }));
    m.position.copy(p); m.renderOrder = 10; this.overlay.add(m); this.render();
  }
  line(a, b) {
    const l = new THREE.Line(new THREE.BufferGeometry().setFromPoints([a, b]), new THREE.LineBasicMaterial({ color: 0xff7a1a, depthTest: false }));
    l.renderOrder = 10; this.overlay.add(l); this.render();
  }
}
