// 3D models in the Media tab: a small picture for each card, and a view you can turn.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

function stage(renderer) {
  const scene = new THREE.Scene(), key = new THREE.DirectionalLight('#fff3e0', 2.2), camera = new THREE.PerspectiveCamera(32, 1, 0.01, 1000);
  renderer.toneMapping = THREE.NeutralToneMapping;
  scene.environment = new THREE.PMREMGenerator(renderer).fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environmentIntensity = 0.75;
  key.position.set(3, 5, 4);
  scene.add(key);
  return { scene, camera };
}
async function load(url) {
  const model = (await new GLTFLoader().loadAsync(url)).scene, box = new THREE.Box3().setFromObject(model), size = box.getSize(new THREE.Vector3());
  let triangles = 0;
  model.traverse(o => { if (o.isMesh) triangles += (o.geometry.index?.count ?? o.geometry.attributes.position.count) / 3; });
  return { model, triangles: Math.round(triangles), size, middle: box.getCenter(new THREE.Vector3()), radius: Math.max(size.length() / 2, 1e-4) };
}
function frame(camera, { middle, radius }) {
  const far = radius / Math.sin(camera.fov * Math.PI / 360) * (camera.aspect < 1 ? 1 / camera.aspect : 1) * 0.95;
  camera.near = far / 100; camera.far = far * 20;
  camera.position.copy(middle).add(new THREE.Vector3(0.75, 0.5, 1).normalize().multiplyScalar(far));
  camera.lookAt(middle);
  camera.updateProjectionMatrix();
}
function clear(model) {
  model.traverse(o => { if (!o.isMesh) return; o.geometry.dispose(); for (const m of [o.material].flat()) { for (const v of Object.values(m)) if (v?.isTexture) v.dispose(); m.dispose(); } });
}

let small = null, line = Promise.resolve();
/** A picture of a model for its card. One at a time, with one shared renderer. */
export function picture(url) {
  const job = line.then(async () => {
    if (!small) { const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true }); renderer.setSize(420, 300); small = { renderer, ...stage(renderer) }; }
    const got = await load(url), { renderer, scene, camera } = small;
    camera.aspect = 420 / 300;
    frame(camera, got);
    scene.add(got.model);
    renderer.render(scene, camera);
    const image = renderer.domElement.toDataURL('image/png');
    scene.remove(got.model);
    clear(got.model);
    return image;
  });
  line = job.catch(() => {});
  return job;
}

/** Show a model in `box` so it can be turned and zoomed. Gives back a function that closes it. */
export function turn(box, url, tell) {
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }), { scene, camera } = stage(renderer), controls = new OrbitControls(camera, renderer.domElement);
  let open = true, model = null;
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  controls.enableDamping = true;
  controls.autoRotate = !matchMedia('(prefers-reduced-motion: reduce)').matches;
  controls.autoRotateSpeed = 1.2;
  controls.addEventListener('start', () => { controls.autoRotate = false; });
  box.append(renderer.domElement);
  const fit = () => { const w = box.clientWidth, h = box.clientHeight; if (!w || !h) return; renderer.setSize(w, h); camera.aspect = w / h; camera.updateProjectionMatrix(); }, watch = new ResizeObserver(fit);
  watch.observe(box);
  tell('Loading…');
  load(url).then(got => {
    if (!open) return clear(got.model);
    model = got.model;
    fit(); frame(camera, got);
    controls.target.copy(got.middle);
    controls.minDistance = got.radius * 0.05; controls.maxDistance = got.radius * 12;
    scene.add(model);
    const m = n => n >= 1 ? n.toFixed(2) + ' m' : n >= 0.01 ? (n * 100).toFixed(1) + ' cm' : (n * 1000).toFixed(1) + ' mm';
    tell(`${got.triangles.toLocaleString('en')} triangles, ${m(got.size.x)} wide, ${m(got.size.y)} high, ${m(got.size.z)} deep. Drag to turn, scroll to zoom.`);
  }).catch(() => open && tell('This model could not be opened.'));
  (function draw() { if (!open) return; requestAnimationFrame(draw); controls.update(); renderer.render(scene, camera); })();
  return () => { open = false; watch.disconnect(); controls.dispose(); if (model) clear(model); scene.environment.dispose(); renderer.dispose(); renderer.forceContextLoss(); renderer.domElement.remove(); };
}
