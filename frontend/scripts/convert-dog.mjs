// Converts the "Demon Dog" low-poly pack (Unity, FBX) to one self-contained .gltf with the clips the game uses.
// Usage (from frontend/):
//   node scripts/convert-dog.mjs node_modules/three "../DemonDog/_InfinityPBR - Demon Dog" public/uploads/Characters/glTF/DemonDog.gltf [palette]
// palette: one of the pack's Materials/*.png colour palettes (default "Black").
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [threeDir, packDir, outFile, palette = 'Black'] = process.argv.slice(2);
const imp = p => import(pathToFileURL(path.join(threeDir, p)).href);

// FBXLoader asks an image loader for the textures the FBX references; Node has no DOM, so hand it inert images
// (the palette is attached to the exported file below instead).
globalThis.document = { createElementNS: () => ({ addEventListener() {}, removeEventListener() {}, set src(_) {}, style: {} }) };
globalThis.self = globalThis;
// GLTFExporter embeds buffers through FileReader, which Node does not provide.
globalThis.FileReader = class {
  readAsDataURL(blob) { blob.arrayBuffer().then(b => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); this.onloadend?.(); }); }
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(b => { this.result = b; this.onloadend?.(); }); }
};

const THREE = await imp('build/three.module.js');
const { FBXLoader } = await imp('examples/jsm/loaders/FBXLoader.js');
const { GLTFExporter } = await imp('examples/jsm/exporters/GLTFExporter.js');

const load = file => { const b = fs.readFileSync(file); return new FBXLoader().parse(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), ''); };

// game clip name ← pack animation (the names the game's zombie code looks for)
const CLIPS = {
  Idle: 'AttackIdle1', Walk: 'Trot', Run: 'Sprint', Attack: 'Attack1',
  Death: 'DiesLeft', HitReact_Left: 'GotHitLeft', HitReact_Right: 'GotHitRight', Eating: 'SniffsGroundLoop',
};

const model = load(path.join(packDir, 'Model', 'Demon Dog LP.fbx'));
const bones = new Set(); model.traverse(o => { if (o.isBone) bones.add(o.name); });
let skinned = 0; model.traverse(o => { if (o.isSkinnedMesh) skinned++; });
// the hips: first bone whose parent is not a bone
let root = null; model.traverse(o => { if (!root && o.isBone && !o.parent?.isBone) root = o.name; });
console.log(`model: ${skinned} skinned mesh(es), ${bones.size} bones, root bone "${root}"`);

const clips = [];
for (const [name, src] of Object.entries(CLIPS)) {
  const anim = load(path.join(packDir, 'Animations', `DemonDog@${src}.fbx`));
  const clip = anim.animations[0];
  if (!clip) { console.warn('no clip in', src); continue; }
  clip.name = name;
  clip.tracks = clip.tracks.filter(t => {
    const [node, prop] = t.name.split('.');
    if (!bones.has(node)) return false;
    if (prop === 'scale') return false; // constant in this pack
    return true;
  });
  // The pack's keys sit on one shared timeline (Attack1 runs from 58.8 s to 60.3 s), and some tracks keep stray
  // keys from earlier on it. The clip's window starts at the most common first key; cut every track to it.
  const count = new Map();
  for (const t of clip.tracks) { const k = t.times[0].toFixed(3); count.set(k, (count.get(k) ?? 0) + 1); }
  const t0 = +[...count].sort((a, b) => b[1] - a[1])[0][0];
  clip.tracks = clip.tracks.map(t => {
    const n = t.getValueSize(), at0 = t.createInterpolant().evaluate(t0).slice();
    const times = [0], values = [...at0];
    for (let i = 0; i < t.times.length; i++) if (t.times[i] > t0 + 1e-4) { times.push(t.times[i] - t0); values.push(...t.values.slice(i * n, i * n + n)); }
    return new t.constructor(t.name, times, values);
  });
  clip.resetDuration();
  // In place: the game moves the dog itself, so keep the hips' height but not their travel on the ground.
  const hips = clip.tracks.find(t => t.name === `${root}.position`);
  if (hips) {
    const v = hips.values, x0 = v[0], z0 = v[2];
    for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; }
  }
  clip.optimize();
  clips.push(clip);
  console.log(`clip ${name} ← ${src}: ${clip.duration.toFixed(2)} s, ${clip.tracks.length} tracks`);
}

// plain material, the palette is attached after export as-is (glTF images are top-down): flip V to match
model.traverse(o => {
  if (!o.isMesh) return;
  o.material = new THREE.MeshStandardMaterial({ name: 'DemonDog', roughness: 0.9, metalness: 0 });
  const uv = o.geometry.attributes.uv;
  if (uv) { for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i)); uv.needsUpdate = true; }
});

const gltf = await new GLTFExporter().parseAsync(model, { binary: false, animations: clips, onlyVisible: false });
const png = fs.readFileSync(path.join(packDir, 'Materials', palette + '.png'));
gltf.images = [{ mimeType: 'image/png', uri: 'data:image/png;base64,' + png.toString('base64') }];
gltf.samplers = [{ magFilter: 9728, minFilter: 9728 }]; // nearest: palette cells must not bleed
gltf.textures = [{ sampler: 0, source: 0 }];
for (const m of gltf.materials ?? []) m.pbrMetallicRoughness = { ...m.pbrMetallicRoughness, baseColorTexture: { index: 0 } };
fs.writeFileSync(outFile, JSON.stringify(gltf));
console.log(`wrote ${outFile} (${(fs.statSync(outFile).size / 1024).toFixed(0)} KB)`);
