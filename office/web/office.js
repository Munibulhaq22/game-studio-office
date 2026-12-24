// The 3D office: light, camera, who sits where, and what everybody does.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { Kit } from './kit.js';
import { Person } from './people.js';
import { buildRoom, drawScreen, showPrize, ROOMS, HALL, SPINE } from './room.js';

const stage = document.getElementById('stage'), tags = document.getElementById('tags');
const night = matchMedia('(prefers-color-scheme: dark)'), calm = matchMedia('(prefers-reduced-motion: reduce)');
const BUSY = new Set(['working', 'thinking', 'waiting']);

const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
stage.prepend(renderer.domElement);
const scene = new THREE.Scene();
scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
const camera = new THREE.PerspectiveCamera(27, 1, 2, 220);
const controls = new OrbitControls(camera, renderer.domElement);
Object.assign(controls, { enableDamping: true, maxPolarAngle: 1.36, minDistance: 2.2, maxDistance: 150 });

const sky = new THREE.HemisphereLight(), sun = new THREE.DirectionalLight();
sun.position.set(15, 27, 17);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -23, right: 23, top: 19, bottom: -19, near: 5, far: 65 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.025;
sun.shadow.radius = 4;
scene.add(sky, sun);
const room = buildRoom(scene), { desks } = room;
const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), new THREE.ShadowMaterial({ opacity: 0.16 }));
ground.rotation.x = -Math.PI / 2; ground.position.y = -0.68; ground.receiveShadow = true;
scene.add(ground);

// ---------- picture quality: soft contact shadows and glow, dropped if this PC is slow ----------
const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
const corners = new GTAOPass(scene, camera, 1, 1), bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.2, 0.5, 0.95);
corners.updateGtaoMaterial({ radius: 0.55, distanceExponent: 1.4, thickness: 1.2, scale: 1.15, samples: 12, screenSpaceRadius: false });
corners.blendIntensity = 0.95;
{      // flat things (glass, light, faces) would leave dirty marks
  const hide = corners.overrideVisibility.bind(corners), show = corners.restoreVisibility.bind(corners);
  let hidden = [];
  corners.overrideVisibility = () => { hidden = [...room.flat, ...faces(), ground].filter(o => o.visible); hidden.forEach(o => { o.visible = false; }); hide(); };
  corners.restoreVisibility = () => { show(); hidden.forEach(o => { o.visible = true; }); };
}
composer.addPass(new RenderPass(scene, camera));
composer.addPass(corners);
composer.addPass(bloom);
composer.addPass(new OutputPass());
let fancy = true, slow = 0, frames = 0;
function watchSpeed(dt) {      // checks real frames only, not a page left in the background
  if (!fancy || document.hidden || dt > 0.2 || ++frames < 40) return;
  slow = slow * 0.96 + dt * 0.04;
  if (frames > 140 && slow > 0.036) { if (corners.enabled) { corners.enabled = false; frames = 0; slow = 0; } else { fancy = false; renderer.setPixelRatio(1); resize(); } }
}

function setLight() {
  const n = night.matches;
  scene.background = new THREE.Color(n ? '#2b2a47' : '#e8dccb');
  scene.environmentIntensity = n ? 0.16 : 0.4;
  sky.color.set(n ? '#7f86c9' : '#fff8ec'); sky.groundColor.set(n ? '#3a2c3a' : '#cfae8c'); sky.intensity = n ? 0.55 : 0.95;
  sun.color.set(n ? '#8c9cff' : '#ffe9c9'); sun.intensity = n ? 0.55 : 2.5;
  room.lights.forEach(l => { l.intensity = n ? l.userData.power : 0; });
  room.glow.forEach(([m, day, dark]) => { m.emissiveIntensity = n ? dark : day; });
  room.sunny.opacity = n ? 0 : 0.5;
  room.pool.opacity = n ? 1 : 0.55;
  room.neon.color.setScalar(n ? 1.25 : 1);
  room.drawCity(n);
  bloom.strength = n ? 0.42 : 0.1; bloom.threshold = n ? 0.85 : 1;
}

