// The team: how each person is built, dressed and how they move.
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { Kit, loft as kitLoft } from './kit.js';

const INK = '#2a2230', WHITE = '#ffffff', R = 0.245, HEAD = 0.25;      // head size, and its centre above the neck
const DEG = Math.PI / 180;
const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const ease = v => { v = clamp(v); return v * v * (3 - 2 * v); };
const tint = (c, light, sat = 0) => '#' + new THREE.Color(c).offsetHSL(0, sat, light).getHexString();
const mix = (a, b, t) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), t).getHexString();
const bump = (v, mid, width) => Math.exp(-(((v - mid) / width) ** 2));
function along(v, stops) {      // straight lines between [position, value] stops
  for (let i = 1; i < stops.length; i++) if (v <= stops[i][0]) { const [a, x] = stops[i - 1], [b, y] = stops[i]; return x + (y - x) * clamp((v - a) / (b - a)); }
  return stops.at(-1)[1];
}

// ---------- head ----------
/** The head's surface in a direction: round on top, fuller cheeks, a softer chin. */
function headAt(d, out = new THREE.Vector3()) {
  const low = ease((-d.y - 0.25) / 0.75), wide = 1 + 0.045 * bump(d.y, -0.28, 0.34) - 0.12 * low;
  return out.set(d.x * R * wide, d.y * R * (1 - 0.03 * low), d.z * R * 0.95 * (1 - 0.06 * low));
}
function headShape() {
  const g = new THREE.SphereGeometry(1, 40, 28), p = g.attributes.position, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { headAt(v.fromBufferAttribute(p, i).normalize(), v.clone()).toArray(p.array, i * 3); }
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  const whole = mergeVertices(g);
  whole.computeVertexNormals();
  return whole;
}
/** Hair, hats and beards: a skin over the head that sits proud of it above `line` and tucks away below. */
function shell({ line, thick = 0.045, lift = () => 0, waves = 0, depth = 0, drop = 0, flare = 0, skip }) {
  let g = new THREE.SphereGeometry(1, 80, 48);
  g.deleteAttribute('uv'); g.deleteAttribute('normal');
  g = mergeVertices(g);
  const p = g.attributes.position, d = new THREE.Vector3(), base = new THREE.Vector3(), out = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    d.fromBufferAttribute(p, i).normalize();
    const az = Math.atan2(d.x, d.z) / DEG, el = Math.asin(clamp(d.y, -1, 1)) / DEG;
    const m = ease((el - line(az) + 3) / 7) * (skip ? 1 - skip(az, el) : 1);
    const t = thick + lift(az, el) + depth * Math.cos(el * DEG) ** 0.7 * Math.sin(az * DEG * waves + el * 0.05);
    headAt(d, base);
    if (drop && el < 0) {      // falls straight down instead of following the jaw
      const f = -el / 74, h = Math.hypot(d.x, d.z) || 1, w = (R + t) * (1 + flare * f * f);
      out.set(d.x / h * w, -drop * f, d.z / h * w * 0.95);
    } else out.copy(base).addScaledVector(d, t);
    base.multiplyScalar(0.88).lerp(out, m).toArray(p.array, i * 3);
  }
  g.computeVertexNormals();
  return g;
}
const strands = (c, waves = 16) => { const light = tint(c, 0.035), dark = tint(c, -0.018); return (x, y, z) => mix(dark, light, 0.5 + 0.5 * Math.sin(Math.atan2(x, z) * waves + y * 9)); };
const front = (a, b, c, back) => az => along(Math.abs(az), [[0, a], [38, b], [66, c], [88, c - 14], [110, back + 12], [180, back]]);
const side = (tilt, line) => az => line(az) + tilt * Math.sin(az * DEG) * (Math.abs(az) < 80 ? 1 : 0);
function spots(count, visit) { for (let i = 0; i < count; i++) { const y = 1 - (i + 0.5) / count * 2, a = i * 2.39996, r = Math.sqrt(1 - y * y); visit(new THREE.Vector3(Math.sin(a) * r, y, Math.cos(a) * r), i); } }
const angle = d => [Math.atan2(d.x, d.z) / DEG, Math.asin(d.y) / DEG];
function curls(k, c, line, size, out, count) {
  k.add(shell({ line, thick: out * 0.7 }), c, 0, HEAD);
  spots(count, (d, i) => { const [az, el] = angle(d); if (el < line(az) + 5) return; const p = headAt(d).addScaledVector(d, out * 0.72); k.ball(size * (0.86 + (i * 7 % 5) * 0.07), i % 3 ? c : tint(c, 0.03), p.x, HEAD + p.y, p.z); });
}
function bangs(k, c, lean, el = 27, n = 5) {      // soft locks that break up the hairline
  for (let i = 0; i < n; i++) {
    const az = (-34 + i * 68 / (n - 1)) * DEG, e = (el - Math.abs(i - (n - 1) / 2) * 1.5) * DEG, d = new THREE.Vector3(Math.sin(az) * Math.cos(e), Math.sin(e), Math.cos(az) * Math.cos(e)), p = headAt(d).multiplyScalar(1.1);
    k.ball(0.055, i % 2 ? c : tint(c, 0.02), p.x, HEAD + p.y, p.z, { s: [1.05, 0.95, 0.5], r: [-e, az, lean] });
  }
}

