import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
import { makeProcTextures, type ProcTexKey } from './themeTextures';

const loader = new GLTFLoader(), texLoader = new THREE.TextureLoader();
const U = import.meta.env.BASE_URL + 'uploads/', T = U + 'kenney_retro-textures-liminal_1.1/PNG/';
export const INK = 0x0d0f13;

export const MODELS = {
  zBasic: 'Characters/glTF/Zombie_Basic.gltf', zChubby: 'Characters/glTF/Zombie_Chubby.gltf',
  zArm: 'Characters/glTF/Zombie_Arm.gltf', zRib: 'Characters/glTF/Zombie_Ribcage.gltf',
  // Demon Dog (InfinityPBR, free low-poly), converted from FBX with scripts/convert-dog.mjs
  dog: 'Characters/glTF/DemonDog.gltf',
  // Guns: Quaternius Ultimate Gun Pack (CC0), converted from OBJ, barrel toward +Z like the kit models
  pistol: 'Weapons/glTF/Pistol_2.gltf', revolver: 'Weapons/glTF/Revolver_2.gltf',
  shotgun: 'Weapons/glTF/Shotgun_1.gltf', shotgunShort: 'Weapons/glTF/Shotgun_ShortStock.gltf',
  smg: 'Weapons/glTF/SubmachineGun_2.gltf', rifle: 'Weapons/glTF/AssaultRifle2_1.gltf', rifleLong: 'Weapons/glTF/AssaultRifle_5.gltf',
  bipod: 'Weapons/glTF/Bipod.gltf', knife: 'Weapons/glTF/Knife.gltf',
  barrel: 'Environment/glTF/Barrel.gltf', chest: 'Environment/glTF/Chest_Special.gltf',
  pallet: 'Environment/glTF/Pallet.gltf', palletBroken: 'Environment/glTF/Pallet_Broken.gltf',
  blood1: 'Environment/glTF/Blood_1.gltf', blood2: 'Environment/glTF/Blood_2.gltf', blood3: 'Environment/glTF/Blood_3.gltf',
  pipes: 'Environment/glTF/Pipes.gltf', wheels: 'Environment/glTF/Wheels_Stack.gltf', couch: 'Environment/glTF/Couch.gltf',
  trash1: 'Environment/glTF/TrashBag_1.gltf', trash2: 'Environment/glTF/TrashBag_2.gltf', cinder: 'Environment/glTF/CinderBlock.gltf',
  barrierP: 'Environment/glTF/PlasticBarrier.gltf', barrierT: 'Environment/glTF/TrafficBarrier_1.gltf', barrierT2: 'Environment/glTF/TrafficBarrier_2.gltf',
  cone: 'Environment/glTF/TrafficCone_1.gltf', containerR: 'Environment/glTF/Container_Red.gltf', containerG: 'Environment/glTF/Container_Green.gltf',
  street: 'Environment/glTF/Street_Straight.gltf', streetCrack: 'Environment/glTF/Street_Straight_Crack1.gltf', street4: 'Environment/glTF/Street_4Way.gltf',
  streetLight: 'Environment/glTF/StreetLights.gltf', hydrant: 'Environment/glTF/FireHydrant.gltf', waterTower: 'Environment/glTF/WaterTower.gltf',
  sign: 'Environment/glTF/TownSign.gltf', truck: 'Vehicles/glTF/Vehicle_Truck.gltf', pickup: 'Vehicles/glTF/Vehicle_Pickup.gltf',
  sports: 'Vehicles/glTF/Vehicle_Sports_Armored.gltf',
  // exterior decor (night street around the bunker)
  streetTurn: 'Environment/glTF/Street_Turn.gltf', streetCrack2: 'Environment/glTF/Street_Straight_Crack2.gltf',
  trafficLight: 'Environment/glTF/TrafficLight_1.gltf', cone2: 'Environment/glTF/TrafficCone_2.gltf',
  wheel: 'Environment/glTF/Wheel.gltf', crate: 'Environment/glTF/Chest.gltf',
  // Overclock machine, assembled from Quaternius' Sci-Fi Essentials Kit (CC0)
  // wonder weapons: Sci-Fi Essentials Kit guns (barrel toward -X)
  wRay: 'SciFi/Gun_Pistol.gltf', wThunder: 'SciFi/Gun_Rifle.gltf', wTesla: 'SciFi/Gun_Sniper.gltf',
  papCrate: 'SciFi/Prop_Crate.gltf', papChest: 'SciFi/Prop_Chest.gltf', papBarrel: 'SciFi/Prop_Barrel2_Closed.gltf', papTube: 'SciFi/Prop_HealthPack_Tube.gltf',
  // perk machines: "Vending Machine" by J-Toastie (CC-BY, Poly Pizza)
  vending: 'Environment/glTF/VendingMachine.glb',
  // manor furnishings: Quaternius' Fantasy Props MegaKit (CC0), colour maps cut to 512 px
  bookcase: 'Fantasy/Bookcase_2.gltf', tableLarge: 'Fantasy/Table_Large.gltf', chair: 'Fantasy/Chair_1.gltf', bench: 'Fantasy/Bench.gltf',
  bookStand: 'Fantasy/BookStand.gltf', books1: 'Fantasy/Book_Stack_1.gltf', books2: 'Fantasy/Book_Stack_2.gltf', candleStand: 'Fantasy/CandleStick_Stand.gltf',
  candles3: 'Fantasy/CandleStick_Triple.gltf', chandelier: 'Fantasy/Chandelier.gltf', chestWood: 'Fantasy/Chest_Wood.gltf', cabinet: 'Fantasy/Cabinet.gltf',
  bed: 'Fantasy/Bed_Twin1.gltf', nightstand: 'Fantasy/Nightstand_Shelf.gltf', banner1: 'Fantasy/Banner_1.gltf', banner2: 'Fantasy/Banner_2.gltf',
  shield: 'Fantasy/Shield_Wooden.gltf', weaponStand: 'Fantasy/WeaponStand.gltf', wallLantern: 'Fantasy/Lantern_Wall.gltf', vase1: 'Fantasy/Vase_2.gltf',
  vase2: 'Fantasy/Vase_4.gltf', vaseBroken: 'Fantasy/Vase_Rubble_Medium.gltf', cauldron: 'Fantasy/Cauldron.gltf', pot: 'Fantasy/Pot_1_Lid.gltf',
  barrelApples: 'Fantasy/Barrel_Apples.gltf', crateCarrots: 'Fantasy/FarmCrate_Carrot.gltf', shelfBottles: 'Fantasy/Shelf_Small_Bottles.gltf', shelfArch: 'Fantasy/Shelf_Arch.gltf',
  workbench: 'Fantasy/Workbench.gltf', stool: 'Fantasy/Stool.gltf', bucket: 'Fantasy/Bucket_Wooden_1.gltf', bookRow1: 'Fantasy/BookGroup_Medium_1.gltf', bookRow2: 'Fantasy/BookGroup_Medium_2.gltf', bookRow3: 'Fantasy/BookGroup_Medium_3.gltf', cage: 'Fantasy/Cage_Small.gltf',
  potion: 'Fantasy/Potion_1.gltf', plate: 'Fantasy/Table_Plate.gltf', mug: 'Fantasy/Mug.gltf',
  // KayKit Halloween Bits by Kay Lousberg (CC0)
  skull: 'Halloween/skull.gltf', skullCandle: 'Halloween/skull_candle.gltf', candlesMelted: 'Halloween/candle_triple.gltf', coffin: 'Halloween/coffin_decorated.gltf',
  jackOLantern: 'Halloween/pumpkin_orange_jackolantern.gltf', ribcage: 'Halloween/ribcage.gltf', bone: 'Halloween/bone_A.gltf', deadTree: 'Halloween/tree_dead_large.gltf',
  plaqueCandles: 'Halloween/plaque_candles.gltf',
  // Kenney Graveyard Kit and Furniture Kit (CC0)
  crypt: 'Graveyard/crypt.glb', coffinOld: 'Graveyard/coffin-old.glb', shovel: 'Graveyard/shovel-dirt.glb', fireBasket: 'Graveyard/fire-basket.glb',
  urn: 'Graveyard/urn-round.glb', rocks: 'Graveyard/rocks-tall.glb', pine: 'Graveyard/pine-crooked.glb', benchOld: 'Graveyard/bench-damaged.glb',
  obelisk: 'Graveyard/pillar-obelisk.glb',
  rug: 'Furniture/rugRectangle.glb', rugRound: 'Furniture/rugRound.glb',
  truckA: 'Vehicles/glTF/Vehicle_Truck_Armored.gltf', pickupA: 'Vehicles/glTF/Vehicle_Pickup_Armored.gltf', sportsCar: 'Vehicles/glTF/Vehicle_Sports.gltf',
} as const;
const TEXTURES = {
  wallA: 'wall_yellow_pattern_panel_damaged', wallA2: 'wall_yellow_pattern_panel', wallB: 'wall_blue_stripes_panel_damaged',
  wallOut: 'wall_concrete_dirt', floorA: 'carpet_green_detail', floorB: 'metal_structure_bolts',
  ceil: 'ceiling_medium', ceilLight: 'ceiling_medium_light_on', door: 'door_emergency_exit_boarded',
} as const;