// ---------- the cat and the little cleaning robot ----------
const cat = (() => {
  const g = new THREE.Group(), fur = '#e39a4f', white = '#fff4e2', body = new Kit().add(new THREE.CapsuleGeometry(0.11, 0.2, 8, 18), (x, y) => Math.sin(y * 48) > 0.55 ? '#c97a34' : fur, 0, 0.2, 0, { r: [1.57, 0, 0] })
    .ball(0.115, fur, 0, 0.33, 0.24, { s: [1.1, 0.95, 0.95] }).ball(0.05, white, 0, 0.3, 0.335, { s: [1.2, 0.8, 0.7] }).ball(0.012, '#d9777f', 0, 0.318, 0.37);
  for (const s of [-1, 1]) body.add(new THREE.ConeGeometry(0.045, 0.08, 4), fur, s * 0.07, 0.445, 0.23, { r: [0, 0.8, s * -0.2] }).ball(0.016, '#23202a', s * 0.045, 0.345, 0.335);
  g.add(body.mesh());
  const legs = [[-0.06, 0.12], [0.06, 0.12], [-0.06, -0.12], [0.06, -0.12]].map(([x, z], i) => { const l = new THREE.Group(); l.add(new Kit().pill(0.03, 0.1, i < 2 ? white : fur, 0, -0.07, 0).mesh()); l.position.set(x, 0.15, z); g.add(l); return l; });
  const tail = new THREE.Group(); tail.add(new Kit().limb([[0, 0, 0, 0.026], [0, 0.06, -0.12, 0.026], [0, 0.2, -0.17, 0.024], [0, 0.3, -0.12, 0.018]], fur).mesh()); tail.position.set(0, 0.24, -0.2); g.add(tail);
  scene.add(g);
  const places = [[1.3, 2.4], [-1, 2.5], [0.4, 3.6], [-4.4, 4.2], [4.8, 4.2], [0.2, 4.2]];
  let at = 0, rest = 5;
  g.position.set(places[0][0], 0.05, places[0][1]);
  return (dt, t) => {
    const [x, z] = places[at], dx = x - g.position.x, dz = z - g.position.z, d = Math.hypot(dx, dz), going = d > 0.05 && !calm.matches;
    if (going) { const s = Math.min(d, dt * 0.8); g.position.x += dx / d * s; g.position.z += dz / d * s; const a = Math.atan2(dx, dz) - g.rotation.y; g.rotation.y += Math.atan2(Math.sin(a), Math.cos(a)) * Math.min(1, dt * 5); }
    else if ((rest -= dt) < 0) { rest = 14 + at * 5; at = (at + 1) % places.length; }
    legs.forEach((l, i) => { l.rotation.x = going ? Math.sin(t * 11 + (i % 3 ? Math.PI : 0)) * 0.6 : i < 2 ? -0.25 : 0.9; });
    g.children[0].position.y = going ? 0 : -0.03;
    tail.rotation.set(0, Math.sin(t * 1.4) * 0.4, Math.sin(t * 1.9) * 0.35);
  };
})();
const vacuum = (() => {
  const m = new Kit().tube(0.24, 0.25, 0.08, '#f6efe2', 0, 0.075, 0).tube(0.13, 0.13, 0.02, '#3b3d46', 0, 0.12, 0).ball(0.02, '#5fd38d', 0, 0.125, 0.18).mesh(), route = [[-14.5, -HALL], [14.5, -HALL], [SPINE, -HALL], [SPINE, HALL], [14.5, HALL], [-14.5, HALL], [-SPINE, HALL], [-SPINE, -HALL]];
  let at = 1;
  m.position.set(-9, 0, -HALL); scene.add(m);
  return dt => { if (calm.matches) return; const dx = route[at][0] - m.position.x, dz = route[at][1] - m.position.z, d = Math.hypot(dx, dz), s = dt * 0.55; if (d <= s) at = (at + 1) % route.length; else { m.position.x += dx / d * s; m.position.z += dz / d * s; m.rotation.y = Math.atan2(dx, dz); } };
})();