const HAIR = {
  short(k, c) { k.add(shell({ line: az => along(az, [[-180, -26], [-100, -14], [-84, 10], [-62, 30], [-40, 38], [25, 27], [58, 24], [84, 8], [100, -14], [180, -26]]), thick: 0.016, lift: (az, el) => 0.05 * ease((el - 22) / 34) + 0.03 * bump(az, 25, 36) * bump(el, 44, 18), waves: 8, depth: 0.006 }), strands(c), 0, HEAD); },
  crop(k, c) { k.add(shell({ line: front(40, 38, 26, -24), thick: 0.014, lift: (az, el) => 0.012 * ease((el - 30) / 40) }), strands(c, 40), 0, HEAD); },
  quiff(k, c) { k.add(shell({ line: side(-3, front(37, 33, 20, -26)), thick: 0.026, lift: (az, el) => 0.125 * bump(az, 8, 52) * bump(el, 52, 24) + 0.035 * bump(el, 88, 40), waves: 9, depth: 0.007 }), strands(c, 13), 0, HEAD); },
  sidepart(k, c) { k.add(shell({ line: az => along(az, [[-180, -30], [-110, -18], [-88, 4], [-60, 22], [-30, 40], [-18, 42], [20, 26], [55, 16], [88, 2], [110, -18], [180, -30]]), thick: 0.04, lift: (az, el) => 0.045 * bump(az, 25, 55) * bump(el, 48, 26), waves: 8, depth: 0.007 }), strands(c, 12), 0, HEAD); },
  curly(k, c) { curls(k, c, front(29, 26, 12, -26), 0.066, 0.065, 90); },
  afro(k, c) { curls(k, c, front(34, 30, 8, -30), 0.07, 0.15, 150); },
  coils(k, c) { curls(k, c, front(33, 30, 18, -22), 0.044, 0.05, 170); },
  bob(k, c) { k.add(shell({ line: az => along(Math.abs(az), [[0, 24], [40, 21], [54, 2], [64, -74], [180, -74]]), thick: 0.05, lift: (az, el) => 0.012 * bump(el, 80, 40), waves: 12, depth: 0.004, drop: 0.215, flare: 0.05 }), strands(c), 0, HEAD); },
  long(k, c) { k.add(shell({ line: az => along(Math.abs(az), [[0, 40], [12, 34], [40, 22], [54, 0], [66, -74], [180, -74]]), thick: 0.046, lift: (az, el) => 0.014 * bump(el, 80, 40), waves: 13, depth: 0.007, drop: 0.46, flare: -0.12 }), strands(c), 0, HEAD, -0.01); },
  wavy(k, c) { k.add(shell({ line: az => along(az, [[-180, -74], [-66, -74], [-54, 2], [-30, 30], [-16, 42], [22, 26], [50, 8], [62, -74], [180, -74]]), thick: 0.05, lift: (az, el) => 0.03 * bump(az, 20, 50) * bump(el, 45, 24) + 0.016 * Math.sin(el * 0.16) * ease(-el / 25), waves: 9, depth: 0.009, drop: 0.37, flare: 0.02 }), strands(c, 11), 0, HEAD, -0.01); },
  bun(k, c) {
    k.add(shell({ line: front(34, 32, 16, -30), thick: 0.026, waves: 20, depth: 0.003 }), strands(c, 22), 0, HEAD);
    k.ball(0.115, strands(c, 9), 0, HEAD + 0.275, -0.115, { s: [1, 0.88, 1] }).ring(0.07, 0.02, '#e0a83a', 0, HEAD + 0.205, -0.09, { r: [1.1, 0, 0] });
    for (const s of [-1, 1]) k.limb([[s * 0.2, 0.11, 0.13, 0.012], [s * 0.238, 0, 0.1, 0.014], [s * 0.225, -0.1, 0.1, 0.006]], c, 0, HEAD, 0);
  },
  ponytail(k, c) {
    k.add(shell({ line: side(4, front(33, 30, 15, -30)), thick: 0.028, lift: (az, el) => 0.02 * bump(az, 25, 40) * bump(el, 42, 18), waves: 18, depth: 0.003 }), strands(c, 20), 0, HEAD);
    k.limb([[0, 0.13, -0.22, 0.04], [0, 0.15, -0.31, 0.066], [0.01, 0.02, -0.375, 0.078], [0.02, -0.16, -0.36, 0.062], [0.05, -0.3, -0.33, 0.012]], strands(c, 9), 0, HEAD, 0).ring(0.045, 0.018, '#d98e9c', 0, HEAD + 0.13, -0.245, { r: [0.2, 0, 0] });
  },
  spiky(k, c) {
    k.add(shell({ line: front(34, 31, 18, -26), thick: 0.03 }), c, 0, HEAD);
    const up = new THREE.Vector3(0, 1, 0), q = new THREE.Quaternion(), e = new THREE.Euler();
    spots(64, (d, i) => {
      const [az, el] = angle(d);
      if (el < Math.max(26, front(40, 34, 28, 10)(az))) return;
      const p = headAt(d).multiplyScalar(1.12), way = d.clone().add(new THREE.Vector3(0.12, 0.35, 0.12)).normalize();
      e.setFromQuaternion(q.setFromUnitVectors(up, way));
      k.add(new THREE.ConeGeometry(0.056, 0.15, 9), i % 2 ? c : tint(c, 0.03), p.x + way.x * 0.03, HEAD + p.y + way.y * 0.03, p.z + way.z * 0.03, { r: [e.x, e.y, e.z] });
    });
  },
  cap(k, c, top) {
    const cloth = tint(top, -0.12);
    k.add(shell({ line: az => along(Math.abs(az), [[0, 40], [70, 34], [84, -12], [110, -30], [180, -34]]), thick: 0.022 }), strands(c), 0, HEAD);
    k.add(shell({ line: az => 27 - 6 * Math.cos(az * DEG), thick: 0.05, lift: (az, el) => 0.014 * bump(el, 80, 40) }), (x, y, z) => Math.abs(Math.sin(Math.atan2(x, z) * 3)) < 0.05 ? tint(cloth, -0.05) : cloth, 0, HEAD);
    k.tube(0.17, 0.17, 0.02, cloth, 0, HEAD + 0.098, 0.215, { s: [1.05, 1, 1], r: [0.2, 0, 0] }).ball(0.022, WHITE, 0, HEAD + 0.31, 0).soft(0.09, 0.055, 0.02, WHITE, 0, HEAD + 0.185, 0.245, 0.01, { r: [-0.6, 0, 0] });
  },
  beanie(k, c, top) {
    const wool = mix(top, '#ffffff', 0.12);
    k.add(shell({ line: az => along(Math.abs(az), [[0, 22], [50, 20], [80, -20], [110, -34], [180, -36]]), thick: 0.028, waves: 10, depth: 0.004 }), strands(c), 0, HEAD);
    k.add(shell({ line: () => 24, thick: 0.045, lift: (az, el) => 0.05 * bump(el, 92, 34), waves: 30, depth: 0.004 }), wool, 0, HEAD);
    k.ring(0.236, 0.036, tint(wool, -0.06), 0, HEAD + 0.105, 0, { r: [1.57, 0, 0], s: [1, 1, 1.25] });
  },
};
const EXTRA = {
  none() {},
  beard(k, c) { k.add(shell({ line: () => -90, thick: 0.024, waves: 24, depth: 0.003, skip: (az, el) => Math.max(ease((el - along(Math.abs(az), [[0, -13], [30, -14], [58, -4], [84, 10]]) + 4) / 6), ease((Math.abs(az) - 86) / 8), 1 - ease((Math.hypot(az / 17, (el + 25) / 6.5) - 0.75) / 0.4)) }), strands(c, 26), 0, HEAD); },
  glasses(k) {
    for (const s of [-1, 1]) k.ring(0.066, 0.0095, INK, s * 0.09, HEAD - 0.004, 0.24, { r: [0, s * 0.32, 0], s: [1.08, 1, 1] }).limb([[s * 0.155, 0.012, 0.21, 0.008], [s * 0.232, 0.014, 0.1, 0.008], [s * 0.25, 0, 0, 0.008]], INK, 0, HEAD, 0);
    k.limb([[-0.028, 0.006, 0.252, 0.008], [0, 0.016, 0.258, 0.008], [0.028, 0.006, 0.252, 0.008]], INK, 0, HEAD, 0);
  },
  round(k) { for (const s of [-1, 1]) k.ring(0.068, 0.0065, '#c79a3e', s * 0.09, HEAD - 0.006, 0.242, { r: [0, s * 0.32, 0] }).limb([[s * 0.158, 0.012, 0.21, 0.006], [s * 0.232, 0.014, 0.1, 0.006], [s * 0.25, 0, 0, 0.006]], '#c79a3e', 0, HEAD, 0); k.limb([[-0.026, 0.006, 0.252, 0.006], [0, 0.014, 0.258, 0.006], [0.026, 0.006, 0.252, 0.006]], '#c79a3e', 0, HEAD, 0); },
  headphones(k) {
    k.ring(0.302, 0.02, '#33323c', 0, HEAD + 0.015, -0.02, { s: [1, 1.02, 1.7] }, Math.PI);
    for (const s of [-1, 1]) k.tube(0.088, 0.095, 0.07, '#33323c', s * 0.285, HEAD - 0.01, -0.015, { r: [0, 0, s * -1.57] }).tube(0.06, 0.06, 0.02, '#e0a83a', s * 0.325, HEAD - 0.01, -0.015, { r: [0, 0, 1.57] }).ball(0.09, '#4a4854', s * 0.252, HEAD - 0.01, -0.015, { s: [0.35, 1, 1] });
  },
  beret(k) { k.add(shell({ line: az => 34 - 10 * Math.sin(az * DEG), thick: 0.05, lift: (az, el) => 0.05 * bump(el, 38, 18) + 0.045 * bump(az, 75, 60) * bump(el, 45, 26) }), '#7d2f3f', 0, HEAD).pill(0.011, 0.03, '#7d2f3f', 0.02, HEAD + 0.315, 0); },
  earrings(k) { for (const s of [-1, 1]) k.ring(0.026, 0.006, '#e0b64a', s * 0.258, HEAD - 0.085, 0.005, { r: [0, 1.57, 0] }); },
};