export type ModelKey = keyof typeof MODELS;
/** Colour multiplied into a model's materials once loaded. */
const TINTS: Partial<Record<ModelKey, number>> = { rug: 0xa8343a, rugRound: 0xa8343a, pine: 0x5a6656 };
/** Models whose pivot is off to one side (banners hang from a corner, rugs start at one): props centre them on their spot. */
export const RECENTER: ReadonlySet<ModelKey> = new Set<ModelKey>(['banner1', 'banner2', 'rug', 'rugRound']);
/** Textures from the Kenney pack, plus the ones drawn at load time (themeTextures.ts). */
export type TexKey = keyof typeof TEXTURES | ProcTexKey;
export interface LoadedModel { scene: THREE.Object3D; clips: THREE.AnimationClip[]; skinned: boolean }

export const A: { models: Partial<Record<ModelKey, LoadedModel>>; tex: Record<TexKey, THREE.Texture>; sky: THREE.Texture | null } = {
  models: {}, tex: {} as Record<TexKey, THREE.Texture>, sky: null,
};
/** Night sky panorama (Kenney Skyboxes, CC0), equirectangular 2:1. */
const SKY = U + 'Sky/skybox-night.jpg';

const outlineMats = new Map<number, THREE.MeshBasicMaterial>();
function outlineMat(th: number) {
  const cached = outlineMats.get(th);
  if (cached) return cached;
  const m = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
  m.onBeforeCompile = s => {
    s.vertexShader = s.vertexShader
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n#ifndef USE_SKINNING\n vec3 objectNormal = vec3(normal);\n#endif\n transformed += normalize(objectNormal) * ${th.toFixed(4)};`);
  };
  m.customProgramCacheKey = () => 'ol' + th;
  outlineMats.set(th, m); return m;
}