// ---------- people ----------
const people = new Map(), halo = new THREE.RingGeometry(0.4, 0.5, 40);
const faces = () => [party, ...[...people.values()].flatMap(p => [p.patch, p.halo])];
let selected = null, onSelect = () => {}, spareOut = false;
function addPerson(info) {
  const p = new Person(info);
  p.home = desks.get(info.id) ?? (spareOut ? null : (spareOut = true, desks.get('spare1')));
  p.group.traverse(o => { if (o.userData.flat) p.patch = o; });
  p.halo = new THREE.Mesh(halo, new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, toneMapped: false }));
  p.halo.rotation.x = -Math.PI / 2; p.halo.position.y = 0.085; p.halo.renderOrder = 3;
  p.group.add(p.halo);
  p.tag = document.createElement('button');
  p.tag.className = 'tag';
  p.tag.append(document.createElement('b'), document.createElement('span'), document.createElement('i'));
  p.tag.children[0].after(p.tag.children[2]);
  p.tag.onclick = () => onSelect(info.id);
  tags.append(p.tag);
  scene.add(p.group);
  people.set(info.id, p);
  return p;
}
export function clearPeople() {
  for (const p of people.values()) { scene.remove(p.group); p.group.traverse(o => { if (o.isMesh) o.geometry !== halo && o !== p.patch && o.geometry.dispose(); }); p.face.texture.dispose(); p.tag.remove(); if (p.home) { Object.assign(p.home, { busy: false, show: null, image: null, seen: '' }); drawScreen(p.home, 0); } }
  people.clear();
  spareOut = false;
}
function freeSpot(p) {      // about a third of the free people stay at their own desk
  const taken = new Set([...people.values()].map(o => o.goal)), open = room.spots.filter(s => !taken.has(s)), n = p.seed * 7 + Math.floor((p.moves = (p.moves ?? 0) + 1) * 5.3);
  if (p.home && (n % 3 < 1 || !open.length)) return p.home;
  return open[n % (open.length || 1)] ?? p.home ?? room.spots[0];
}
const onHall = q => Math.abs(Math.abs(q.z) - HALL) < 0.01;
function send(p, goal, hurry) {
  if (p.goal === goal) return;
  const end = goal.spot ?? goal;
  if (!p.goal || calm.matches || document.hidden) p.place(end);
  else {
    const left = p.path.findIndex(onHall), out = p.path.length && left >= 0 ? p.path.slice(0, left + 1) : p.goal.way, back = [...goal.way].reverse(), from = out.at(-1), to = back[0], between = [];
    if (Math.abs(from.z - to.z) > 0.01) { const x = Math.abs(from.x + to.x) < 0.01 ? SPINE : Math.sign(from.x + to.x) * SPINE; between.push({ x, z: from.z }, { x, z: to.z }); }
    p.walk([...out, ...between, ...back], end);
    p.speed = hurry ? 3.4 : 1.7 + p.seed % 5 * 0.12;
  }
  p.goal = goal;
  p.until = 25 + (p.seed * 13 + (p.moves ?? 0) * 17) % 50;
}
function putOnScreen(desk, info, busy) {
  const steps = info.feed ?? [], seen = JSON.stringify([busy, info.screen, steps.slice(0, 9).map(s => [s.text, s.failed])]);
  if (desk.seen === seen) return;
  Object.assign(desk, { seen, busy, show: info.screen, steps });
  const key = info.screen?.key;
  if (!key) desk.image = null;
  else if (busy && desk.imageKey !== key) {
    desk.imageKey = key;
    const img = new Image();
    img.onload = () => { if (desk.imageKey === key) { desk.image = img; drawScreen(desk, 0); } };
    img.src = 'api/screen?key=' + encodeURIComponent(key);
  }
  drawScreen(desk, 0);
}