// the face is painted, so it can blink, look around and change mood
const ARC = 66, TOP = 46, LOW = -52, PX = 512 / (ARC * 2), FACE_H = Math.round((TOP - LOW) * PX);
let faceShape;
function facePatch() {
  if (faceShape) return faceShape;
  const cols = 28, rows = 22, pos = [], uv = [], index = [], d = new THREE.Vector3(), p = new THREE.Vector3();
  for (let r = 0; r <= rows; r++) for (let c = 0; c <= cols; c++) {
    const az = (-ARC + 2 * ARC * c / cols) * DEG, el = (TOP + (LOW - TOP) * r / rows) * DEG;
    headAt(d.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)), p).multiplyScalar(1.006);
    pos.push(p.x, p.y, p.z); uv.push(c / cols, 1 - r / rows);
    if (r < rows && c < cols) { const a = r * (cols + 1) + c, b = a + cols + 1; index.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  faceShape = new THREE.BufferGeometry();
  faceShape.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  faceShape.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  faceShape.setIndex(index);
  faceShape.computeVertexNormals();
  return faceShape;
}
const MOODS = {      // brow height, brow slant, look right, look up, mouth
  calm: [0, 0, 0, 0, 'smile'], focus: [-2.5, -0.16, 0, -0.45, 'small'], think: [3, 0.1, 0.55, 0.6, 'side'], ask: [5, 0.12, 0, 0.15, 'open'],
  joy: [5, 0.08, 0, 0, 'grin'], talk: [2, 0.05, 0, 0, 'talk'], rest: [0, 0.06, 0, -0.55, 'smile'],
};
function paintFace(g, { skinTone, brow, iris, lashes, freckles }, mood, shut, beat) {
  const X = a => 256 + a * PX, Y = e => (TOP - e) * PX, [high, slant, gx, gy, mouth] = MOODS[mood];
  g.clearRect(0, 0, 512, FACE_H);
  g.lineCap = g.lineJoin = 'round';
  for (const s of [-1, 1]) {      // cheeks
    const x = X(s * 36), y = Y(-17), blush = g.createRadialGradient(x, y, 2, x, y, 36);
    blush.addColorStop(0, 'rgba(232,84,92,.36)'); blush.addColorStop(1, 'rgba(232,84,92,0)');
    g.fillStyle = blush; g.beginPath(); g.ellipse(x, y, 36, 26, 0, 0, 7); g.fill();
    if (freckles) { g.fillStyle = tint(skinTone, -0.16); for (const [dx, dy] of [[-14, -5], [0, 3], [13, -6], [-5, -14], [9, 9]]) { g.beginPath(); g.arc(X(s * 27) + dx, Y(-13) + dy, 2.6, 0, 7); g.fill(); } }
  }
  for (const s of [-1, 1]) {
    const x = X(s * 22.5), y = Y(-4);
    g.strokeStyle = brow; g.lineWidth = 10;      // brows
    g.save(); g.translate(x, Y(17.5 + high)); g.rotate(s * -slant); g.beginPath(); g.moveTo(-24, 4); g.quadraticCurveTo(0, -9, 24, 4); g.stroke(); g.restore();
    g.strokeStyle = INK; g.lineWidth = 8;
    if (mood === 'joy' && !shut) { g.beginPath(); g.moveTo(x - 25, y + 9); g.quadraticCurveTo(x, y - 25, x + 25, y + 9); g.stroke(); continue; }
    if (shut) { g.beginPath(); g.moveTo(x - 26, y + 4); g.quadraticCurveTo(x, y + 20, x + 26, y + 4); g.stroke(); continue; }
    const wide = 34, tall = mood === 'focus' ? 36 : mood === 'rest' ? 32 : 44;
    g.save();
    g.beginPath(); g.ellipse(x, y, wide, tall, 0, 0, 7); g.fillStyle = '#fffdfa'; g.fill(); g.clip();
    const px = x + gx * 9, py = y + 3 - gy * 9;
    const shine = g.createLinearGradient(0, py - 28, 0, py + 28);
    shine.addColorStop(0, tint(iris, -0.14)); shine.addColorStop(1, tint(iris, 0.12));
    g.fillStyle = shine; g.beginPath(); g.ellipse(px, py, 28, 35, 0, 0, 7); g.fill();
    g.fillStyle = '#17121c'; g.beginPath(); g.ellipse(px, py, 16, 21, 0, 0, 7); g.fill();
    g.fillStyle = '#fff'; g.beginPath(); g.arc(px - 9, py - 14, 9, 0, 7); g.fill(); g.beginPath(); g.arc(px + 10, py + 13, 4.6, 0, 7); g.fill();
    g.fillStyle = 'rgba(40,24,48,.22)'; g.fillRect(x - 40, y - tall, 80, 11);
    g.restore();
    g.lineWidth = 8; g.beginPath(); g.ellipse(x, y, wide, tall, 0, Math.PI * 1.1, Math.PI * 1.9); g.stroke();      // upper lid
    if (lashes) { g.lineWidth = 6; g.beginPath(); g.moveTo(x + s * 31, y - 18); g.lineTo(x + s * 43, y - 27); g.moveTo(x + s * 25, y - 29); g.lineTo(x + s * 34, y - 41); g.stroke(); }
  }
  const x = 256, y = Y(-28);
  g.strokeStyle = mix(skinTone, '#5d1f2b', 0.72); g.lineWidth = 7;
  const line = (...p) => { g.beginPath(); g.moveTo(p[0], p[1]); g.quadraticCurveTo(...p.slice(2)); g.stroke(); };
  if (mouth === 'smile') line(x - 25, y - 6, x, y + 17, x + 25, y - 6);
  else if (mouth === 'small') line(x - 12, y, x, y + 5, x + 12, y);
  else if (mouth === 'side') line(x - 6, y + 3, x + 8, y + 5, x + 21, y - 5);
  else {
    const open = mouth === 'grin' ? 34 : mouth === 'open' ? 24 : beat ? 20 : 8, w = mouth === 'grin' ? 34 : mouth === 'open' ? 19 : 18;
    g.beginPath(); g.moveTo(x - w, y - 8); g.quadraticCurveTo(x, y - 3, x + w, y - 8); g.quadraticCurveTo(x + w * 0.8, y + open, x, y + open); g.quadraticCurveTo(x - w * 0.8, y + open, x - w, y - 8); g.closePath();
    g.fillStyle = '#6b1f2c'; g.fill(); g.save(); g.clip(); g.fillStyle = '#ee7f86'; g.beginPath(); g.ellipse(x, y + open + 3, w * 0.8, open * 0.55, 0, 0, 7); g.fill(); if (open > 18) { g.fillStyle = '#fff'; g.fillRect(x - w, y - 10, w * 2, 9); } g.restore();
  }
}