// Inverted-hull outlines that follow skinning.
export function addOutline(root: THREE.Object3D, th = 0.02) {
  const meshes: THREE.Mesh[] = [];
  root.traverse(o => { if ((o as THREE.Mesh).isMesh && !o.userData.outline) meshes.push(o as THREE.Mesh); });
  for (const m of meshes) {
    let o: THREE.Mesh;
    if ((m as THREE.SkinnedMesh).isSkinnedMesh) {
      const sm = m as THREE.SkinnedMesh, so = new THREE.SkinnedMesh(sm.geometry, outlineMat(th));
      so.bind(sm.skeleton, sm.bindMatrix); o = so;
    } else o = new THREE.Mesh(m.geometry, outlineMat(th));
    o.userData.outline = true; o.frustumCulled = false;
    o.position.copy(m.position); o.quaternion.copy(m.quaternion); o.scale.copy(m.scale);
    m.parent!.add(o);
  }
  return root;
}

function prepMaterials(root: THREE.Object3D) {
  root.traverse(obj => {
    const o = obj as THREE.Mesh;
    if (!o.isMesh) return;
    const src = o.material as THREE.MeshStandardMaterial;
    const map = src.map; if (map) { map.magFilter = THREE.NearestFilter; map.colorSpace = THREE.SRGBColorSpace; }
    const emissive = src.emissive && src.emissive.getHex() ? src.emissive.clone() : null;
    const mat = new THREE.MeshLambertMaterial({ map, color: src.color, emissive: emissive || 0x000000, emissiveMap: src.emissiveMap || null, transparent: src.transparent, alphaTest: src.alphaTest });
    if (/light/i.test(src.name)) { mat.emissive.set(0xffe0a0); mat.emissiveIntensity = 1.5; }
    o.material = mat;
  });
}