// ---------- rewards: confetti and a floating star ----------
const party = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.05, 0.085), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), 240), bits = [], blank = new THREE.Object3D();
party.frustumCulled = false; party.count = 0; scene.add(party);
{ const c = new THREE.Color(); for (let i = 0; i < 240; i++) party.setColorAt(i, c.set(['#fbb315', '#e8623d', '#5fb88a', '#6aa9ec', '#c98bd0', '#ffffff'][i % 6])); }
function reward(p, gained) {
  p.cheer = 3; p.until = Math.max(p.until ?? 0, 4);
  const note = document.createElement('div');
  note.className = 'gain'; note.textContent = `★ +${gained}`; tags.append(note); p.gain = note;
  setTimeout(() => { note.remove(); if (p.gain === note) p.gain = null; }, 2600);
  if (calm.matches) return;
  const { x, z } = p.group.position;
  for (let i = 0; i < 60; i++) { const a = Math.random() * 6.28, out = 0.5 + Math.random() * 1.2; bits.push({ x, y: 1.5, z, vx: Math.cos(a) * out, vy: 2.2 + Math.random() * 1.8, vz: Math.sin(a) * out, spin: Math.random() * 9, life: 2.6 }); }
  bits.splice(0, Math.max(0, bits.length - 240));
}
function drawParty(dt) {
  if (!bits.length && !party.count) return;
  for (const b of bits) { b.life -= dt; b.vy -= dt * 4.2; b.vx *= 1 - dt * 0.9; b.vz *= 1 - dt * 0.9; b.x += b.vx * dt; b.y = Math.max(0.1, b.y + Math.max(b.vy, -1.3) * dt); b.z += b.vz * dt; }
  for (let i = bits.length - 1; i >= 0; i--) if (bits[i].life <= 0) bits.splice(i, 1);
  bits.forEach((b, i) => { blank.position.set(b.x, b.y, b.z); blank.rotation.set(b.life * b.spin, b.spin, b.life * 3); blank.scale.setScalar(Math.min(1, b.life * 2)); blank.updateMatrix(); party.setMatrixAt(i, blank.matrix); });
  party.count = bits.length; party.instanceMatrix.needsUpdate = true;
}
/** Show the latest data. Returns the ids of people who just finished a job. */
export function showPeople(list, describe) {
  const finished = [];
  for (const info of list) {
    const p = people.get(info.id) ?? addPerson(info), was = BUSY.has(p.state), busy = BUSY.has(info.state);
    if (p.info && was && info.state === 'done' && info.id !== 'manager') { finished.push(info.id); p.cheer = 2.4; p.until = 3; }
    p.info = info;
    p.state = info.state;
    if (p.home && (busy || info.id === 'manager')) send(p, p.home, true);
    else if (!p.goal) send(p, freeSpot(p));
    if (p.home) putOnScreen(p.home, info, busy);
    const stars = info.rewards?.stars;
    if (stars !== undefined) {
      if (p.home && info.id !== 'manager') showPrize(p.home, stars >= 40 ? 3 : stars >= 15 ? 2 : stars >= 5 ? 1 : 0);
      if (p.stars !== undefined && stars > p.stars) reward(p, stars - p.stars);
      p.stars = stars;
    }
    p.tag.children[0].textContent = info.name;
    p.tag.children[1].textContent = stars ? `★ ${stars}` : '';
    p.tag.children[2].textContent = busy ? describe(info) : '';
    p.tag.classList.toggle('ask', info.state === 'waiting');
    p.tag.classList.toggle('busy', busy && info.state !== 'waiting');
  }
  return finished;
}
/** The big screen behind the manager. */
let boardKey = '';
export function setBoard(title, facts) {
  const key = JSON.stringify([title, facts]);
  if (key === boardKey) return;
  boardKey = key;
  const { ctx: g, w, h, texture } = room.board, cut = (text, max) => { while (g.measureText(text).width > max && text.length > 3) text = text.slice(0, -2).trimEnd() + '…'; return text; };
  g.fillStyle = '#1d2438'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#e9b44c'; g.fillRect(48, 44, 10, 74);
  g.fillStyle = '#fff'; g.font = '600 56px Bahnschrift, "Segoe UI", sans-serif'; g.textBaseline = 'middle'; g.fillText(cut(title, w - 140), 82, 84);
  facts.forEach(([label, value], i) => { const x = 48 + i * 320; g.fillStyle = '#fff'; g.font = '600 118px Bahnschrift, "Segoe UI", sans-serif'; g.fillText(value, x, 232); g.fillStyle = '#a9b4d0'; g.font = '400 42px Bahnschrift, "Segoe UI", sans-serif'; g.fillText(label, x, 332); });
  texture.needsUpdate = true;
}

