// The building: floor, walls, windows, furniture, desks, and the places people can go.
import * as THREE from 'three';
import { Kit } from './kit.js';

export const HALL = 4.2, SPINE = 5.35;      // the two hallways (z = -HALL, HALL) and the walkways joining them
const W = 16.2, BACK = -12.6, FRONT = 12.6, HIGH = 4.3;
const OAK = '#d3a676', WALNUT = '#7b5237', STEEL = '#3b3d46', CREAM = '#f6efe2', DARK = '#2b2b33', POT = '#c8674b';
const tint = (c, l, s = 0) => '#' + new THREE.Color(c).offsetHSL(0, s, l).getHexString();

export const ROOMS = {
  dev: { x: -10.8, z: -8.6, w: 9.6, d: 7, color: '#6d8fb5', name: 'DEVELOPMENT' }, lead: { x: 0, z: -8.6, w: 9.6, d: 7, color: '#a9634a', name: 'MANAGEMENT' },
  design: { x: 10.8, z: -8.6, w: 9.6, d: 7, color: '#86a67c', name: 'GAME DESIGN' }, art: { x: -10.8, z: 0, w: 9.6, d: 6.7, color: '#d08f99', name: 'ART' },
  lounge: { x: 0, z: 0, w: 9, d: 6.4, color: '#c9b08a', name: 'LOUNGE' }, qa: { x: 10.8, z: 0, w: 9.6, d: 6.7, color: '#6fa9a6', name: 'TESTING' },
  sound: { x: -10.8, z: 8.5, w: 9.6, d: 6.7, color: '#8d7bb3', name: 'SOUND' }, cafe: { x: 0, z: 8.5, w: 9.6, d: 6.7, color: '#c98f5a', name: 'CAFÉ' },
  biz: { x: 10.8, z: 8.5, w: 9.6, d: 6.7, color: '#d9a648', name: 'BUSINESS' },
};

const sheet = (w, h, draw) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h }), ctx = canvas.getContext('2d'), texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  draw?.(ctx, w, h);
  return { ctx, texture, w, h };
};
const rand = seed => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