// ---------- clothes ----------
const BODY = [[-0.045, 0.12, 0.1], [0, 0.158, 0.122], [0.09, 0.152, 0.116], [0.2, 0.158, 0.118], [0.31, 0.18, 0.12], [0.385, 0.172, 0.108], [0.43, 0.112, 0.086], [0.462, 0.066, 0.064]];
const girth = (y, i) => along(y, BODY.map(r => [r[0], r[i]]));
const bigger = (by, from = 0.02, to = 0.44) => [from, ...BODY.map(r => r[0]).filter(y => y > from + 0.02 && y < to), to].map(y => [y, girth(y, 1) + by, girth(y, 2) + by]);
const striped = (rows, wide = 30) => kitLoft(rows, wide, 1, 6);
const fronts = (x, z) => z > 0 ? Math.abs(x) : 9;
/** Each outfit dresses the torso and says how far the sleeves reach: 0 bare, 1 elbow, 2 wrist. */
const OUTFIT = {
  tee(k, a, b) {
    k.loft(BODY, (x, y) => y < 0.035 ? trousers : a).loft(bigger(0.007, 0.05, 0.4), a, 0, 0, 0, {}, 0.94).ring(0.082, 0.014, tint(a, -0.06), 0, 0.438, 0.004, { r: [1.57, 0, 0] });
    k.tube(0.05, 0.05, 0.008, b, 0, 0.27, 0.126, { r: [1.46, 0, 0] }).tube(0.026, 0.026, 0.01, a, 0.012, 0.275, 0.128, { r: [1.46, 0, 0] });
    return 1;
  },
  stripes(k, a, b) { k.loft(BODY, (x, y) => y < 0.035 ? trousers : a).add(striped(bigger(0.007, 0.05, 0.4)), (x, y) => Math.sin(y * 105) > 0.1 ? a : b).ring(0.082, 0.014, b, 0, 0.438, 0.004, { r: [1.57, 0, 0] }); return 2; },
  hoodie(k, a, b) {
    k.loft(BODY, trousers).loft(bigger(0.018), a, 0, 0, 0, {}, 0.92).loft([[0.015, 0.166, 0.13], [0.03, 0.172, 0.135], [0.055, 0.17, 0.133], [0.07, 0.162, 0.127]], tint(a, -0.06));
    k.soft(0.19, 0.1, 0.05, tint(a, -0.045), 0, 0.13, 0.124, 0.045, { r: [-0.03, 0, 0] });
    k.limb([[-0.07, 0.415, 0.1, 0.022], [-0.125, 0.44, 0.02, 0.036], [-0.09, 0.44, -0.1, 0.055], [0, 0.42, -0.145, 0.066], [0.09, 0.44, -0.1, 0.055], [0.125, 0.44, 0.02, 0.036], [0.07, 0.415, 0.1, 0.022]], tint(a, -0.03));
    for (const s of [-1, 1]) k.limb([[s * 0.045, 0.4, 0.118, 0.0065], [s * 0.05, 0.33, 0.142, 0.0065], [s * 0.046, 0.275, 0.143, 0.0085]], b);
    return 2;
  },
  sweater(k, a, b) {
    k.loft(BODY, trousers).add(striped(bigger(0.014), 44), (x, y, z) => { const n = Math.round(Math.atan2(x, z) / Math.PI * 22), high = y > 0.285; return y > 0.25 && y < 0.32 ? ((n + high) % 2 ? b : tint(a, -0.05)) : y > 0.225 && y < 0.25 ? b : y < 0.06 ? tint(a, -0.05) : a; });
    k.ring(0.078, 0.02, tint(a, -0.05), 0, 0.44, 0.002, { r: [1.57, 0, 0] });
    return 2;
  },
  turtleneck(k, a) { k.loft(BODY, trousers).loft(bigger(0.01), a).loft([[0.42, 0.09, 0.08], [0.45, 0.076, 0.074], [0.49, 0.075, 0.073], [0.505, 0.07, 0.068]], tint(a, 0.025)).loft([[0.012, 0.161, 0.125], [0.046, 0.16, 0.124]], '#4b3a30', 0, 0, 0).soft(0.045, 0.036, 0.02, '#d9b45a', 0, 0.028, 0.125, 0.006); return 2; },
  blazer(k, a, b) {
    k.loft(BODY, (x, y) => y < 0.02 ? trousers : b);
    k.add(kitLoft([[-0.06, 0.172, 0.138], ...bigger(0.02, 0, 0.44)], 48), (x, y, z) => fronts(x, z) < 0.012 + Math.max(0, y - 0.14) * 0.3 ? b : a, 0, 0, 0);
    for (const s of [-1, 1]) k.box(0.034, 0.23, 0.012, tint(a, 0.05), s * 0.066, 0.3, 0.138, { r: [-0.1, s * 0.3, s * -0.3] }).box(0.07, 0.012, 0.01, tint(a, -0.05), s * 0.1, 0.12, 0.125, { r: [0, s * 0.55, 0] });
    k.box(0.05, 0.012, 0.01, WHITE, -0.105, 0.31, 0.124, { r: [0, -0.5, 0] }).ball(0.009, '#d9b45a', 0.012, 0.115, 0.145).ring(0.075, 0.018, tint(b, -0.02), 0, 0.452, 0.004, { r: [1.57, 0, 0] });
    return 2;
  },
  shirt(k, a, b) {
    k.loft(BODY, (x, y) => y < 0.02 ? trousers : a).loft(bigger(0.006, 0.03), a).loft([[0.006, 0.161, 0.125], [0.038, 0.16, 0.124]], '#4b3a30', 0, 0, 0);
    for (const s of [-1, 1]) k.box(0.075, 0.045, 0.014, tint(a, 0.04), s * 0.044, 0.427, 0.092, { r: [-0.55, s * 0.3, s * -0.5] });
    k.loft([[0.12, 0.004, 0.006], [0.15, 0.027, 0.008], [0.38, 0.016, 0.008], [0.4, 0.013, 0.008]], b, 0, 0, 0.128, { r: [-0.05, 0, 0] }).soft(0.036, 0.032, 0.024, b, 0, 0.412, 0.104, 0.01);
    return 2;
  },
  jacket(k, a, b) {
    k.loft(BODY, (x, y) => y < 0.02 ? trousers : b);
    k.add(kitLoft(bigger(0.024, 0, 0.44), 48), (x, y, z) => fronts(x, z) < 0.045 + Math.max(0, y - 0.2) * 0.1 ? b : y < 0.05 ? tint(a, -0.07) : a);
    for (const s of [-1, 1]) k.box(0.01, 0.34, 0.012, '#d5d2cc', s * 0.055, 0.2, 0.142, { r: [0, s * 0.3, s * -0.05] }).box(0.055, 0.012, 0.01, tint(a, -0.08), s * 0.112, 0.14, 0.128, { r: [0, s * 0.6, s * 0.5] });
    k.ring(0.092, 0.024, tint(a, -0.06), 0, 0.438, -0.012, { r: [1.75, 0, 1.57 + 0.4] }, 5.5);
    return 2;
  },
  dungarees(k, a, b) {
    const denim = trousers;
    k.loft(BODY, denim).add(striped(bigger(0.007, 0.05, 0.4)), (x, y) => Math.sin(y * 105) > 0.1 ? a : b).ring(0.082, 0.014, a, 0, 0.438, 0.004, { r: [1.57, 0, 0] });
    k.loft([[-0.03, 0.16, 0.126], [0.05, 0.168, 0.131], [0.13, 0.163, 0.127]], denim).soft(0.2, 0.2, 0.035, denim, 0, 0.23, 0.122, 0.025, { r: [-0.03, 0, 0] }).soft(0.1, 0.075, 0.02, tint(denim, 0.05), 0, 0.25, 0.139, 0.012);
    for (const s of [-1, 1]) k.limb([[s * 0.078, 0.32, 0.13, 0.014], [s * 0.095, 0.42, 0.075, 0.014], [s * 0.09, 0.42, -0.05, 0.014], [s * 0.05, 0.28, -0.125, 0.014], [s * 0.04, 0.12, -0.12, 0.014]], denim).ball(0.014, '#d9b45a', s * 0.075, 0.315, 0.146);
    return 1;
  },
  apron(k, a, b) {
    k.loft(BODY, trousers).loft(bigger(0.008), a).ring(0.082, 0.014, tint(a, -0.06), 0, 0.438, 0.004, { r: [1.57, 0, 0] });
    k.soft(0.23, 0.33, 0.03, b, 0, 0.13, 0.128, 0.02).soft(0.15, 0.08, 0.02, tint(b, -0.06), 0, 0.1, 0.147, 0.014).tube(0.008, 0.008, 0.11, '#b98a55', -0.03, 0.16, 0.16).ball(0.013, '#c8674b', -0.03, 0.22, 0.16).tube(0.008, 0.008, 0.1, '#b98a55', 0.02, 0.155, 0.16).ball(0.013, '#5f8fc4', 0.02, 0.21, 0.16);
    [['#e0a83a', -0.07, 0.04], ['#7fa07a', 0.06, 0.19], ['#d98e9c', 0.03, 0.02]].forEach(([c, x, y]) => k.ball(0.014, c, x, y, 0.144, { s: [1, 1, 0.3] }));
    return 1;
  },
};
let trousers = '#3b4457';      // the outfit being sewn uses this person's trousers

