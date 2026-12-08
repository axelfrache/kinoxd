// Converts Quaternius "Ultimate Gun Pack" OBJ+MTL models to self-contained .gltf using the project's own three.js.
// Usage (from frontend/): node scripts/convert-guns.mjs node_modules/three "<pack>/OBJ" public/uploads/Weapons/glTF Pistol_2 Revolver_2 Shotgun_1 Shotgun_ShortStock SubmachineGun_2 AssaultRifle2_1 AssaultRifle_5 Accessories/Bipod
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const [threeDir, objDir, outDir, ...names] = process.argv.slice(2);
const imp = p => import(pathToFileURL(path.join(threeDir, p)).href);
const THREE = await imp('build/three.module.js');
const { OBJLoader } = await imp('examples/jsm/loaders/OBJLoader.js');
const { MTLLoader } = await imp('examples/jsm/loaders/MTLLoader.js');
const { GLTFExporter } = await imp('examples/jsm/exporters/GLTFExporter.js');

// GLTFExporter embeds buffers through FileReader, which Node does not provide.
globalThis.FileReader = class {
  readAsDataURL(blob) { blob.arrayBuffer().then(b => { this.result = 'data:application/octet-stream;base64,' + Buffer.from(b).toString('base64'); this.onloadend?.(); }); }
  readAsArrayBuffer(blob) { blob.arrayBuffer().then(b => { this.result = b; this.onloadend?.(); }); }
};

// The pack's MTL/FBX diffuse values are ~3.5x darker (linear) than its own preview render:
// sampled Preview.jpg -> black 0.022 -> 0.076, light metal 0.092 -> 0.342, wood 0.106 -> 0.376.
const BRIGHTEN = 3.5;
// MTLLoader treats Kd as sRGB and linearises it; undo that to get the raw (linear) Kd first.
const brighten = c => { const o = c.clone().convertLinearToSRGB().multiplyScalar(BRIGHTEN); o.r = Math.min(1, o.r); o.g = Math.min(1, o.g); o.b = Math.min(1, o.b); return o; };

for (const name of names) {
  const objPath = path.join(objDir, name + '.obj'), mtlPath = path.join(objDir, name + '.mtl');
  const mats = new MTLLoader().parse(fs.readFileSync(mtlPath, 'utf8'), '');
  mats.preload();
  const obj = new OBJLoader().setMaterials(mats).parse(fs.readFileSync(objPath, 'utf8'));

  // Merge every mesh's geometry info to find the barrel direction along X:
  // the muzzle end is thin, the back end (grip / stock) is tall.
  const box = new THREE.Box3().setFromObject(obj), len = box.max.x - box.min.x;
  let frontH = [Infinity, -Infinity], backH = [Infinity, -Infinity];
  obj.traverse(o => {
    if (!o.isMesh) return;
    const p = o.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      if (x > box.max.x - len * 0.15) frontH = [Math.min(frontH[0], y), Math.max(frontH[1], y)];
      if (x < box.min.x + len * 0.15) backH = [Math.min(backH[0], y), Math.max(backH[1], y)];
    }
  });
  const muzzlePlusX = (frontH[1] - frontH[0]) < (backH[1] - backH[0]);
  // Game convention (Zombie Apocalypse Kit weapons): barrel toward +Z.
  // rotateY(-90°) maps +X -> +Z, rotateY(+90°) maps -X -> +Z.
  const rot = muzzlePlusX ? -Math.PI / 2 : Math.PI / 2;

  const root = new THREE.Group(); root.name = name;
  obj.traverse(o => {
    if (!o.isMesh) return;
    const g = o.geometry.clone(); g.applyMatrix4(o.matrixWorld); g.rotateY(rot);
    const src = Array.isArray(o.material) ? o.material : [o.material];
    // `prepMaterials` makes any material named *light* glow (meant for lamps): rename.
    const toStd = m => new THREE.MeshStandardMaterial({ name: m.name.replace(/light/gi, 'Pale'), color: brighten(m.color), roughness: 0.8, metalness: 0 });
    const mesh = new THREE.Mesh(g, src.length > 1 ? src.map(toStd) : toStd(src[0]));
    mesh.name = o.name; root.add(mesh);
  });

  const json = await new GLTFExporter().parseAsync(root, { binary: false });
  json.asset.generator = 'kinoxd convert-guns (three.js GLTFExporter) from Quaternius Ultimate Gun Pack';
  fs.writeFileSync(path.join(outDir, name.split('/').pop() + '.gltf'), JSON.stringify(json));
  const b = new THREE.Box3().setFromObject(root), s = new THREE.Vector3(); b.getSize(s);
  console.log(`${name.padEnd(22)} muzzle ${muzzlePlusX ? '+X' : '-X'} -> +Z | size ${s.x.toFixed(2)} x ${s.y.toFixed(2)} x ${s.z.toFixed(2)} | ${(fs.statSync(path.join(outDir, name.split('/').pop() + '.gltf')).size / 1024).toFixed(0)} KB`);
}