/** Small photos of the team for the side panel, taken once. */
const photos = new Map();
export function photo(info) {
  if (photos.has(info.id)) return photos.get(info.id);
  photo.camera ??= (() => {
    const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }), s = new THREE.Scene(), c = new THREE.PerspectiveCamera(22, 1, 0.1, 10), key = new THREE.DirectionalLight('#fff0d8', 2.6);
    r.setSize(112, 112); r.toneMapping = THREE.NeutralToneMapping; key.position.set(1.5, 2.5, 3);
    s.add(new THREE.HemisphereLight('#ffffff', '#d8b99a', 2.1), key);
    c.position.set(0.25, 1.42, 2.35); c.lookAt(0, 1.3, 0);
    return { r, s, c };
  })();
  const { r, s, c } = photo.camera, p = new Person(info);
  p.place({ x: 0, z: 0, face: 0.25, pose: 'stand' });
  for (let i = 0; i < 20; i++) p.update(0.1, 1.2, true);
  s.add(p.group); r.render(s, c); s.remove(p.group);
  const url = r.domElement.toDataURL('image/webp', 0.9);
  photos.set(info.id, url);
  p.group.traverse(o => { if (o.isMesh && !o.userData.flat) { o.geometry.dispose(); } });
  return url;
}

// ---------- camera ----------
let moved = false, glide = null;
controls.addEventListener('start', () => { moved = true; glide = null; });
const centre = new THREE.Vector3(0, 0, 0.2), direction = new THREE.Vector3(0.24, 0.98, 1).normalize();
function overview() {
  const c = new THREE.Vector3(), probe = camera.clone();
  for (let d = 30; d <= 145; d += 0.5) {
    probe.position.copy(centre).addScaledVector(direction, d);
    probe.lookAt(centre);
    probe.updateMatrixWorld();
    if (room.corners.every(k => { c.copy(k).project(probe); return Math.abs(c.x) < 0.985 && Math.abs(c.y) < 0.93; })) break;
  }
  return { position: probe.position.clone(), target: centre.clone() };
}
function goTo(view) {
  if (calm.matches || document.hidden) { glide = null; camera.position.copy(view.position); controls.target.copy(view.target); }
  else glide = view;
}
export function select(id) {
  selected = id;
  for (const p of people.values()) p.tag.classList.toggle('on', p.id === id);
  const p = people.get(id);
  moved = false;
  if (!p) return goTo(overview());
  if (BUSY.has(p.state) && p.home) {      // over the shoulder, so you can read what they are doing
    const { x, z, face } = p.home.spot, fx = Math.sin(face), fz = Math.cos(face), at = (f, s, y) => new THREE.Vector3(x + fx * f + fz * s, y, z + fz * f - fx * s);
    return goTo({ target: at(0.8, -0.12, 0.93), position: at(-1.75, 1.35, 2.95) });
  }
  const spot = p.goal.spot, target = new THREE.Vector3(spot?.x ?? p.goal.x, 0.95, spot?.z ?? p.goal.z);
  goTo({ target, position: target.clone().add(new THREE.Vector3(...(spot ? [Math.sin(spot.face) * 3.4, 3.1, Math.cos(spot.face) * 3 + 3.2] : [1.6, 3, 6.2]))) });
}
export function look(zone) {      // fly to a room
  const r = ROOMS[zone];
  moved = false;
  if (!r) return select(null);
  const target = new THREE.Vector3(r.x, 0.6, r.z);
  moved = true;
  goTo({ target, position: target.clone().addScaledVector(direction, 19) });
}
export function onPick(fn) { onSelect = fn; }

let down = null, hovered = null;
const pointer = new THREE.Vector2(), ray = new THREE.Raycaster(), body = new THREE.Box3(), touch = new THREE.Vector3();
function hit(e) {      // simple boxes around people: quick, and easier to click than thin arms
  const r = stage.getBoundingClientRect();
  ray.setFromCamera(pointer.set((e.clientX - r.left) / r.width * 2 - 1, 1 - (e.clientY - r.top) / r.height * 2), camera);
  let best = null, near = Infinity;
  for (const p of people.values()) {
    const { x, z } = p.group.position;
    body.min.set(x - 0.38, 0.05, z - 0.38); body.max.set(x + 0.38, 1.7, z + 0.38);
    const d = ray.ray.intersectBox(body, touch) ? touch.distanceTo(camera.position) : Infinity;
    if (d < near) { near = d; best = p.id; }
  }
  return best;
}
const canvas = renderer.domElement;
canvas.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY]; });
canvas.addEventListener('pointermove', e => { if (!e.buttons) { hovered = hit(e); canvas.style.cursor = hovered ? 'pointer' : 'grab'; } });
canvas.addEventListener('pointerleave', () => { hovered = null; });
canvas.addEventListener('click', e => {
  if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 5) return;      // the end of a drag
  const id = hit(e);
  if (id) onSelect(id);
});