const RANDOM = [['short', 'tee', '#7d9ab0'], ['bob', 'hoodie', '#b08fa8'], ['crop', 'sweater', '#8a9a78'], ['wavy', 'jacket', '#a5795f']];
const SHOES = { white: ['#f4f2ec', '#ffffff'], red: ['#b9483c', '#f7f3ea'], brown: ['#6b4630', '#3a2a22'], black: ['#33323a', '#f2f0ea'], teal: ['#3f8583', '#f7f3ea'], yellow: ['#e0a83a', '#fbf6ea'] };

export class Person {
  constructor(info) {
    const seed = [...info.id].reduce((a, c) => a + c.charCodeAt(0), 0), any = RANDOM[seed % 4];
    const look = { hair: any[0], hairColor: '#4a3226', skin: '#dca67e', outfit: any[1], top: any[2], inner: '#f1e7d3', pants: '#3b4457', shoes: 'white', extra: [], size: 1, eyes: '#5a3d2b', ...info.look };
    const { skin } = look;
    Object.assign(this, { id: info.id, phase: seed % 17 + seed % 7 / 7, seed, state: 'idle', path: [], cheer: 0, speed: 2.1 });
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.chest = new THREE.Group();
    this.group.scale.setScalar(look.size);
    this.group.add(this.body);
    this.body.add(this.chest);

    trousers = look.pants;
    const torso = new Kit().tube(0.056, 0.064, 0.1, skin, 0, 0.475, 0);
    const reach = OUTFIT[look.outfit](torso, look.top, look.inner);
    if (look.extra.includes('badge')) torso.limb([[-0.075, 0.44, 0.07, 0.005], [-0.05, 0.36, 0.148, 0.005], [0, 0.235, 0.155, 0.005], [0.05, 0.36, 0.148, 0.005], [0.075, 0.44, 0.07, 0.005]], '#c8674b').soft(0.06, 0.08, 0.01, WHITE, 0, 0.2, 0.155, 0.006).box(0.04, 0.018, 0.012, '#5f8fc4', 0, 0.215, 0.156);
    if (look.extra.includes('scarf')) torso.ring(0.092, 0.038, '#c8674b', 0, 0.45, 0.006, { r: [1.5, 0, 0], s: [1, 1, 0.95] }).soft(0.07, 0.2, 0.035, '#c8674b', 0.055, 0.34, 0.145, 0.016, { r: [-0.08, 0, 0.1] });
    this.chest.add(torso.mesh());

    this.head = new THREE.Group();
    this.head.position.y = 0.475;
    const head = new Kit().add(headShape(), skin, 0, HEAD, 0).ball(0.026, tint(skin, -0.035, 0.03), 0, HEAD - 0.05, 0.236, { s: [1, 0.85, 0.9] });
    for (const s of [-1, 1]) head.ball(0.05, skin, s * 0.243, HEAD - 0.02, -0.005, { s: [0.5, 1, 0.75] }).ball(0.028, tint(skin, -0.07), s * 0.261, HEAD - 0.02, 0.006, { s: [0.4, 1, 0.75] });
    HAIR[look.hair](head, look.hairColor, look.top);
    for (const e of look.extra) EXTRA[e]?.(head, look.hairColor);
    this.head.add(head.mesh());
    const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: FACE_H });
    this.face = { ctx: canvas.getContext('2d'), texture: new THREE.CanvasTexture(canvas), key: '', style: { skinTone: skin, brow: tint(look.hairColor, -0.03), iris: look.eyes, lashes: look.lashes, freckles: look.freckles } };
    this.face.texture.colorSpace = THREE.SRGBColorSpace;
    this.face.texture.anisotropy = 4;
    const patch = new THREE.Mesh(facePatch(), new THREE.MeshStandardMaterial({ map: this.face.texture, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false }));
    patch.position.y = HEAD;
    patch.userData.flat = true;
    this.head.add(patch);
    this.chest.add(this.head);

    const joint = (parent, x, y, kit) => { const g = new THREE.Group(); g.position.set(x, y, 0); g.add(kit.mesh()); parent.add(g); return g; };
    const bulky = ['hoodie', 'jacket', 'sweater', 'blazer'].includes(look.outfit) ? 0.009 : 0, sleeve = ['stripes', 'dungarees'].includes(look.outfit) ? (x, y) => Math.sin(y * 105) > 0.1 ? look.top : look.inner : look.top;
    this.arms = [-1, 1].map(s => {
      const up = new Kit().loft([[-0.215, 0.03, 0.03], [-0.19, 0.043, 0.043], [-0.1, 0.045, 0.045], [-0.02, 0.05, 0.05], [0.03, 0.042, 0.042], [0.045, 0.018, 0.018]], skin);
      up.loft(reach === 1 ? [[-0.135, 0.056, 0.056], [-0.12, 0.062, 0.062], [-0.03, 0.062, 0.062], [0.03, 0.052, 0.052], [0.052, 0.024, 0.024]] : [[-0.225, 0.04, 0.04], [-0.19, 0.052 + bulky, 0.052 + bulky], [-0.08, 0.056 + bulky, 0.056 + bulky], [0, 0.06 + bulky, 0.06 + bulky], [0.042, 0.046, 0.046], [0.06, 0.02, 0.02]], sleeve);
      const upper = joint(this.chest, s * 0.186, 0.365, up), low = new Kit().loft([[-0.185, 0.028, 0.028], [-0.1, 0.036, 0.036], [0, 0.043, 0.043], [0.025, 0.026, 0.026]], skin);
      if (reach === 2) low.loft([[-0.165, 0.042 + bulky, 0.042 + bulky], [-0.13, 0.044 + bulky, 0.044 + bulky], [-0.04, 0.05 + bulky, 0.05 + bulky], [0.01, 0.05 + bulky, 0.05 + bulky], [0.035, 0.028, 0.028]], sleeve).ring(0.038 + bulky, 0.011, tint(look.top, look.outfit === 'blazer' ? 0.5 : -0.07), 0, -0.162, 0, { r: [1.57, 0, 0] });
      else if (s < 0) low.ring(0.034, 0.01, INK, 0, -0.14, 0, { r: [1.57, 0, 0] }).soft(0.036, 0.018, 0.036, INK, s * 0.034, -0.14, 0, 0.008, { r: [0, 0, 1.57] });
      low.loft([[-0.262, 0.017, 0.024], [-0.245, 0.026, 0.038], [-0.21, 0.027, 0.041], [-0.18, 0.024, 0.029]], skin).pill(0.013, 0.03, skin, s * -0.024, -0.205, 0.03, { r: [-0.4, 0, s * -0.35] });
      return { upper, lower: joint(upper, 0, -0.195, low), side: s };
    });
    const cup = new Kit().tube(0.04, 0.034, 0.09, '#f7f3ea', 0, 0, 0).tube(0.035, 0.035, 0.004, '#5b3826', 0, 0.044, 0).ring(0.024, 0.007, '#f7f3ea', 0.046, 0, 0, { r: [0, 0, 0] });
    this.mug = cup.mesh(); this.mug.position.set(-0.01, -0.235, 0.05); this.mug.rotation.x = 1.75;
    this.phone = new Kit().soft(0.07, 0.13, 0.012, '#2a2a33', 0, 0, 0, 0.006).box(0.06, 0.11, 0.002, '#9fd0ff', 0, 0, 0.0072).mesh(); this.phone.position.set(0, -0.25, 0.045); this.phone.rotation.x = 1.9;
    this.paddle = new Kit().tube(0.075, 0.075, 0.014, '#c8463c', 0, -0.36, 0, { r: [0, 0, 1.57] }).box(0.018, 0.1, 0.026, '#c79a66', 0, -0.265, 0).mesh();
    this.arms[1].lower.add(this.mug, this.paddle);
    this.arms[0].lower.add(this.phone);

    const [upperShoe, sole] = SHOES[look.shoes] ?? SHOES.white;
    this.legs = [-1, 1].map(s => {
      const upper = joint(this.body, s * 0.078, 0, new Kit().loft([[-0.325, 0.036, 0.036], [-0.29, 0.06, 0.062], [-0.15, 0.068, 0.072], [-0.02, 0.078, 0.086], [0.05, 0.06, 0.07]], look.pants));
      const low = new Kit().loft([[-0.265, 0.054, 0.056], [-0.25, 0.057, 0.06], [-0.13, 0.055, 0.06], [0, 0.06, 0.063], [0.03, 0.04, 0.04]], look.pants).ring(0.054, 0.012, tint(look.pants, 0.07), 0, -0.258, 0, { r: [1.57, 0, 0] }).tube(0.036, 0.036, 0.06, WHITE, 0, -0.285, 0);
      low.loft([[0, 0.058, 0.122, 0, 0.034], [0.03, 0.058, 0.12, 0, 0.034], [0.058, 0.05, 0.092, 0, 0.016], [0.085, 0.042, 0.05, 0, -0.012], [0.095, 0.034, 0.036, 0, -0.014]], (x, y, z) => z > 0.105 && y < 0.05 ? tint(upperShoe, 0.06) : upperShoe, 0, -0.355, 0).loft([[0, 0.06, 0.124, 0, 0.034], [0.024, 0.063, 0.128, 0, 0.034], [0.03, 0.06, 0.124, 0, 0.034]], sole, 0, -0.372, 0);
      for (const z of [0.045, 0.07]) low.box(0.05, 0.007, 0.01, sole, 0, z > 0.05 ? -0.309 : -0.299, z, { r: [0.5, 0, 0] });
      return { upper, lower: joint(upper, 0, -0.3, low) };
    });
    this.group.traverse(o => { o.userData.person = info.id; });
    this.express('calm', false, false);
  }

  express(mood, shut, beat) {
    const key = mood + (shut ? 1 : 0) + (beat ? 1 : 0);
    if (key === this.face.key) return;
    this.face.key = key;
    paintFace(this.face.ctx, this.face.style, mood, shut, beat);
    this.face.texture.needsUpdate = true;
  }
  place(spot) {
    this.path = [];
    this.end = spot;
    this.group.position.set(spot.x, 0, spot.z);
    this.group.rotation.y = spot.face;
  }
  walk(points, spot) { this.path = [...points, spot]; this.end = spot; }

  update(dt, t, calm) {
    const { group, path } = this, pos = group.position, T = t + this.phase, live = calm ? 0 : 1, busy = this.state === 'working';
    const turnTo = angle => { const d = angle - group.rotation.y; group.rotation.y += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, dt * 9); };
    if (path.length) {
      const next = path[0], dx = next.x - pos.x, dz = next.z - pos.z, d = Math.hypot(dx, dz), step = this.speed * dt;
      if (d <= step) { pos.set(next.x, 0, next.z); path.shift(); }
      else { pos.x += dx / d * step; pos.z += dz / d * step; turnTo(Math.atan2(dx, dz)); }
    } else if (this.end) turnTo(this.end.face);

    const walking = path.length > 0, spot = this.end ?? {}, pose = walking ? 'walk' : spot.pose ?? 'stand';
    const rate = 4.1 * this.speed / 1.05, w = Math.sin(T * rate), breathe = Math.sin(T * 1.6) * live, slow = Math.sin(T * 0.37) * live;
    // hips height, lean, twist, sway; legs [thigh, knee, apart]; arms [shoulder, elbow, out, in]; head [nod, turn, tilt]
    let hip = 0.672, lean = 0, twist = 0, sway = slow * 0.02, legs = [[0, 0, 0.03], [0, 0, 0.03]], arms = [[0.04, -0.2, 0.12, 0], [0.04, -0.2, 0.12, 0]], look = [breathe * 0.02, slow * 0.4, 0], mood = 'calm', beat = false;
    const talk = Math.sin(T * 0.5) > 0.25;
    if (pose === 'walk') {
      hip += Math.abs(Math.cos(T * rate)) * 0.022 - 0.012; lean = 0.05; twist = w * 0.09; sway = w * 0.03;
      legs = [[-w * 0.58, 0.12 + Math.max(0, Math.cos(T * rate)) * 0.75, 0.01], [w * 0.58, 0.12 + Math.max(0, -Math.cos(T * rate)) * 0.75, 0.01]];
      arms = [[w * 0.5, -0.45, 0.1, 0], [-w * 0.5, -0.45, 0.1, 0]]; look = [0, -twist * 0.6, 0];
    } else if (pose === 'desk') {
      hip = 0.5; legs = [[-1.45, 1.35, 0.1], [-1.5, 1.6, 0.12]];
      if (busy) {
        const mouse = Math.sin(T * 0.31) > 0.55;
        lean = 0.12; mood = 'focus';
        arms = [[-0.8 + Math.sin(T * 13) * 0.03 * live, -0.8 + Math.sin(T * 17) * 0.07 * live, 0.12, 0.32], mouse ? [-0.86, -0.72, 0.3, -0.1 + Math.sin(T * 2.3) * 0.12 * live] : [-0.8 + Math.sin(T * 14 + 2) * 0.03 * live, -0.8 + Math.sin(T * 19 + 1) * 0.07 * live, 0.12, 0.32]];
        look = [0.06 + Math.sin(T * 0.9) * 0.05 * live, Math.sin(T * 0.6) * 0.16 * live, 0];
      } else if (this.state === 'thinking') { lean = 0.06; mood = 'think'; arms = [[-0.72, -1.0, 0.05, 0.75], [-1.0, -1.95, 0.0, 0.42]]; look = [-0.1, 0.18 + slow * 0.2, 0.13]; }
      else if (this.state === 'waiting') { mood = 'ask'; arms = [[-0.75, -0.85, 0.1, 0.35], [-2.75, -0.22 - Math.abs(Math.sin(T * 4)) * 0.3 * live, 0.12 + Math.sin(T * 8) * 0.14 * live, 0]]; look = [-0.16, 0.12, 0.08]; }
      else {      // free: leaning back, looking around or at a phone
        const phone = this.seed % 3 === 0;
        lean = -0.1; twist = slow * 0.25; mood = phone ? 'rest' : 'calm';
        legs = [[-1.42, 1.1, 0.12], [-1.35, 0.95, 0.12]];
        arms = phone ? [[-0.75, -1.5, 0.05, 0.4], [-0.55, -0.9, 0.1, 0.4]] : [[-0.5, -0.95, 0.1, 0.5], [-0.5, -0.95, 0.1, 0.5]];
        look = phone ? [0.28, 0.1, 0] : [0, slow * 0.6, slow * 0.05];
      }
    } else if (pose === 'sofa' || pose === 'bean') {
      hip = spot.sit ?? 0.5; lean = pose === 'bean' ? -0.42 : -0.2;
      legs = pose === 'bean' ? [[-1.35, 0.95, 0.14], [-1.5, 1.25, 0.14]] : [[-1.5, 1.42, 0.08], [-1.62, 1.35, 0.1]];
      const phone = this.seed % 2;
      arms = phone ? [[-0.65, -1.6, 0.04, 0.45], [-0.3, -0.6, 0.35, 0]] : [[-0.35, -0.75, 0.3, 0.2], [-0.55, -0.7, 0.2, 0.4]];
      look = phone ? [0.3, 0.12, 0] : [0.12, slow * 0.7, 0.05]; mood = phone ? 'rest' : talk ? 'talk' : 'calm';
    } else if (pose === 'mug' || pose === 'stool') {
      if (pose === 'stool') { hip = 0.66; legs = [[-1.15, 1.25, 0.1], [-1.2, 1.35, 0.1]]; }
      const sip = ease(Math.sin(T * 0.55) * 3 - 1.9);
      arms = [talk ? [-0.45 + Math.sin(T * 3.1) * 0.22 * live, -1.1 + Math.sin(T * 2.3) * 0.25 * live, 0.18, 0.1] : [0.05, -0.25, 0.12, 0], [-0.55 - sip * 0.65, -1.25 - sip * 0.65, 0.06, 0.12 + sip * 0.3]];
      look = [-sip * 0.12, slow * 0.55, slow * 0.06]; mood = talk && sip < 0.1 ? 'talk' : 'calm';
    } else if (pose === 'play') { lean = 0.08; arms = [[-0.9, -0.62 + Math.sin(T * 9) * 0.1 * live, 0.1, 0.2], [-0.9, -0.62 + Math.sin(T * 13) * 0.12 * live, 0.1, 0.2]]; look = [0.02, Math.sin(T * 2) * 0.06 * live, 0]; sway = Math.sin(T * 1.3) * 0.05 * live; mood = 'focus'; }
    else if (pose === 'pong') {
      const hit = Math.sin((t * 1.6 + (spot.turn ?? 0)) * Math.PI);
      lean = 0.16; hip -= 0.05; legs = [[-0.32, 0.5, 0.14], [-0.2, 0.42, 0.14]];
      arms = [[-0.35, -0.9, 0.3, 0], [-0.75 - hit * 0.45 * live, -0.75, 0.32, hit * 0.7 * live]]; twist = hit * 0.22 * live; look = [0.05, -twist, 0]; mood = hit > 0.6 ? 'joy' : 'calm';
    }
    if (this.cheer > 0 && !walking) {
      this.cheer -= dt; mood = 'joy';
      arms = [[-2.8, -0.35, 0.3, 0], [-2.8, -0.35, 0.3, 0]]; look = [-0.15, 0, 0];
      hip += Math.abs(Math.sin(t * 8)) * 0.1 * live;
    }
    beat = mood === 'talk' && Math.sin(T * 11) > 0;
    const k = Math.min(1, dt * 11), go = (o, a, v) => { o[a] += (v - o[a]) * k; };
    go(this.body.position, 'y', hip);
    go(this.body.position, 'z', spot.back && !walking ? -spot.back : 0);
    go(this.body.rotation, 'z', sway);
    go(this.chest.rotation, 'x', lean + breathe * 0.012);
    go(this.chest.rotation, 'y', twist);
    this.legs.forEach((l, i) => { go(l.upper.rotation, 'x', legs[i][0]); go(l.upper.rotation, 'z', (i ? 1 : -1) * legs[i][2]); go(l.lower.rotation, 'x', legs[i][1]); });
    this.arms.forEach((a, i) => { go(a.upper.rotation, 'x', arms[i][0]); go(a.upper.rotation, 'z', a.side * arms[i][2]); go(a.lower.rotation, 'x', arms[i][1]); go(a.lower.rotation, 'z', a.side * -arms[i][3]); });
    go(this.head.rotation, 'x', look[0] - lean * 0.6);
    go(this.head.rotation, 'y', look[1]);
    go(this.head.rotation, 'z', look[2]);
    const free = !walking && this.cheer <= 0;
    this.mug.visible = free && (pose === 'mug' || pose === 'stool');
    this.paddle.visible = free && pose === 'pong';
    this.phone.visible = free && mood === 'rest';
    this.express(mood, live && (T % 4.1 < 0.13 || T % 9.7 < 0.13), beat);
  }
}
