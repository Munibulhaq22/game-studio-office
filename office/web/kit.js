// Builds many small coloured shapes into one mesh, so a busy office stays fast.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.68 });
const object = new THREE.Object3D(), color = new THREE.Color();

/** Smooth values between rows of numbers, so a few hand-set rings make a soft shape. */
function smooth(rows, steps) {
  const out = [], at = i => rows[Math.max(0, Math.min(rows.length - 1, i))];
  for (let i = 0; i < rows.length - 1; i++) for (let s = 0; s < steps; s++) {
    const t = s / steps, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    out.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t ** 3)));
  }
  return [...out, rows.at(-1)];
}
function skin(rings, around) {      // rings of points -> closed smooth surface
  const points = rings.flat(), index = [], n = rings.length;
  for (let r = 0; r < n - 1; r++) for (let i = 0; i < around; i++) {
    const a = r * around + i, b = r * around + (i + 1) % around, c = a + around, d = b + around;
    index.push(a, c, b, b, c, d);
  }
  for (const [ring, flip] of [[0, false], [n - 1, true]]) {
    const middle = rings[ring].reduce((m, p) => m.add(p), new THREE.Vector3()).divideScalar(around), at = points.push(middle) - 1;
    for (let i = 0; i < around; i++) { const a = ring * around + i, b = ring * around + (i + 1) % around; index.push(...(flip ? [at, b, a] : [at, a, b])); }
  }
  const g = new THREE.BufferGeometry().setFromPoints(points);
  g.setIndex(index);
  g.computeVertexNormals();
  g.userData.squares = (n - 1) * around;      // patterns colour whole squares, not half ones
  return g;
}
/** An upright soft shape from rings [y, half width, half depth, x, z]. */
export function loft(rows, around = 24, square = 1, steps = 4) {
  const s = (v, p) => Math.sign(v) * Math.abs(v) ** p;
  return skin(smooth(rows.map(r => [r[0], r[1], r[2], r[3] ?? 0, r[4] ?? 0]), steps).map(([y, w, d, x, z]) =>
    Array.from({ length: around }, (_, i) => { const a = i / around * Math.PI * 2; return new THREE.Vector3(x - s(Math.sin(a), square) * w, y, z + s(Math.cos(a), square) * d); })), around);
}
/** A bent tube through points [x, y, z, radius]. */
export function limb(points, around = 12) {
  const rows = smooth(points, 5), rings = [];
  for (let i = 0; i < rows.length; i++) {
    const a = rows[Math.max(0, i - 1)], b = rows[Math.min(rows.length - 1, i + 1)], along = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const side = new THREE.Vector3(0, 0, 1).addScaledVector(along, -along.z);
    if (side.lengthSq() < 0.02) side.set(1, 0, 0).addScaledVector(along, -along.x);
    side.normalize();
    const up = new THREE.Vector3().crossVectors(along, side), [x, y, z, r] = rows[i];
    rings.push(Array.from({ length: around }, (_, k) => { const t = k / around * Math.PI * 2; return new THREE.Vector3(x, y, z).addScaledVector(side, Math.cos(t) * r).addScaledVector(up, -Math.sin(t) * r); }));
  }
  return skin(rings, around);
}

export class Kit {
  parts = [];
  /** `hex` is a colour, or a function (x, y, z) => colour for patterns. */
  add(geometry, hex, x = 0, y = 0, z = 0, { r = [0, 0, 0], s = 1 } = {}) {
    const squares = geometry.userData.squares ?? 0, g = geometry.index ? geometry.toNonIndexed() : geometry;
    const at = g.attributes.position, n = at.count, colors = new Float32Array(n * 3);
    if (typeof hex === 'function') {
      for (let i = 0, step; i < n; i += step) {
        step = i < squares * 6 ? 6 : 3;
        const mid = [0, 0, 0];
        for (let v = 0; v < step; v++) for (let k = 0; k < 3; k++) mid[k] += at.getComponent(i + v, k) / step;
        color.set(hex(...mid));
        for (let v = 0; v < step; v++) color.toArray(colors, (i + v) * 3);
      }
    } else { color.set(hex); for (let i = 0; i < n; i++) color.toArray(colors, i * 3); }
    object.position.set(x, y, z);
    object.rotation.set(...r);
    if (Array.isArray(s)) object.scale.set(...s); else object.scale.setScalar(s);
    object.updateMatrix();
    g.applyMatrix4(object.matrix);
    for (const name of Object.keys(g.attributes)) if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    this.parts.push(g);
    return this;
  }
  box(w, h, d, c, x, y, z, o) { return this.add(new THREE.BoxGeometry(w, h, d), c, x, y, z, o); }
  soft(w, h, d, c, x, y, z, radius = 0.06, o) { return this.add(new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2.01, h / 2.01, d / 2.01)), c, x, y, z, o); }
  tube(top, bottom, h, c, x, y, z, o) { return this.add(new THREE.CylinderGeometry(top, bottom, h, Math.max(top, bottom) > 1 ? 72 : 24), c, x, y, z, o); }
  ball(radius, c, x, y, z, o) { return this.add(new THREE.SphereGeometry(radius, 20, 14), c, x, y, z, o); }
  pill(radius, length, c, x, y, z, o) { return this.add(new THREE.CapsuleGeometry(radius, length, 5, 14), c, x, y, z, o); }
  ring(radius, thick, c, x, y, z, o, arc = Math.PI * 2) { return this.add(new THREE.TorusGeometry(radius, thick, 8, 28, arc), c, x, y, z, o); }
  loft(rows, c, x, y, z, o, square) { return this.add(loft(rows, 24, square), c, x, y, z, o); }
  limb(points, c, x, y, z, o) { return this.add(limb(points), c, x, y, z, o); }
  mesh({ cast = true, material = paint } = {}) {
    const m = new THREE.Mesh(mergeGeometries(this.parts), material);
    m.castShadow = cast;
    m.receiveShadow = true;
    this.parts.forEach(p => p.dispose());
    return m;
  }
}