function resize() {
  const w = stage.clientWidth, h = stage.clientHeight;
  if (!w || !h) return;
  renderer.setSize(w, h);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  if (moved || selected) return;
  const view = overview();
  glide = null;
  camera.position.copy(view.position);
  controls.target.copy(view.target);
}
new ResizeObserver(resize).observe(stage);
resize();
night.addEventListener('change', setLight);
setLight();
room.screens.forEach(d => drawScreen(d, 0));

const clock = new THREE.Clock(), v = new THREE.Vector3(), HALO = { working: '#4aa3ff', thinking: '#4aa3ff', waiting: '#ffb020' };
let drawn = 0;
renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 1), t = clock.elapsedTime, steps = Math.ceil(dt / 0.05), live = !calm.matches;
  watchSpeed(dt);
  for (const p of people.values()) {
    for (let i = 1; i <= steps; i++) p.update(dt / steps, t - dt + dt * i / steps, !live);
    const busy = BUSY.has(p.state), on = p.id === selected || p.id === hovered;
    if (!busy && live && p.id !== 'manager' && !p.path.length && !on && (p.until -= dt) < 0) { send(p, freeSpot(p)); p.until = Math.max(p.until, 20); }
    p.halo.visible = busy || on;
    if (p.halo.visible) { p.halo.material.color.set(HALO[p.state] ?? '#ffffff'); p.halo.material.opacity = busy ? 0.6 + Math.sin(t * (p.state === 'waiting' ? 7 : 2.6)) * 0.3 * live : 0.8; }
    if (p.home) p.home.lit.visible = busy && !p.path.length;
  }
  for (const d of desks.values()) if (!d.used) { d.used = true; d.lit.visible = false; }
  if (t - drawn > 0.3 && live) { drawn = t; for (const d of room.screens) if (d.busy) drawScreen(d, t); }
  cat(dt, t); vacuum(dt); drawParty(dt);
  const pair = [...people.values()].filter(p => p.goal?.pose === 'pong' && !p.path.length), turn = (t * 1.6 % 2 + 2) % 2, side = turn < 1 ? turn : 2 - turn;
  room.ball.visible = pair.length === 2 && live;
  room.ball.position.set(1.4 + side * 2.7, 0.88 + Math.abs(Math.sin(turn * Math.PI * 1.5)) * 0.34, 9.6 + Math.sin(t * 0.9) * 0.4);
  const now = new Date();
  room.hands[0].rotation.z = -(now.getHours() % 12 + now.getMinutes() / 60) * Math.PI / 6;
  room.hands[1].rotation.z = -now.getMinutes() * Math.PI / 30;
  if (glide) {
    const k = 1 - Math.exp(-dt * 4);
    camera.position.lerp(glide.position, k);
    controls.target.lerp(glide.target, k);
    if (camera.position.distanceTo(glide.position) < 0.03) glide = null;
  }
  controls.update();
  if (fancy) composer.render(dt); else renderer.render(scene, camera);
  const w = stage.clientWidth, h = stage.clientHeight, near = camera.position.distanceTo(controls.target) < 24;
  for (const p of people.values()) {
    const busy = BUSY.has(p.state), show = busy || near || p.id === selected || p.id === hovered;
    v.copy(p.group.position).setY(p.path.length || p.goal?.pose && !['sofa', 'bean'].includes(p.goal.pose) ? 1.85 : 1.62).project(camera);
    p.tag.style.display = show && v.z < 1 ? '' : 'none';
    p.tag.style.zIndex = p.id === hovered ? 4 : p.state === 'waiting' ? 3 : busy ? 2 : 1;
    if (p.gain) p.gain.style.transform = `translate(${(v.x + 1) / 2 * w}px, ${(1 - v.y) / 2 * h - 46}px) translate(-50%, -100%)`;
    if (show) p.tag.style.transform = `translate(${(v.x + 1) / 2 * w}px, ${(1 - v.y) / 2 * h}px) translate(-50%, -100%)`;
  }
});