export async function loadAll(onProgress?: (p: number) => void) {
  const keys = Object.keys(MODELS) as ModelKey[], tkeys = Object.keys(TEXTURES) as (keyof typeof TEXTURES)[], total = keys.length + tkeys.length + 1;
  let done = 0; const tick = () => onProgress && onProgress(++done / total);
  Object.assign(A.tex, makeProcTextures());
  await Promise.all([
    ...keys.map(k => loader.loadAsync(U + MODELS[k]).then(g => {
      prepMaterials(g.scene);
      const tint = TINTS[k];
      if (tint) g.scene.traverse(o => { const m = (o as THREE.Mesh).material as THREE.MeshLambertMaterial | undefined; if ((o as THREE.Mesh).isMesh && m) m.color.multiply(new THREE.Color(tint)); });
      const skinned = !!g.animations.length;
      if (!/^(blood|street)/.test(k)) addOutline(g.scene, k.startsWith('z') || k === 'dog' ? 0.012 : k === 'vending' ? 0.00035 : 0.018); // the vending meshes are scaled ×80 in the file
      A.models[k] = { scene: g.scene, clips: g.animations, skinned };
      tick();
    }).catch(e => { console.warn('model failed', k, e); tick(); })),
    ...tkeys.map(k => texLoader.loadAsync(T + TEXTURES[k] + '.png').then(t => {
      t.magFilter = THREE.NearestFilter; t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
      A.tex[k] = t; tick();
    })),
    texLoader.loadAsync(SKY).then(t => { t.colorSpace = THREE.SRGBColorSpace; A.sky = t; tick(); })
      .catch(e => { console.warn('sky failed', e); tick(); }),
  ]);
  return A;
}

export function instance(key: ModelKey): THREE.Object3D {
  const m = A.models[key]; if (!m) return new THREE.Group();
  return m.skinned ? SkeletonUtils.clone(m.scene) : m.scene.clone();
}

// ---------- Player characters (co-op avatars), loaded only when a multiplayer game starts ----------
export const CHARACTERS = ['Shaun', 'Lis', 'Matt', 'Sam'] as const;
let charsP: Promise<LoadedModel[]> | null = null;
export function loadCharacters() {
  return charsP ??= Promise.all(CHARACTERS.map(n => loader.loadAsync(U + `Characters/glTF/Characters_${n}.gltf`).then(g => {
    prepMaterials(g.scene); addOutline(g.scene, 0.012);
    return { scene: g.scene, clips: g.animations, skinned: true };
  })));
}
export const cloneSkinned = (o: THREE.Object3D) => SkeletonUtils.clone(o);