export function buildRoom(scene) {
  const solid = new Kit(), low = new Kit(), room = { desks: new Map(), spots: [], screens: [], glow: [], lights: [], flat: [] };
  const glowing = (color, day, dark, extra = {}) => { const m = new THREE.MeshStandardMaterial({ color, emissive: color, roughness: 0.5, ...extra }); room.glow.push([m, day, dark]); return m; };
  const put = (geometry, material, x, y, z, { ry = 0, rx = 0, cast = false, flat = false } = {}) => {
    const m = new THREE.Mesh(geometry, material);
    m.position.set(x, y, z); m.rotation.set(rx, ry, 0, 'YXZ'); m.castShadow = cast;
    if (flat) room.flat.push(m);      // glass, light and lettering take no part in the soft shadows
    scene.add(m);
    return m;
  };
  const plane = (w, h) => new THREE.PlaneGeometry(w, h), slab = (w, h, d) => new THREE.BoxGeometry(w, h, d);

  // ---------- floor ----------
  const planks = sheet(1024, 1024, (g, w, h) => {
    const next = rand(7), rows = 16, high = h / rows;
    for (let r = 0; r < rows; r++) {
      let x = -next() * 300;
      while (x < w) {
        const long = 230 + next() * 260, base = new THREE.Color('#d9ae7e').offsetHSL((next() - 0.5) * 0.012, (next() - 0.5) * 0.08, (next() - 0.5) * 0.065);
        g.fillStyle = `#${base.getHexString()}`; g.fillRect(x, r * high, long, high);
        g.strokeStyle = 'rgba(110,66,30,.09)'; g.lineWidth = 1.4;
        for (let k = 0; k < 5; k++) { const y = r * high + 6 + next() * (high - 12); g.beginPath(); g.moveTo(x + 4, y); g.bezierCurveTo(x + long * 0.3, y + next() * 10 - 5, x + long * 0.6, y + next() * 10 - 5, x + long - 4, y); g.stroke(); }
        g.fillStyle = 'rgba(84,48,22,.34)'; g.fillRect(x + long - 1.5, r * high, 2, high);
        x += long;
      }
      g.fillStyle = 'rgba(84,48,22,.34)'; g.fillRect(0, r * high, w, 2);
    }
  });
  planks.texture.wrapS = planks.texture.wrapT = THREE.RepeatWrapping;
  planks.texture.repeat.set(5, 4);
  put(plane(W * 2, FRONT - BACK), new THREE.MeshStandardMaterial({ map: planks.texture, roughness: 0.52 }), 0, 0, 0, { rx: -Math.PI / 2 }).receiveShadow = true;
  low.soft(W * 2 + 0.7, 0.5, FRONT - BACK + 0.7, '#efe6d6', 0, -0.262, 0, 0.12).soft(W * 2 + 1, 0.22, FRONT - BACK + 1, WALNUT, 0, -0.56, 0, 0.1);
  for (const [key, r] of Object.entries(ROOMS)) {
    const soft = '#' + new THREE.Color(r.color).lerp(new THREE.Color('#efe4d2'), 0.3).getHexString();
    if (key === 'lounge') {
      low.tube(3.15, 3.15, 0.05, '#efe3cd', 0, 0.025, 0.1, { s: [1.32, 1, 1] }).tube(2.75, 2.75, 0.052, '#c8674b', 0, 0.026, 0.1, { s: [1.36, 1, 1] }).tube(2.62, 2.62, 0.054, '#efe3cd', 0, 0.027, 0.1, { s: [1.37, 1, 1] }).tube(1.6, 1.6, 0.056, '#e3b98a', 0, 0.028, 0.1, { s: [1.45, 1, 1] });
    } else if (key === 'cafe') {
      for (let i = 0; i < 12; i++) for (let j = 0; j < 8; j++) low.box(0.79, 0.03, 0.79, (i + j) % 2 ? '#f4ecdf' : '#b9cdbf', r.x - 4.4 + i * 0.8, 0.012, r.z - 2.8 + j * 0.8);
    } else low.soft(r.w, 0.05, r.d, soft, r.x, 0.02, r.z, 0.03).soft(r.w - 0.5, 0.052, r.d - 0.5, tint(soft, 0.055), r.x, 0.022, r.z, 0.02).soft(r.w - 0.66, 0.054, r.d - 0.66, soft, r.x, 0.024, r.z, 0.02);
    if (key === 'lounge') continue;
    const words = sheet(1024, 128, (g, w, h) => { g.fillStyle = '#fff'; g.font = '700 92px Bahnschrift, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = '16px'; g.fillText(r.name, w / 2 + 8, h / 2 + 4); });
    put(plane(5.6, 0.7), new THREE.MeshBasicMaterial({ map: words.texture, transparent: true, opacity: 0.95, depthWrite: false }), r.x, 0.062, r.z + r.d / 2 - 0.62, { rx: -Math.PI / 2, flat: true });
  }

  // ---------- walls ----------
  const wall = (x1, x2, c) => solid.box(x2 - x1, HIGH, 0.3, c, (x1 + x2) / 2, HIGH / 2, BACK - 0.15);
  wall(-W - 0.3, -5.4, '#e9e4da'); wall(-5.4, 5.4, '#5b3d2c'); wall(5.4, W, '#dfe5d8');
  solid.box(0.3, HIGH, -4.2 - BACK, '#e9e4da', -W - 0.15, HIGH / 2, (BACK - 4.2) / 2).box(0.3, HIGH, 8.4, '#efd9d3', -W - 0.15, HIGH / 2, 0).box(0.3, HIGH, FRONT - 4.2, '#4a4163', -W - 0.15, HIGH / 2, (FRONT + 4.2) / 2);
  solid.box(W * 2 + 0.5, 0.12, 0.46, CREAM, -0.1, HIGH + 0.05, BACK - 0.15).box(0.46, 0.12, FRONT - BACK + 0.3, CREAM, -W - 0.15, HIGH + 0.05, 0.1);
  solid.box(W * 2, 0.2, 0.05, CREAM, 0, 0.1, BACK + 0.025).box(0.05, 0.2, FRONT - BACK, CREAM, -W + 0.025, 0.1, 0);
  for (let i = 0; i < 43; i++) solid.box(0.12, HIGH - 0.25, 0.07, i % 2 ? '#7b5237' : '#6d4630', -5.25 + i * 0.25, HIGH / 2 + 0.05, BACK + 0.035);      // wooden slats behind the manager

  // ---------- windows with a city outside ----------
  const city = sheet(1024, 512);
  room.drawCity = dark => {
    const { ctx: g, w, h } = city, sky = g.createLinearGradient(0, 0, 0, h), next = rand(41);
    for (const [at, c] of dark ? [[0, '#141a3a'], [0.55, '#3b3566'], [1, '#c46a6a']] : [[0, '#7fbfe8'], [0.6, '#cfe9f3'], [1, '#fdeccd']]) sky.addColorStop(at, c);
    g.fillStyle = sky; g.fillRect(0, 0, w, h);
    if (dark) { g.fillStyle = '#fff'; for (let i = 0; i < 60; i++) { g.globalAlpha = next(); g.fillRect(next() * w, next() * h * 0.5, 2, 2); } g.globalAlpha = 1; g.fillStyle = '#fdf0c8'; g.beginPath(); g.arc(770, 90, 30, 0, 7); g.fill(); }
    else { g.fillStyle = 'rgba(255,255,255,.9)'; for (const [x, y, s] of [[180, 110, 1], [610, 80, 1.3], [880, 150, 0.8]]) for (const [dx, dy, r] of [[0, 0, 34], [38, 6, 27], [-36, 8, 24], [12, -16, 26]]) { g.beginPath(); g.arc(x + dx * s, y + dy * s, r * s, 0, 7); g.fill(); } }
    for (const [far, c, lit] of dark ? [[0, '#4b4275', 0.1], [1, '#2c2850', 0.35], [2, '#191a35', 0.5]] : [[0, '#b3d2de', 0], [1, '#8bb4c6', 0.25], [2, '#6794a8', 0.3]]) {
      let x = -20;
      while (x < w) {
        const wide = 44 + next() * 62, tall = 110 + next() * 120 - far * 34 + (far ? 0 : 60);
        g.fillStyle = c; g.fillRect(x, h - tall, wide, tall);
        if (next() > 0.6) g.fillRect(x + wide / 2 - 3, h - tall - 26, 6, 26);
        for (let a = x + 8; a < x + wide - 9; a += 13) for (let b = h - tall + 10; b < h - 8; b += 17) if (next() < lit) { g.fillStyle = dark ? (next() > 0.3 ? '#ffd98a' : '#9fd6ff') : 'rgba(255,255,255,.5)'; g.fillRect(a, b, 6, 9); }
        x += wide + (far === 2 ? 4 : -4);
      }
    }
    city.texture.needsUpdate = true;
  };
  const glassy = new THREE.MeshBasicMaterial({ map: city.texture, toneMapped: false });
  const beam = sheet(128, 256, (g, w, h) => { const c = g.createLinearGradient(0, 0, 0, h); c.addColorStop(0, 'rgba(255,226,170,.75)'); c.addColorStop(1, 'rgba(255,226,170,0)'); g.fillStyle = c; g.fillRect(6, 0, 54, h); g.fillRect(68, 0, 54, h); });
  room.sunny = new THREE.MeshBasicMaterial({ map: beam.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
  let view = 0;
  function windowAt(x, z, ry, wide = 3, high = 2.2, y = 2.35) {
    const g = plane(wide, high), uv = g.attributes.uv, at = (view++ * 0.23) % 0.7;
    for (let i = 0; i < 4; i++) uv.setXY(i, at + uv.getX(i) * wide / 10, uv.getY(i) * 0.86);
    const n = [Math.sin(ry), Math.cos(ry)], s = [Math.cos(ry), -Math.sin(ry)], put2 = (w, h, d, c, a, yy, b) => solid.box(w, h, d, c, x + s[0] * a + n[0] * b, yy, z + s[1] * a + n[1] * b, { r: [0, ry, 0] });
    put(g, glassy, x + n[0] * 0.03, y, z + n[1] * 0.03, { ry, flat: true });
    for (const a of [-1, 1]) put2(0.12, high + 0.24, 0.16, CREAM, a * (wide / 2 + 0.06), y, 0.06);
    put2(wide + 0.24, 0.12, 0.16, CREAM, 0, y + high / 2 + 0.06, 0.06); put2(wide + 0.5, 0.09, 0.4, OAK, 0, y - high / 2 - 0.05, 0.16);
    put2(0.055, high, 0.08, CREAM, 0, y, 0.05); put2(wide, 0.05, 0.08, CREAM, 0, y + high * 0.2, 0.05);
    const long = 3.4, light = put(plane(wide, long), room.sunny, x + n[0] * (long / 2 + 0.25) + s[0] * 0, 0.075, z + n[1] * (long / 2 + 0.25), { flat: true });
    light.rotation.set(-Math.PI / 2, 0, ry);
    light.renderOrder = 2;
    return [x + n[0] * 0.2, y - high / 2, z + n[1] * 0.2];
  }
  const pots = (x, y, z, i) => { solid.tube(0.09, 0.07, 0.14, [POT, CREAM, '#3f8583'][i % 3], x, y + 0.07, z); for (let k = 0; k < 7; k++) solid.ball(1, k % 2 ? '#5f9a5e' : '#4b8351', x + Math.cos(k * 2.4) * 0.06, y + 0.2 + (k % 3) * 0.04, z + Math.sin(k * 2.4) * 0.06, { s: [0.045, 0.1, 0.045], r: [Math.sin(k * 2.4) * 0.7, 0, -Math.cos(k * 2.4) * 0.7] }); };
  [[-13.9, 0], [-9.6, 0], [8.2, 0], [12.9, 0]].forEach(([x], i) => { const [a, b, c] = windowAt(x, BACK, 0, 3.2); pots(a - 0.9, b, c, i); pots(a + 1, b, c, i + 1); });
  [[-1.6, 3.4], [2.2, 3.2]].forEach(([z, w], i) => { const [a, b, c] = windowAt(-W, z, Math.PI / 2, w); pots(a, b, c + 0.9, i + 2); });

  // ---------- plants ----------
  function monstera(x, z, s = 1, pot = CREAM) {
    solid.loft([[0, 0.2 * s, 0.2 * s], [0.12 * s, 0.26 * s, 0.26 * s], [0.42 * s, 0.29 * s, 0.29 * s], [0.46 * s, 0.27 * s, 0.27 * s]], pot, x, 0, z).tube(0.25 * s, 0.25 * s, 0.02, '#4a3429', x, 0.455 * s, z);
    for (let i = 0; i < 13; i++) {
      const a = i * 2.4, out = (0.2 + (i % 4) * 0.12) * s, y = (0.85 + (i * 7 % 6) * 0.15) * s, px = x + Math.cos(a) * out, pz = z + Math.sin(a) * out;
      solid.limb([[x, 0.4 * s, z, 0.013 * s], [x + Math.cos(a) * out * 0.4, y * 0.7, z + Math.sin(a) * out * 0.4, 0.012 * s], [px, y, pz, 0.008 * s]], '#4b7a49');
      solid.ball(1, ['#3f7f4f', '#579a5b', '#35704a'][i % 3], px + Math.cos(a) * 0.1 * s, y + 0.02 * s, pz + Math.sin(a) * 0.1 * s, { s: [0.2 * s, 0.018 * s, 0.145 * s], r: [Math.sin(a) * 0.55, -a, -Math.cos(a) * 0.2 - 0.35] });
    }
  }
  function snake(x, z, s = 1, pot = POT) {
    solid.loft([[0, 0.17 * s, 0.17 * s], [0.34 * s, 0.24 * s, 0.24 * s], [0.38 * s, 0.22 * s, 0.22 * s]], pot, x, 0, z);
    for (let i = 0; i < 9; i++) { const a = i * 2.4, r = (i % 3) * 0.06 * s, h = (0.6 + (i * 5 % 4) * 0.14) * s; solid.loft([[0, 0.035 * s, 0.012 * s], [h * 0.5, 0.055 * s, 0.014 * s], [h, 0.005, 0.004]], (px, py) => Math.sin(py * 34) > 0.5 ? '#86ad6c' : '#4d8157', x + Math.cos(a) * r, 0.34 * s, z + Math.sin(a) * r, { r: [Math.sin(a) * 0.16, a, -Math.cos(a) * 0.16] }); }
  }
  function tree(x, z, s = 1) {
    solid.loft([[0, 0.24 * s, 0.24 * s], [0.4 * s, 0.3 * s, 0.3 * s], [0.44 * s, 0.27 * s, 0.27 * s]], '#8a9a78', x, 0, z).limb([[x, 0.4 * s, z, 0.045 * s], [x + 0.06 * s, 1 * s, z, 0.036 * s], [x - 0.03 * s, 1.55 * s, z, 0.03 * s]], '#7a5a42');
    for (let i = 0; i < 34; i++) { const y = 1 - (i + 0.5) / 17, a = i * 2.4, r = Math.sqrt(1 - y * y); solid.ball(1, ['#4d8a58', '#6aa564', '#3f7a50'][i % 3], x + Math.cos(a) * r * 0.5 * s, (1.95 + y * 0.5) * s, z + Math.sin(a) * r * 0.5 * s, { s: [0.17 * s, 0.09 * s, 0.17 * s], r: [i, i * 2, 0] }); }
  }
  tree(-15.5, -11.9, 1.25); monstera(-5.95, -11.9, 1.1); monstera(5.95, -11.9, 1.15, POT); tree(15.5, -11.8, 1.3); snake(-15.6, -5.2, 1.1); snake(15.6, -5.4, 1); monstera(-15.5, 3.4, 1.05, '#3f8583'); tree(15.5, 3.2, 1.05); snake(-4.5, 2.95, 1); monstera(4.45, 2.7, 0.95, '#e0a83a'); monstera(-15.4, 11.9, 1.1); tree(15.5, 12, 1.15); snake(5.35, 11.9, 1.1, CREAM); monstera(-5.35, 12, 1);

  // low planters between the front rooms
  for (const x of [-5.35, 5.35]) {
    solid.soft(0.42, 0.55, 4.6, OAK, x, 0.29, 8.6, 0.05).box(0.32, 0.03, 4.5, '#4a3429', x, 0.56, 8.6);
    for (let i = 0; i < 40; i++) solid.ball(1, ['#4d8a58', '#6aa564', '#3f7a50', '#86ad6c'][i % 4], x + Math.sin(i * 5) * 0.12, 0.68 + (i % 5) * 0.045, 6.45 + i * 0.11, { s: [0.1, 0.16, 0.1], r: [Math.sin(i) * 0.6, 0, Math.cos(i) * 0.6] });
  }

  // ---------- manager's office ----------
  const glass = new THREE.MeshStandardMaterial({ color: '#d6eef2', transparent: true, opacity: 0.16, roughness: 0.05, depthWrite: false });
  for (const x of [-5.35, 5.35]) { put(slab(0.05, 2.7, 7.2), glass, x, 1.35, -8.9, { flat: true }); solid.box(0.09, 0.08, 7.3, STEEL, x, 2.72, -8.9).box(0.09, 0.08, 7.3, STEEL, x, 0.05, -8.9); for (const z of [-12.4, -8.9, -5.25]) solid.box(0.1, 2.75, 0.1, STEEL, x, 1.37, z); }
  for (const [a, b] of [[-5.35, -1.05], [0.75, 5.35]]) { put(slab(b - a, 2.7, 0.05), glass, (a + b) / 2, 1.35, -5.25, { flat: true }); solid.box(b - a, 0.08, 0.09, STEEL, (a + b) / 2, 2.72, -5.25).box(b - a, 0.08, 0.09, STEEL, (a + b) / 2, 0.05, -5.25).box(0.1, 2.75, 0.1, STEEL, a < 0 ? b : a, 1.37, -5.25); }
  solid.box(2, 0.08, 0.09, STEEL, -0.15, 2.72, -5.25);
  solid.soft(4.3, 1.75, 0.12, DARK, 0, 1.85, BACK + 0.14, 0.05);
  const board = room.board = sheet(1024, 400);
  put(plane(4.12, 1.6), new THREE.MeshBasicMaterial({ map: board.texture, toneMapped: false }), 0, 1.85, BACK + 0.21, { flat: true });
  const neon = sheet(1400, 280, (g, w, h) => {
    g.font = '600 172px Bahnschrift, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = '10px'; g.lineJoin = 'round';
    for (const [blur, wide, c] of [[46, 14, '#ff8a4a'], [18, 11, '#ffab6e'], [4, 7, '#fff1dc']]) { g.shadowColor = '#ff7a35'; g.shadowBlur = blur; g.strokeStyle = c; g.lineWidth = wide; g.strokeText('THE OFFICE', w / 2, h / 2 + 8); }
  });
  room.neon = new THREE.MeshBasicMaterial({ map: neon.texture, transparent: true, depthWrite: false, toneMapped: false });
  put(plane(6.2, 1.24), room.neon, 0, 3.42, BACK + 0.13, { flat: true });
  for (const s of [-1, 1]) {      // bookshelves
    const x = s * 3.95, colors = ['#c8674b', '#33415c', '#e0a83a', '#3f8583', '#f1e7d3', '#8e3b4c', '#86a67c'];
    for (const y of [0.1, 0.68, 1.26, 1.84]) solid.box(1.7, 0.05, 0.36, '#8d6242', x, y, BACK + 0.24);
    for (const d of [-0.85, 0.85]) solid.box(0.05, 1.8, 0.36, '#8d6242', x + d, 0.97, BACK + 0.24);
    for (let r = 0; r < 3; r++) for (let i = 0; i < 12; i++) if ((i * 5 + r * 3 + s) % 6) solid.box(0.085, 0.28 + (i * 3 + r) % 4 * 0.04, 0.24, colors[(i * 3 + r * 2) % 7], x - 0.72 + i * 0.128, 0.12 + r * 0.58 + (0.28 + (i * 3 + r) % 4 * 0.04) / 2, BACK + 0.26, { r: [0, 0, i % 5 === 4 ? 0.12 : 0] });
    solid.tube(0.12, 0.05, 0.2, '#e5b53a', x + s * 0.3, 2.05, BACK + 0.25).tube(0.08, 0.1, 0.07, DARK, x + s * 0.3, 1.9, BACK + 0.25);
    pots(x - s * 0.4, 1.86, BACK + 0.25, s + 1);
  }

  // ---------- development ----------
  solid.soft(0.95, 2.2, 0.75, DARK, -11.75, 1.1, BACK + 0.45, 0.05);
  const led = glowing('#5fe0a0', 1, 2), led2 = glowing('#5fb8ff', 1, 2);
  for (let i = 0; i < 8; i++) { solid.box(0.8, 0.18, 0.02, '#3c3f4a', -11.75, 0.35 + i * 0.235, BACK + 0.835); for (let k = 0; k <= i % 4; k++) put(slab(0.045, 0.045, 0.02), k % 3 === 2 ? led2 : led, -12.05 + k * 0.09, 0.35 + i * 0.235, BACK + 0.85); }
  const poster = (x, y, z, ry, w, h, draw) => {
    const s = sheet(256, Math.round(256 * h / w), draw), n = [Math.sin(ry), Math.cos(ry)];
    solid.box(w + 0.12, h + 0.12, 0.05, WALNUT, x + n[0] * 0.03, y, z + n[1] * 0.03, { r: [0, ry, 0] });
    put(plane(w, h), new THREE.MeshStandardMaterial({ map: s.texture, roughness: 0.6 }), x + n[0] * 0.062, y, z + n[1] * 0.062, { ry, flat: true });
  };
  const arcade = (bg, fg, kind) => (g, w, h) => {
    g.fillStyle = bg; g.fillRect(0, 0, w, h); g.fillStyle = fg[0];
    const u = w / 14, art = { ghost: ['00011111000', '00111111100', '01111111110', '01122122110', '01122122110', '01111111110', '01111111110', '01111111110', '01101110110'], heart: ['01100110', '11111111', '11111111', '11111111', '01111110', '00111100', '00011000'], sword: ['0000000011', '0000000111', '0000001110', '0000011100', '0200111000', '0221110000', '0022100000', '0322200000', '3300220000'] }[kind];
    const ox = (w - art[0].length * u) / 2, oy = (h - art.length * u) / 2;
    art.forEach((row, y) => [...row].forEach((c, x) => { if (c !== '0') { g.fillStyle = fg[c - 1]; g.fillRect(ox + x * u, oy + y * u, u + 0.5, u + 0.5); } }));
  };
  poster(-W, 2.4, -10.6, Math.PI / 2, 1.3, 1.7, arcade('#33415c', ['#f28f79', '#fff'], 'ghost'));
  poster(-W, 2.4, -8.4, Math.PI / 2, 1.3, 1.7, arcade('#e8d9b8', ['#c8463c'], 'heart'));
  poster(-W, 2.4, -6.2, Math.PI / 2, 1.3, 1.7, arcade('#3f8583', ['#f6efe2', '#e0a83a', '#7b5237'], 'sword'));

  // ---------- design: whiteboard and notes ----------
  solid.box(2.5, 1.5, 0.06, '#fff', 10.55, 2.25, BACK + 0.05).box(2.6, 0.06, 0.1, STEEL, 10.55, 1.48, BACK + 0.07);
  solid.box(2.6, 0.06, 0.08, STEEL, 10.55, 3.02, BACK + 0.05);
  for (let i = 0; i < 18; i++) solid.box(0.26, 0.24, 0.015, ['#f7d154', '#f28fa9', '#8fd3c1', '#9fc0f0'][(i * 7) % 4], 9.55 + (i % 6) * 0.4, 2.72 - Math.floor(i / 6) * 0.42, BACK + 0.09, { r: [0, 0, Math.sin(i * 9) * 0.09] });

  // ---------- art: gallery and easel ----------
  const canvasArt = (a, b, c, d) => (g, w, h) => { g.fillStyle = a; g.fillRect(0, 0, w, h); g.fillStyle = b; g.beginPath(); g.arc(w * 0.62, h * 0.36, w * 0.2, 0, 7); g.fill(); for (const [col, y, amp] of [[c, 0.6, 20], [d, 0.76, 14]]) { g.fillStyle = col; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 8) g.lineTo(x, h * y + Math.sin(x / w * 7 + y * 9) * amp); g.lineTo(w, h); g.fill(); } };
  poster(-W, 2.55, -3.95, Math.PI / 2, 0.8, 1.1, canvasArt('#f4d9c6', '#c8674b', '#7fa07a', '#3f8583'));
  poster(-W, 2.55, 0.35, Math.PI / 2, 0.72, 1, canvasArt('#33415c', '#f3e3a9', '#5a58a6', '#9a86c0'));
  function easel(x, z, ry, draw) {
    const s = Math.sin(ry), c = Math.cos(ry), at = (a, b) => [x + a * c + b * s, z - a * s + b * c];
    for (const a of [-1, 1]) { const [px, pz] = at(a * 0.34, 0); solid.box(0.06, 1.9, 0.06, OAK, px, 0.95, pz, { r: [0, ry, a * 0.13] }); }
    const [bx, bz] = at(0, -0.35); solid.box(0.06, 1.8, 0.06, OAK, bx, 0.88, bz, { r: [0.35, ry, 0] });
    poster(...[x + s * 0.05, 1.35, z + c * 0.05], ry, 1, 0.85, draw);
  }
  easel(-6.6, -2.35, -0.35, canvasArt('#ffe9c9', '#e0a83a', '#d08f99', '#8e3b4c'));

  // ---------- testing: a table of phones and tablets ----------
  solid.soft(0.85, 0.07, 3.2, OAK, 15.35, 0.86, 0, 0.03);
  for (const z of [-1.45, 1.45]) solid.box(0.7, 0.84, 0.07, STEEL, 15.35, 0.42, z);
  const screenLit = glowing('#8fd0f0', 0.7, 1.2);
  for (let i = 0; i < 6; i++) { const z = -1.3 + i * 0.52, big = i % 3 === 1 ? 1.4 : 1; solid.soft(0.03, 0.42 * big, 0.23 * big, DARK, 15.45, 1.12, z, 0.014, { r: [0, 0, -0.25] }); put(slab(0.008, 0.36 * big, 0.19 * big), screenLit, 15.427, 1.125, z).rotation.z = -0.25; }

  // ---------- sound: foam, speakers, keyboard, drums, guitar ----------
  for (let i = 0; i < 13; i++) for (let j = 0; j < 3; j++) solid.box(0.1, 0.52, 0.52, (i + j) % 2 ? '#6d5f92' : '#574b7a', -W + 0.06, 1.3 + j * 0.62, 5 + i * 0.6, { r: [0, 0, (i + j) % 2 ? 0.1 : -0.1] });
  const speaker = (x, z, ry) => { solid.soft(0.62, 1.35, 0.5, DARK, x, 0.7, z, 0.05, { r: [0, ry, 0] }); const n = [Math.sin(ry), Math.cos(ry)]; for (const [y, r] of [[0.45, 0.22], [1, 0.13]]) solid.tube(r, r, 0.03, '#7a7d88', x + n[0] * 0.255, y, z + n[1] * 0.255, { r: [Math.PI / 2, 0, 0] }).ball(r * 0.45, '#e0a83a', x + n[0] * 0.265, y, z + n[1] * 0.265); };
  speaker(-15.2, 5.6, 0); speaker(-6.4, 5.6, 0);
  solid.soft(2.2, 0.13, 0.55, DARK, -8.3, 0.86, 11.35, 0.04).box(2.05, 0.03, 0.3, CREAM, -8.3, 0.935, 11.44);
  for (const x of [-9.2, -7.4]) solid.limb([[x - 0.25, 0.02, 11.1, 0.025], [x, 0.45, 11.35, 0.025], [x + 0.25, 0.8, 11.5, 0.025]], STEEL).limb([[x + 0.25, 0.02, 11.1, 0.025], [x, 0.45, 11.35, 0.025], [x - 0.25, 0.8, 11.5, 0.025]], STEEL);
  for (let i = 0; i < 14; i++) if (i % 7 !== 2 && i % 7 !== 6) solid.box(0.065, 0.03, 0.17, DARK, -9.22 + i * 0.143, 0.96, 11.38);
  const [dx, dz] = [-13.4, 11.3];
  solid.tube(0.38, 0.38, 0.42, '#c8674b', dx, 0.4, dz, { r: [1.57, 0, 0] }).tube(0.36, 0.36, 0.43, CREAM, dx, 0.4, dz, { r: [1.57, 0, 0] });
  for (const [a, b, y, r] of [[-0.42, -0.3, 0.86, 0.2], [0.3, -0.3, 0.9, 0.17], [0.72, -0.1, 0.62, 0.25], [-0.78, -0.05, 0.6, 0.2]]) solid.tube(r, r, 0.2, '#c8674b', dx + a, y, dz + b).tube(r * 0.96, r * 0.96, 0.21, CREAM, dx + a, y, dz + b).tube(0.018, 0.018, y, STEEL, dx + a, y / 2, dz + b);
  for (const [a, b] of [[-0.95, -0.4], [1, -0.45]]) solid.tube(0.3, 0.3, 0.012, '#d9b45a', dx + a, 1.2, dz + b, { r: [0.16, 0, a * 0.12] }).tube(0.015, 0.015, 1.2, STEEL, dx + a, 0.6, dz + b);
  solid.loft([[0, 0.19, 0.045], [0.16, 0.21, 0.045], [0.3, 0.14, 0.045], [0.44, 0.17, 0.045], [0.55, 0.05, 0.04]], '#c8812f', -10.9, 0.12, 5.35, { r: [-0.18, 0, 0] }).box(0.055, 0.75, 0.03, '#5b3826', -10.9, 0.98, 5.2, { r: [-0.18, 0, 0] }).box(0.09, 0.16, 0.035, '#3a2620', -10.9, 1.4, 5.12, { r: [-0.18, 0, 0] }).tube(0.05, 0.05, 0.01, DARK, -10.9, 0.38, 5.36, { r: [1.4, 0, 0] });

  // ---------- business: chart stand ----------
  solid.box(1.5, 1, 0.05, '#fff', 10.8, 1.45, 5.75, { r: [0, 0, 0] });
  [0.25, 0.42, 0.36, 0.6, 0.78].forEach((h, i) => { const a = -0.52 + i * 0.26; solid.box(0.17, h, 0.02, i === 4 ? '#c8674b' : '#6d8fb5', 10.8 + a, 1.02 + h / 2, 5.79, { r: [0, 0, 0] }); });
  for (const a of [-0.6, 0.6]) solid.box(0.05, 1.95, 0.05, STEEL, 10.8 + a, 0.97, 5.72);

  // ---------- lounge ----------
  function sofa(x, z, wide, c) {
    solid.soft(wide, 0.3, 1, c, x, 0.26, z, 0.12).soft(wide, 0.62, 0.3, c, x, 0.6, z - 0.4, 0.13);
    const n = Math.round((wide - 0.5) / 1.1), w = (wide - 0.5) / n;
    for (let i = 0; i < n; i++) solid.soft(w - 0.03, 0.16, 0.76, tint(c, 0.03), x - (wide - 0.5) / 2 + w * (i + 0.5), 0.45, z + 0.1, 0.07).soft(w - 0.05, 0.42, 0.2, tint(c, 0.03), x - (wide - 0.5) / 2 + w * (i + 0.5), 0.68, z - 0.22, 0.09, { r: [-0.15, 0, 0] });
    for (const s of [-1, 1]) { solid.soft(0.26, 0.5, 1, c, x + s * (wide / 2 - 0.1), 0.42, z, 0.12); for (const d of [-0.4, 0.4]) solid.tube(0.035, 0.025, 0.12, WALNUT, x + s * (wide / 2 - 0.2), 0.06, z + d); }
  }
  sofa(0, -2.15, 5, '#3f7f7b');
  for (const [x, c, r] of [[-2.05, '#e0a83a', 0.25], [2.05, '#d98e9c', -0.25], [1.7, CREAM, 0.1]]) solid.soft(0.42, 0.4, 0.14, c, x, 0.73, -2.12, 0.07, { r: [-0.3, r, r] });
  for (const s of [-1, 1]) {      // armchairs
    const x = s * 3.35, c = '#c8674b';
    solid.soft(0.95, 0.3, 0.95, c, x, 0.3, -0.35, 0.12).soft(0.28, 0.7, 0.95, c, x + s * 0.4, 0.62, -0.35, 0.13).soft(0.7, 0.14, 0.62, tint(c, 0.05), x - s * 0.08, 0.46, -0.35, 0.06);
    for (const d of [-1, 1]) solid.soft(0.9, 0.32, 0.2, c, x, 0.5, -0.35 + d * 0.42, 0.09);
    solid.loft([[0, 0.34, 0.34], [0.06, 0.48, 0.48], [0.25, 0.47, 0.47], [0.42, 0.33, 0.33], [0.5, 0.16, 0.16]], s < 0 ? '#e0a83a' : '#8d7bb3', s * 2.55, 0.03, 2.2);
  }
  solid.tube(0.82, 0.82, 0.06, OAK, 0, 0.4, 0.15, { s: [1.25, 1, 0.85] }).tube(0.5, 0.5, 0.04, '#b98a5e', 0, 0.14, 0.15, { s: [1.25, 1, 0.85] });
  for (const [a, b] of [[-0.65, -0.3], [0.65, -0.3], [-0.65, 0.6], [0.65, 0.6]]) solid.tube(0.028, 0.02, 0.4, WALNUT, a, 0.2, b);
  solid.box(0.42, 0.035, 0.3, '#c8674b', -0.45, 0.45, 0.25, { r: [0, 0.3, 0] }).box(0.36, 0.035, 0.27, '#f1e7d3', -0.45, 0.485, 0.25, { r: [0, 0.05, 0] }).tube(0.045, 0.036, 0.1, CREAM, 0.35, 0.48, 0.32);
  pots(0.05, 0.43, -0.05, 1);
  const lampOn = glowing('#ffdf9e', 0.5, 2.4);
  const arc = (x, z, s) => { solid.tube(0.24, 0.26, 0.05, STEEL, x, 0.03, z).limb([[x, 0.04, z, 0.022], [x, 1.5, z, 0.022], [x + s * 0.25, 2.2, z + 0.1, 0.02], [x + s * 0.8, 2.3, z + 0.3, 0.018]], STEEL); solid.loft([[0, 0.27, 0.27], [0.16, 0.2, 0.2], [0.26, 0.06, 0.06]], '#e0a83a', x + s * 0.85, 2.02, z + 0.32); put(new THREE.SphereGeometry(0.12, 16, 12), lampOn, x + s * 0.85, 2.04, z + 0.32); };
  arc(-4.05, -2.55, 1); arc(4.05, -2.55, -1);

  // string lights over the lounge
  const bulbs = [], posts = [[-4.7, -3.2], [4.7, -3.2], [4.7, 3.2], [-4.7, 3.2]];
  for (const [x, z] of posts) solid.tube(0.035, 0.045, 3.1, STEEL, x, 1.55, z).tube(0.16, 0.18, 0.05, STEEL, x, 0.025, z).ball(0.055, '#d9b45a', x, 3.12, z);
  posts.forEach(([x, z], i) => {
    const [x2, z2] = posts[(i + 1) % 4], line = [];
    for (let k = 0; k <= 16; k++) { const t = k / 16, p = [x + (x2 - x) * t, 3.08 - Math.sin(t * Math.PI) * 0.5, z + (z2 - z) * t]; if (k % 4 === 0) line.push([...p, 0.011]); if (k > 0 && k < 16) bulbs.push(p); }
    solid.limb(line, '#4a4038');
  });
  const bulb = new THREE.InstancedMesh(new THREE.SphereGeometry(0.06, 10, 8), glowing('#ffd58a', 0.6, 3), bulbs.length), m4 = new THREE.Matrix4();
  bulbs.forEach(([x, y, z], i) => bulb.setMatrixAt(i, m4.makeTranslation(x, y - 0.07, z)));
  bulb.frustumCulled = false;
  scene.add(bulb);

  // ---------- café ----------
  solid.soft(4.1, 0.95, 0.75, '#46705f', -2.35, 0.48, 6.75, 0.05).soft(4.3, 0.08, 0.92, '#efe3cd', -2.35, 0.99, 6.75, 0.035);
  for (let i = 0; i < 9; i++) solid.box(0.04, 0.72, 0.02, '#5d8a77', -4.2 + i * 0.46, 0.48, 7.13);
  solid.soft(0.72, 0.5, 0.5, '#c8463c', -3.7, 1.3, 6.65, 0.08).box(0.62, 0.04, 0.4, '#d9dde0', -3.7, 1.57, 6.65).box(0.5, 0.07, 0.1, DARK, -3.7, 1.3, 6.93).box(0.55, 0.03, 0.3, '#8b8f99', -3.7, 1.06, 6.95).tube(0.02, 0.02, 0.1, '#d9dde0', -3.82, 1.2, 6.95).tube(0.02, 0.02, 0.1, '#d9dde0', -3.58, 1.2, 6.95);
  for (let i = 0; i < 5; i++) solid.tube(0.05, 0.04, 0.1, ['#c8674b', CREAM, '#e0a83a', '#3f8583', '#d98e9c'][i], -2.95 + (i % 3) * 0.14, 1.08, 6.55 + Math.floor(i / 3) * 0.14);
  solid.tube(0.24, 0.24, 0.02, CREAM, -1.6, 1.04, 6.75).tube(0.03, 0.03, 0.1, CREAM, -1.6, 1.09, 6.75).tube(0.27, 0.27, 0.02, CREAM, -1.6, 1.14, 6.75);
  for (let i = 0; i < 6; i++) solid.ball(0.07, ['#c98f5a', '#7b5237', '#e8b9a0'][i % 3], -1.6 + Math.cos(i) * 0.14, 1.19, 6.75 + Math.sin(i) * 0.14, { s: [1, 0.6, 1] });
  for (const x of [-3.7, -2.5, -1.3]) solid.tube(0.21, 0.19, 0.07, '#c98f5a', x, 0.62, 7.75).tube(0.025, 0.025, 0.6, STEEL, x, 0.31, 7.75).tube(0.2, 0.22, 0.03, STEEL, x, 0.02, 7.75).ring(0.14, 0.012, STEEL, x, 0.26, 7.75, { r: [1.57, 0, 0] });
  solid.tube(0.62, 0.62, 0.06, OAK, -3, 0.98, 10.35).tube(0.045, 0.045, 0.95, STEEL, -3, 0.5, 10.35).tube(0.32, 0.34, 0.04, STEEL, -3, 0.03, 10.35); pots(-3, 1, 10.35, 0);
  for (const [x, c, e] of [[1.75, '#33415c', '#58c4ff'], [3.05, '#8e3b4c', '#ffb84d']]) {
    solid.soft(0.85, 1.9, 0.7, c, x, 0.96, 5.35, 0.07).box(0.78, 0.1, 0.42, DARK, x, 0.93, 5.78, { r: [0.15, 0, 0] }).ball(0.045, '#e5484d', x - 0.2, 1.06, 5.82).tube(0.012, 0.012, 0.09, '#ccc', x - 0.2, 1, 5.82).ball(0.03, '#f2c14e', x + 0.08, 1, 5.86).ball(0.03, '#5fd38d', x + 0.22, 1, 5.84);
    put(slab(0.68, 0.52, 0.02), glowing(e, 0.8, 1.6), x, 1.34, 5.705, { rx: -0.1 }); put(slab(0.74, 0.17, 0.02), glowing('#fff3d6', 0.7, 1.4), x, 1.75, 5.71);
  }
  solid.soft(2.9, 0.07, 1.6, '#2f6d68', 2.75, 0.8, 9.6, 0.02).box(2.9, 0.012, 0.035, '#fff', 2.75, 0.84, 9.6).box(0.02, 0.16, 1.7, '#fff', 2.75, 0.91, 9.6);
  for (const s of [-1, 1]) { solid.box(0.05, 0.012, 1.6, '#fff', 2.75 + s * 1.425, 0.84, 9.6).box(2.9, 0.012, 0.04, '#fff', 2.75, 0.84, 9.6 + s * 0.78); for (const d of [-0.6, 0.6]) solid.box(0.07, 0.78, 0.07, STEEL, 2.75 + s * 1.2, 0.39, 9.6 + d); }
  room.ball = put(new THREE.SphereGeometry(0.035, 12, 10), new THREE.MeshStandardMaterial({ color: '#fff3d6', roughness: 0.4 }), 2.75, 1, 9.6, { cast: true });

  // ---------- wall clock ----------
  solid.tube(0.36, 0.36, 0.06, STEEL, 15, 2.75, BACK + 0.05, { r: [1.57, 0, 0] }).tube(0.32, 0.32, 0.07, '#fff', 15, 2.75, BACK + 0.05, { r: [1.57, 0, 0] });
  for (let i = 0; i < 12; i++) solid.box(0.02, 0.05, 0.01, DARK, 15 + Math.sin(i * Math.PI / 6) * 0.27, 2.75 + Math.cos(i * Math.PI / 6) * 0.27, BACK + 0.09, { r: [0, 0, -i * Math.PI / 6] });
  room.hands = [[0.028, 0.17], [0.018, 0.25]].map(([w, h]) => { const g = slab(w, h, 0.01); g.translate(0, h / 2 - 0.02, 0); return put(g, new THREE.MeshStandardMaterial({ color: DARK }), 15, 2.75, BACK + 0.1, { flat: true }); });

  scene.add(low.mesh({ cast: false }));

  // ---------- desks ----------
  const pool = sheet(128, 64, (g, w, h) => { g.setTransform(1, 0, 0, 0.5, 0, 0); const c = g.createRadialGradient(64, 64, 4, 64, 64, 64); c.addColorStop(0, 'rgba(255,224,160,.75)'); c.addColorStop(1, 'rgba(255,224,160,0)'); g.fillStyle = c; g.fillRect(0, 0, w, h * 2); });
  room.pool = new THREE.MeshBasicMaterial({ map: pool.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  const REACH = 0.76;
  /** `side` -1 sits on the left looking right, 1 the other way: pairs face each other and we see their faces. */
  function desk(id, x, z, zone, hall, side, turn = 1.13) {
    const face = -side * turn, yaw = face - Math.PI, N = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const boss = zone === 'lead', k = new Kit(), w = boss ? 2.2 : 1.9, top = boss ? '#6b452e' : OAK, n = room.desks.size, accent = ROOMS[zone].color;
    k.soft(w, 0.06, 0.95, top, 0, 0.7, 0, 0.028);
    if (boss) k.soft(w - 0.2, 0.5, 0.05, '#5b3a27', 0, 0.42, -0.4, 0.02);
    for (const s of [-1, 1]) for (const d of [-0.36, 0.36]) k.tube(0.03, 0.022, 0.68, boss ? '#5b3a27' : CREAM, s * (w / 2 - 0.12), 0.34, d);
    k.soft(0.4, 0.46, 0.6, boss ? '#5b3a27' : CREAM, w / 2 - 0.36, 0.36, -0.05, 0.035);
    for (const y of [0.28, 0.46]) k.box(0.13, 0.02, 0.02, '#d9b45a', w / 2 - 0.36, y, 0.26);
    const two = ['dev', 'qa', 'biz'].includes(zone) && n % 2 === 0, mx = two ? -0.28 : 0;
    k.soft(0.92, 0.56, 0.04, DARK, mx, 1.13, -0.24, 0.02).box(0.07, 0.2, 0.04, '#8b8f99', mx, 0.83, -0.27).soft(0.32, 0.02, 0.2, '#8b8f99', mx, 0.74, -0.25, 0.01).soft(0.3, 0.2, 0.03, '#44444f', mx, 1.13, -0.27, 0.015);
    if (two) k.soft(0.46, 0.64, 0.04, DARK, 0.52, 1.12, -0.16, 0.02, { r: [0, -0.45, 0] }).box(0.06, 0.2, 0.04, '#8b8f99', 0.53, 0.83, -0.2).soft(0.24, 0.02, 0.18, '#8b8f99', 0.53, 0.74, -0.18, 0.01);
    k.soft(1.15, 0.008, 0.36, tint(accent, -0.08), 0.05, 0.735, 0.27, 0.004).soft(0.52, 0.03, 0.17, '#fbf8f1', -0.04, 0.752, 0.25, 0.012).soft(0.075, 0.035, 0.115, '#fbf8f1', 0.38, 0.755, 0.26, 0.017);
    for (let r = 0; r < 3; r++) k.box(0.47, 0.008, 0.03, accent, -0.04, 0.77, 0.2 + r * 0.045);
    if (zone === 'art') k.soft(0.5, 0.02, 0.34, DARK, -0.6, 0.745, 0.18, 0.01, { r: [0, 0.2, 0] }).box(0.42, 0.004, 0.26, '#565664', -0.6, 0.757, 0.18, { r: [0, 0.2, 0] }).tube(0.05, 0.042, 0.11, '#d08f99', -0.72, 0.785, -0.2);
    else if (zone === 'sound') k.soft(0.5, 0.06, 0.26, DARK, -0.62, 0.76, 0.12, 0.015).box(0.44, 0.02, 0.12, CREAM, -0.62, 0.785, 0.17);
    else if (n % 3 === 0) k.box(0.26, 0.05, 0.34, '#c8674b', -0.68, 0.755, 0, { r: [0, 0.25, 0] }).box(0.24, 0.045, 0.32, CREAM, -0.68, 0.8, 0, { r: [0, 0.05, 0] });
    else if (n % 3 === 1) { k.tube(0.075, 0.055, 0.11, POT, -0.7, 0.785, -0.18); for (let i = 0; i < 6; i++) k.ball(1, i % 2 ? '#5f9a5e' : '#4b8351', -0.7 + Math.cos(i) * 0.05, 0.9 + (i % 3) * 0.03, -0.18 + Math.sin(i) * 0.05, { s: [0.04, 0.09, 0.04], r: [Math.sin(i) * 0.7, 0, -Math.cos(i) * 0.7] }); }
    else k.soft(0.1, 0.14, 0.08, '#6fa9a6', -0.68, 0.8, -0.2, 0.03).ball(0.075, '#6fa9a6', -0.68, 0.94, -0.2).ball(0.012, DARK, -0.7, 0.95, -0.128).ball(0.012, DARK, -0.655, 0.95, -0.128);      // a little robot
    k.tube(0.042, 0.036, 0.095, ['#c8674b', '#33415c', '#e0a83a', CREAM][n % 4], 0.68, 0.78, 0.2);
    if (!two) k.tube(0.09, 0.1, 0.02, STEEL, 0.76, 0.74, -0.28).limb([[0.76, 0.74, -0.28, 0.012], [0.8, 1.0, -0.33, 0.012], [0.66, 1.2, -0.24, 0.012]], STEEL).loft([[0, 0.085, 0.085], [0.06, 0.06, 0.06], [0.1, 0.02, 0.02]], accent, 0.62, 1.13, -0.22, { r: [0.1, 0, 0.35] });
    const seat = boss ? '#4b3a30' : tint(accent, -0.1, -0.05), c = REACH + 0.02;      // chair
    k.soft(0.5, 0.09, 0.48, seat, 0, 0.385, c, 0.045).loft([[0, 0.19, 0.045], [0.12, 0.235, 0.05], [0.38, 0.225, 0.045], [0.5, 0.16, 0.035]], seat, 0, 0.48, c + 0.26, { r: [0.14, 0, 0] }).box(0.06, 0.2, 0.03, STEEL, 0, 0.44, c + 0.27).tube(0.03, 0.03, 0.26, STEEL, 0, 0.22, c);
    for (let i = 0; i < 5; i++) { const a = i * Math.PI * 0.4; k.box(0.25, 0.03, 0.045, STEEL, Math.cos(a) * 0.13, 0.085, c + Math.sin(a) * 0.13, { r: [0, -a, 0] }).ball(0.032, DARK, Math.cos(a) * 0.25, 0.034, c + Math.sin(a) * 0.25); }
    for (const s of [-1, 1]) k.soft(0.05, 0.03, 0.26, DARK, s * 0.27, 0.58, c + 0.04, 0.014).box(0.03, 0.17, 0.05, STEEL, s * 0.27, 0.49, c + 0.08);
    const picture = sheet(512, 300), second = two ? sheet(270, 388) : null, screen = new THREE.Mesh(plane(0.87, 0.51), new THREE.MeshBasicMaterial({ map: picture.texture, toneMapped: false }));
    screen.position.set(mx, 1.13, -0.216);
    const group = new THREE.Group();
    group.add(k.mesh(), screen);
    room.flat.push(screen);
    if (two) { const more = new THREE.Mesh(plane(0.41, 0.59), new THREE.MeshBasicMaterial({ map: second.texture, toneMapped: false })); more.position.set(0.51, 1.12, -0.137); more.rotation.y = -0.45; group.add(more); room.flat.push(more); }
    const lit = new THREE.Mesh(plane(1.7, 0.8), room.pool); lit.rotation.x = -Math.PI / 2; lit.position.set(0, 0.738, 0.05); lit.renderOrder = 1; group.add(lit); room.flat.push(lit);
    group.position.set(x, 0, z);
    group.rotation.y = yaw;
    scene.add(group);
    const spot = { x: x + N.x * REACH, z: z + N.z * REACH, face, pose: 'desk' }, lane = x + side * 1.55;
    const d = { spot, way: [{ x: lane, z: spot.z }, { x: lane, z: hall }], zone, busy: false, ctx: picture.ctx, texture: picture.texture, side: second, group, lit, seat: true };
    room.desks.set(id, d);
    room.screens.push(d);
    return d;
  }
  const four = (ids, zone, hall) => { const r = ROOMS[zone]; ids.forEach((id, i) => desk(id, r.x + (i % 2 ? 1.9 : -1.9), r.z + (i < 2 ? -1.45 : 1.6), zone, hall, i % 2 ? 1 : -1)); };
  four(['kai', 'nova', 'zed', 'ash'], 'dev', -HALL); four(['remy', 'juno', 'wren', 'uma'], 'design', -HALL);
  four(['iris', 'milo', 'anya', 'theo'], 'art', HALL); four(['quinn', 'rio', 'sage', 'spare1'], 'qa', HALL);
  four(['finn', 'dara', 'piper', 'lin'], 'biz', HALL);
  desk('echo', -12.7, 8, 'sound', HALL, -1); desk('lyra', -8.9, 8, 'sound', HALL, 1);
  const door = -0.15, inside = (x, z) => [{ x, z }, { x, z: -6.1 }, { x: door, z: -6.1 }, { x: door, z: -HALL }];
  const max = desk('max', -2.5, -10.3, 'lead', -HALL, -1), cleo = desk('cleo', -2.5, -7.6, 'lead', -HALL, -1), boss = desk('manager', 1.9, -9, 'lead', -HALL, 1, 0.7), otto = desk('otto', -15.2, 0.1, 'art', HALL, 1);
  max.way = inside(-4.1, max.spot.z); cleo.way = inside(-4.1, cleo.spot.z); otto.way = [{ x: -14.25, z: otto.spot.z }, { x: -14.25, z: HALL }]; boss.way = inside(3.5, boss.spot.z);
  scene.add(solid.mesh());

  // ---------- where people relax, and how they walk there without crossing furniture ----------
  const rest = (x, z, face, pose, way, extra) => room.spots.push({ x, z, face, pose, way, ...extra });
  for (const x of [-1.68, -0.56, 0.56, 1.68]) { const s = Math.sign(x); rest(x, -1.98, 0, 'sofa', [{ x, z: -1.1 }, { x: s * 2.7, z: -1.1 }, { x: s * 2.72, z: -HALL }], { sit: 0.62 }); }
  for (const s of [-1, 1]) {
    rest(s * 3.25, -0.35, -s * Math.PI / 2 + s * 0.35, 'sofa', [{ x: s * 2.7, z: -0.35 }, { x: s * 2.72, z: -HALL }], { sit: 0.6 });
    rest(s * 2.55, 2.15, -s * 0.55, 'bean', [{ x: s * 2.55 - s * 0.2, z: 3 }, { x: s * 2.35, z: HALL }], { sit: 0.5 });
  }
  for (const x of [-3.7, -2.5, -1.3]) rest(x, 7.78, Math.PI, 'stool', [{ x, z: 8.35 }, { x: 0.35, z: 8.35 }, { x: 0.35, z: HALL }]);
  for (const x of [-2.7, -1.2]) rest(x, 5.95, x < -2 ? 0.5 : -0.5, 'mug', [{ x, z: HALL }]);
  rest(-2.1, 10.5, -Math.PI / 2, 'mug', [{ x: 0.35, z: 10.5 }, { x: 0.35, z: HALL }]);
  rest(-3, 9.45, 0, 'mug', [{ x: -3, z: 8.9 }, { x: 0.35, z: 8.9 }, { x: 0.35, z: HALL }]);
  rest(-3.9, 10.45, Math.PI / 2, 'mug', [{ x: -3.9, z: 8.9 }, { x: 0.35, z: 8.9 }, { x: 0.35, z: HALL }]);
  for (const x of [1.75, 3.05]) rest(x, 6.32, Math.PI, 'play', [{ x, z: 7.1 }, { x: 0.35, z: 7.1 }, { x: 0.35, z: HALL }]);
  rest(0.95, 9.6, Math.PI / 2, 'pong', [{ x: 0.35, z: 9.6 }, { x: 0.35, z: HALL }], { turn: 0 });
  rest(4.55, 9.6, -Math.PI / 2, 'pong', [{ x: 4.75, z: 8 }, { x: 4.75, z: HALL }], { turn: 1 });
  rest(-SPINE - 0.3, 0.6, 0.9, 'mug', [{ x: -SPINE, z: 1.2 }, { x: -SPINE, z: HALL }]);
  rest(-SPINE + 0.45, 1.15, -2.3, 'mug', [{ x: -SPINE, z: 1.6 }, { x: -SPINE, z: HALL }]);

  // lamps that take over at night
  for (const [x, z, c, power] of [[-10.8, -8, '#ffd9a3', 26], [0, -8, '#ffb877', 26], [10.8, -8, '#ffd9a3', 26], [-10.8, 0.3, '#ffc2b0', 24], [0, 0, '#ffc173', 34], [10.8, 0.3, '#c9ecff', 22], [-10.8, 8.6, '#c9a8ff', 26], [0, 8.4, '#ffcf8f', 28], [10.8, 8.6, '#ffdca0', 24]]) {
    const l = new THREE.PointLight(c, 0, 12, 1.4); l.position.set(x, 3.3, z); l.userData.power = power; scene.add(l); room.lights.push(l);
  }
  room.corners = [-W, W].flatMap(x => [BACK, FRONT].flatMap(z => [0, x > 0 && z > 0 ? 0.5 : 3.6].map(y => new THREE.Vector3(x, y, z))));
  return room;
}

const CODE = /(\/\/.*|#(?![0-9a-f]{3,8}\b).*)|("(?:[^"\\]|\\.)*"?|'(?:[^'\\]|\\.)*'?|`[^`]*`?)|\b(using|namespace|class|public|private|static|void|return|if|else|for|foreach|while|new|const|let|var|function|import|export|from|def|async|await|true|false|null|None|self|this|int|float|string|bool|final|override)\b|\b(\d[\d.]*f?)\b/g;
const INK = ['#7f8ca8', '#a5e3b2', '#8ec5ff', '#f5c97b'];
function writeCode(g, line, x, y) {      // one line with colours, so code looks like code
  let at = 0;
  const put = (text, color) => { if (!text) return; g.fillStyle = color; g.fillText(text, x, y); x += g.measureText(text).width; };
  for (const m of line.matchAll(CODE)) { put(line.slice(at, m.index), '#dbe4f5'); put(m[0], INK[[1, 2, 3, 4].findIndex(i => m[i] !== undefined)]); at = m.index + m[0].length; }
  put(line.slice(at), '#dbe4f5');
}
const UI = 'Bahnschrift, "Segoe UI", sans-serif', MONO = 'Consolas, monospace';
/** What is really on somebody's screen while they work: the file, command or page of this moment. */
export function drawScreen(desk, t) {
  const { ctx: g, busy, show, image } = desk, w = g.canvas.width, h = g.canvas.height, blink = t * 1.6 % 1 < 0.5;
  g.textBaseline = 'middle';
  if (!busy) { g.fillStyle = '#20222b'; g.fillRect(0, 0, w, h); g.fillStyle = '#3b3f4d'; g.beginPath(); g.arc(w / 2, h / 2, 28, 0, 7); g.fill(); }
  else if (!show?.kind) {
    g.fillStyle = '#1b2233'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 3; i++) { g.fillStyle = Math.floor(t * 2.5) % 3 === i ? '#8ec5ff' : '#46527040'; g.beginPath(); g.arc(w / 2 - 44 + i * 44, h / 2 - 8, 13, 0, 7); g.fill(); }
    g.fillStyle = '#a9b4d0'; g.font = `400 24px ${UI}`; g.textAlign = 'center'; g.fillText('Thinking', w / 2, h / 2 + 44); g.textAlign = 'left';
  } else {
    const paper = show.kind === 'note', dark = { terminal: '#0c1016', search: '#17202f', web: '#10151f' }[show.kind] ?? '#141a29';
    g.fillStyle = paper ? '#fbf6ec' : dark; g.fillRect(0, 0, w, h);
    g.fillStyle = paper ? '#eadfce' : '#263046'; g.fillRect(0, 0, w, 36);
    ['#f2645a', '#f5bf4f', '#5fd38d'].forEach((c, i) => { g.fillStyle = c; g.beginPath(); g.arc(20 + i * 19, 18, 6, 0, 7); g.fill(); });
    g.fillStyle = paper ? '#3a3036' : '#e8edf8'; g.font = `600 19px ${UI}`; g.fillText(show.title ?? '', 84, 19, w - 96);
    if (image && show.key) {
      const k = Math.min(w / image.naturalWidth, (h - 36) / image.naturalHeight), iw = image.naturalWidth * k, ih = image.naturalHeight * k;
      g.fillStyle = '#0e131f'; g.fillRect(0, 36, w, h - 36); g.drawImage(image, (w - iw) / 2, 36 + (h - 36 - ih) / 2, iw, ih);
    } else {
      const lines = (show.lines ?? []).slice(0, 13), high = 19.4;
      g.font = paper ? `400 17px ${UI}` : `400 16px ${MONO}`;
      lines.forEach((line, i) => {
        const y = 52 + i * high;
        if (show.kind === 'edit') { const add = line[0] === '+'; g.fillStyle = add ? '#1d4a35' : '#5a2630'; g.fillRect(0, y - high / 2, w, high); }
        if (show.kind === 'code' || show.kind === 'edit') { g.fillStyle = '#56627e'; g.fillText(String(i + 1).padStart(2), 10, y); writeCode(g, line, 40, y); }
        else { g.fillStyle = paper ? '#3a3036' : line.startsWith('$ ') ? '#7fe0a0' : '#cfd8ea'; g.fillText(line, 14, y); }
      });
      if (blink && lines.length < 13) { g.fillStyle = paper ? '#b84f35' : '#8ec5ff'; g.fillRect(show.kind === 'code' || show.kind === 'edit' ? 40 : 14, 44 + lines.length * high, 9, 16); }
    }
  }
  desk.texture.needsUpdate = true;
  if (!desk.side) return;
  const { ctx: s, texture } = desk.side, sw = s.canvas.width, sh = s.canvas.height;      // the second monitor lists the last steps
  s.fillStyle = busy ? '#17202f' : '#20222b'; s.fillRect(0, 0, sw, sh); s.textBaseline = 'middle';
  if (busy) {
    s.fillStyle = '#263046'; s.fillRect(0, 0, sw, 38); s.fillStyle = '#e8edf8'; s.font = `600 19px ${UI}`; s.fillText('Last steps', 14, 20);
    (desk.steps ?? []).slice(0, 9).forEach((step, i) => {
      const y = 62 + i * 36;
      s.fillStyle = step.failed ? '#f2645a' : i ? '#5fd38d' : '#8ec5ff'; s.beginPath(); s.arc(18, y, 6, 0, 7); s.fill();
      s.fillStyle = i ? '#a9b4d0' : '#fff'; s.font = `400 17px ${UI}`; let text = step.text; while (s.measureText(text).width > sw - 44 && text.length > 4) text = text.slice(0, -2).trimEnd() + '…'; s.fillText(text, 34, y);
    });
  }
  texture.needsUpdate = true;
}

/** A cup on the desk for stars earned: bronze, silver, then gold. */
export function showPrize(desk, level) {
  if (desk.level === level) return;
  desk.level = level;
  if (desk.prize) { desk.group.remove(desk.prize); desk.prize.geometry.dispose(); desk.prize = null; }
  if (!level) return;
  const c = ['#c77b45', '#cfd6de', '#f0b72f'][level - 1], k = new Kit();
  k.soft(0.1, 0.045, 0.1, '#4b3327', 0, 0.022, 0, 0.01).tube(0.012, 0.026, 0.05, c, 0, 0.068, 0).tube(0.058, 0.022, 0.095, c, 0, 0.138, 0).tube(0.05, 0.05, 0.004, tint(c, -0.15), 0, 0.186, 0);
  for (const s of [-1, 1]) k.ring(0.026, 0.0065, c, s * 0.058, 0.146, 0);
  desk.prize = k.mesh({ material: medal });
  desk.prize.position.set(desk.side ? 0.25 : 0.57, 0.73, desk.side ? -0.02 : -0.06); desk.prize.scale.setScalar(1.15);
  desk.group.add(desk.prize);
}
const medal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.45 });
