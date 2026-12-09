import * as THREE from 'three';
import { outlined } from './world';
import { instance, type ModelKey } from './assets';
import { gripHand, foreHand, forearm, SKIN, SLEEVE } from './hands';

export type WonderKind = 'ray' | 'thunder' | 'tesla';
export interface WeaponDef {
  id: string; name: string; papName: string; model?: ModelKey; wonder?: WonderKind;
  dmg: number; head: number; rpm: number; auto: boolean; mag: number; reserve: number; reload: number;
  spread: number; pellets: number; range: number; kick: number;
  /** [vertical rad, horizontal rad, horizontal bias] */
  recoil: [number, number, number];
  cost?: number; ammo?: number; len: number; sound: string; tint?: number;
  splash?: number; splashDmg?: number; bolt?: number; chain?: number;
  pap?: number; aat?: boolean;
  /** Extra zombies a bullet goes through after the first one (hitscan weapons). */
  penetration?: number;
  /** Extra part mounted on the model (e.g. a bipod to tell the LMG apart from the assault rifle). */
  accessory?: 'bipod';
}

export const WEAPONS: Record<string, WeaponDef> = {
  pistol:  { id: 'pistol',  name: 'VEX-9',        papName: 'FANG',          model: 'pistol',  dmg: 42,  head: 2.5, rpm: 400, auto: false, mag: 8,   reserve: 80,  reload: 1.5, spread: 0.012, pellets: 1, range: 60, kick: 0.05,  recoil: [0.014, 0.004, 0],      cost: 0,    ammo: 0,   len: 0.21, penetration: 1, sound: 'pistol' },
  shotgun: { id: 'shotgun', name: 'SAWBACK 12',   papName: 'HELLMOUTH',   model: 'shotgun', dmg: 38,  head: 1.6, rpm: 75,  auto: false, mag: 6,   reserve: 42,  reload: 2.6, spread: 0.07,  pellets: 8, range: 18, kick: 0.16,  recoil: [0.055, 0.012, 0],      cost: 500,  ammo: 250, len: 0.7,  penetration: 0, sound: 'shotgun' },
  smg:     { id: 'smg',     name: 'KESTREL',      papName: 'HORNET',           model: 'smg',     dmg: 48,  head: 2.0, rpm: 780, auto: true,  mag: 32,  reserve: 192, reload: 2.0, spread: 0.03,  pellets: 1, range: 40, kick: 0.035, recoil: [0.007, 0.007, -0.001], cost: 1000, ammo: 500, len: 0.5,  penetration: 1, sound: 'smg' },
  ar:      { id: 'ar',      name: 'RAVAGER',      papName: 'ROYAL RAVAGER',   model: 'rifle',   dmg: 95,  head: 2.2, rpm: 600, auto: true,  mag: 30,  reserve: 210, reload: 2.4, spread: 0.018, pellets: 1, range: 80, kick: 0.05,  recoil: [0.011, 0.004, 0.0018], cost: 1400, ammo: 700, len: 0.75, penetration: 2, sound: 'ar' },
  lmg:     { id: 'lmg',     name: 'MASTODON',     papName: 'COLOSSUS',          model: 'rifleLong', accessory: 'bipod', dmg: 130, head: 2.0, rpm: 650, auto: true,  mag: 100, reserve: 400, reload: 4.2, spread: 0.028, pellets: 1, range: 80, kick: 0.06,  recoil: [0.013, 0.007, 0.002],  cost: 0,    ammo: 0,   len: 0.85, penetration: 3, sound: 'ar' },
  magnum:  { id: 'magnum',  name: 'RAM .50',      papName: 'JUDGMENT',         model: 'revolver', dmg: 320, head: 3.0, rpm: 200, auto: false, mag: 6,   reserve: 48,  reload: 2.2, spread: 0.008, pellets: 1, range: 80, kick: 0.2,   recoil: [0.07, 0.012, 0],       cost: 0,    ammo: 0,   len: 0.28, penetration: 3, sound: 'shotgun' },
  breacher:{ id: 'breacher',name: 'RIPPER',       papName: 'SHREDDER',     model: 'shotgunShort', dmg: 70,  head: 1.6, rpm: 220, auto: true,  mag: 12,  reserve: 72,  reload: 3.0, spread: 0.06,  pellets: 8, range: 20, kick: 0.12,  recoil: [0.04, 0.014, 0],       cost: 0,    ammo: 0,   len: 0.75, penetration: 1, sound: 'shotgun' },
  raygun:  { id: 'raygun',  name: 'PLASMA CASTER', papName: 'PLASMA OVERLORD', model: 'wRay', wonder: 'ray',     dmg: 1000, head: 1.5, rpm: 180, auto: false, mag: 20, reserve: 160, reload: 2.8, spread: 0, pellets: 1, range: 80, kick: 0.08, recoil: [0.02, 0.004, 0], splash: 2.2, splashDmg: 400, bolt: 0x5dff6a, len: 0.27, sound: 'ray' },
  thunder: { id: 'thunder', name: 'GALE CANNON', papName: 'TEMPEST', model: 'wThunder', wonder: 'thunder', dmg: 0, head: 1, rpm: 60, auto: false, mag: 2, reserve: 12, reload: 3.6, spread: 0, pellets: 1, range: 13, kick: 0.3, recoil: [0.13, 0.02, 0], bolt: 0x9fe6ff, len: 0.62, sound: 'thunder' },
  wunder:  { id: 'wunder',  name: 'ARC COIL', papName: 'STORM COIL', model: 'wTesla', wonder: 'tesla', dmg: 0, head: 1, rpm: 70, auto: false, mag: 3, reserve: 9, reload: 3.8, spread: 0, pellets: 1, range: 40, kick: 0.15, recoil: [0.06, 0.01, 0], chain: 10, bolt: 0x7fd4ff, len: 0.7, sound: 'tesla' },
};
export const BOX_POOL = ['shotgun', 'smg', 'ar', 'lmg', 'magnum', 'breacher', 'raygun', 'thunder', 'wunder'];
export const BOX_WEIGHT: Record<string, number> = { raygun: 0.7, thunder: 0.3, wunder: 0.3 };

export const PAP_COST = [5000, 7500, 10000];
const PAP_TINT = [0, 0x9a4dff, 0xff3fc8, 0xffc43a];
const ROMAN = ['', 'I', 'II', 'III'];
export function papDef(base: WeaponDef, lvl: number): WeaponDef {
  const d: WeaponDef = { ...base, pap: lvl, name: base.papName + ' ' + ROMAN[lvl], tint: PAP_TINT[lvl], aat: lvl >= 3 };
  d.dmg = base.dmg * [1, 2, 3, 4.5][lvl];
  d.mag = Math.round(base.mag * (lvl >= 1 ? 1.5 : 1));
  d.reserve = base.reserve * 2;
  d.rpm = base.rpm * (lvl >= 2 ? 1.15 : 1);
  if (base.wonder === 'ray') { d.splashDmg = base.splashDmg! * [1, 2.5, 4, 6][lvl]; d.bolt = [0, 0xff3b5c, 0xff3bd0, 0xffd24a][lvl]; }
  if (base.wonder === 'thunder') { d.range = base.range + lvl * 2; d.mag = 2 + lvl; }
  if (base.wonder === 'tesla') { d.chain = 10 + lvl * 6; d.mag = 3 + lvl; d.bolt = [0, 0xc58aff, 0xff7ad9, 0xffe07a][lvl]; }
  return d;
}

const mat = (c: number) => new THREE.MeshLambertMaterial({ color: c });

/**
 * Where the hands hold each model, measured on its side silhouette (scratch renders of the glTF):
 * f = fraction of the length from the muzzle, v = fraction of the height from the top.
 * grip: [f, v, tilt of the grip axis in rad (negative = top leans toward the muzzle)]
 * fore: [f, v, handguard height as a fraction of the model height] — absent for one-handed weapons.
 * magGrip: support hand closed around the magazine instead ([f, v, tilt]), for guns without a handguard.
 */
type GripSpec = { grip: [number, number, number]; fore?: [number, number, number]; magGrip?: [number, number, number] };
const GRIPS: Partial<Record<ModelKey, GripSpec>> = {
  pistol:       { grip: [0.82, 0.5, -0.3] },
  revolver:     { grip: [0.85, 0.6, -0.55] },
  smg:          { grip: [0.55, 0.6, -0.35], magGrip: [0.34, 0.56, -0.05] },
  rifle:        { grip: [0.69, 0.55, -0.45], fore: [0.33, 0.31, 0.13] },
  rifleLong:    { grip: [0.705, 0.5, -0.45], fore: [0.32, 0.24, 0.12] },
  shotgun:      { grip: [0.73, 0.55, -0.8], fore: [0.3, 0.4, 0.15] },
  shotgunShort: { grip: [0.88, 0.6, -0.6], fore: [0.22, 0.38, 0.15] },
  // wonder weapons (Sci-Fi Essentials Kit)
  wRay:         { grip: [0.86, 0.6, -0.45] },
  wThunder:     { grip: [0.64, 0.72, -0.5], fore: [0.3, 0.42, 0.45] },
  wTesla:       { grip: [0.6, 0.78, -0.3], fore: [0.33, 0.4, 0.25] },
};
/** Yaw that turns a model barrel toward -Z: a half turn for the kit guns built toward +Z, a quarter for the Sci-Fi kit (built toward -X). */
const MODEL_YAW: Partial<Record<ModelKey, number>> = { wRay: -Math.PI / 2, wThunder: -Math.PI / 2, wTesla: -Math.PI / 2 };
/** Fallback grip for a model without measured anchors. */
const DEFAULT_GRIP: GripSpec = { grip: [0.85, 0.75, -0.3], fore: [0.45, 0.7, 0.2] };

/** Colour of a wonder weapon's energy parts: its bolt colour, or the Overclock tint when the bolt keeps its colour. */
const energyColor = (def: WeaponDef) => (def.wonder === 'thunder' && def.tint ? def.tint : def.bolt!);

/**
 * What makes each wonder weapon read as one on top of its kit gun: a plasma tube, a gale turbine, arc coils.
 * Placed from the gun's box (barrel toward -Z, back end at z=0); the energy parts glow in the weapon's colour.
 */
function wonderExtras(def: WeaponDef, gb: THREE.Box3) {
  const g = new THREE.Group(), ec = energyColor(def);
  const L = gb.max.z - gb.min.z, H = gb.max.y - gb.min.y;
  const at = (f: number, v: number) => new THREE.Vector3(0, gb.max.y - v * H, gb.min.z + f * L);
  const glowM = new THREE.MeshBasicMaterial({ color: ec });
  const metal = mat(0x6d737b), copper = mat(0xb87333);
  const P = (geo: THREE.BufferGeometry, m: THREE.Material, p: THREE.Vector3, rx = 0) => { const o = outlined(geo, m); o.position.copy(p); o.rotation.x = rx; g.add(o); return o; };
  const C = (r1: number, r2: number, h: number, seg = 10) => new THREE.CylinderGeometry(r1, r2, h, seg);
  const H2 = Math.PI / 2;
  if (def.wonder === 'ray') {
    P(C(H * 0.07, H * 0.07, L * 0.5, 8), glowM, at(0.33, -0.02), H2);                       // plasma tube along the slide
    for (const f of [0.14, 0.3, 0.46]) P(C(H * 0.11, H * 0.11, L * 0.035), metal, at(f, -0.02), H2);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(H * 0.13, H * 0.03, 6, 14), glowM); // emitter ring at the muzzle
    ring.position.copy(at(0.0, 0.2)); g.add(ring);
  } else if (def.wonder === 'thunder') {
    const m = at(0.0, 0.42);                                                                  // gale turbine over the muzzle
    P(C(H * 0.42, H * 0.36, L * 0.14, 12), metal, m.clone().setZ(m.z + L * 0.04), H2);
    P(C(H * 0.3, H * 0.3, L * 0.145, 12), glowM, m.clone().setZ(m.z + L * 0.04), H2);
    P(C(H * 0.1, H * 0.1, L * 0.15, 8), mat(0x2b2f36), m.clone().setZ(m.z + L * 0.04), H2);
    for (const f of [0.14, 0.2]) { const r = new THREE.Mesh(new THREE.TorusGeometry(H * 0.4, H * 0.035, 6, 16), glowM); r.position.copy(at(f, 0.42)); g.add(r); }
    for (const f of [0.18, 0.26, 0.34]) P(new THREE.BoxGeometry(H * 0.5, H * 0.04, L * 0.035), glowM, at(f, -0.01)); // vents on top
  } else {
    for (const f of [0.3, 0.45]) {                                                            // arc coils with crackling bulbs
      P(C(H * 0.12, H * 0.14, H * 0.32, 8), copper, at(f, 0.1));                         // standing on the handguard (top at v ≈ 0.26)
      P(new THREE.IcosahedronGeometry(H * 0.2, 0), glowM, at(f, -0.16));
    }
    for (const f of [0.04, 0.09, 0.14]) P(C(H * 0.2, H * 0.2, L * 0.02, 10), copper, at(f, 0.39), H2); // coils round the barrel
  }
  return g;
}

// Deployed bipod under the front of the barrel (model space: barrel toward -Z, back end at z=0).
function mountBipod(wrap: THREE.Group) {
  const b = new THREE.Box3().setFromObject(wrap), L = b.max.z - b.min.z, h = b.max.y - b.min.y;
  const bp = instance('bipod');
  const bb = new THREE.Box3().setFromObject(bp), s = new THREE.Vector3(); bb.getSize(s);
  bp.scale.multiplyScalar(h * 0.75 / s.y);
  bb.setFromObject(bp);
  const c = new THREE.Vector3(); bb.getCenter(c);
  // top of the bipod just under the barrel, near the muzzle
  bp.position.set(-c.x, b.max.y - h * 0.3 - bb.max.y, b.min.z + L * 0.18 - c.z);
  wrap.add(bp);
}

// Weapon model oriented barrel → -Z, back end at z=0.
export function gunModel(def: WeaponDef) {
  const wrap = new THREE.Group();
  const gun = instance(def.model!); gun.rotation.y = MODEL_YAW[def.model!] ?? Math.PI; wrap.add(gun);
  let b = new THREE.Box3().setFromObject(wrap);
  const s = new THREE.Vector3(); b.getSize(s);
  gun.scale.multiplyScalar(def.len / s.z);
  b = new THREE.Box3().setFromObject(wrap);
  const c = new THREE.Vector3(); b.getCenter(c);
  gun.position.set(-c.x, -c.y, -b.max.z);
  const gunBox = new THREE.Box3().setFromObject(wrap);
  wrap.userData.gunBox = gunBox; // before accessories: grip anchors are relative to the gun itself
  if (def.accessory === 'bipod') mountBipod(wrap);
  if (def.wonder) {
    wrap.add(wonderExtras(def, gunBox));
    // the kit's lights (emissive map) glow in the weapon's colour too
    const ec = energyColor(def);
    gun.traverse(obj => {
      const o = obj as THREE.Mesh, m = o.material as THREE.MeshLambertMaterial | undefined;
      if (o.isMesh && !o.userData.outline && m?.emissiveMap) { const nm = m.clone(); nm.emissive = new THREE.Color(ec); nm.emissiveIntensity = 1.5; o.material = nm; }
    });
  }
  if (def.tint && !def.wonder) wrap.traverse(obj => {
    const o = obj as THREE.Mesh;
    const m = o.material as THREE.MeshLambertMaterial | undefined;
    if (o.isMesh && !o.userData.outline && m && m.emissive) {
      const nm = m.clone(); nm.emissive = new THREE.Color(def.tint); nm.emissiveIntensity = def.pap ? 0.3 : 0.25; o.material = nm;
    }
  });
  wrap.userData.box = new THREE.Box3().setFromObject(wrap);
  return wrap;
}

/** Uniform scale applied to the first-person model. */
export const viewScale = (_def: WeaponDef) => 1;

/** Distance of the back of the weapon in front of the eye when aiming down sights. */
export const ADS_Z = -0.24;
/** Handguns are held at arm's length, so further from the eye than long guns. */
export const viewHip = (def: WeaponDef) => oneHanded(def) ? new THREE.Vector3(0.15, -0.13, -0.36) : new THREE.Vector3(0.17, -0.15, -0.3);
export const viewAdsZ = (def: WeaponDef) => oneHanded(def) ? -0.3 : ADS_Z;
/** Angle (rad) between the crosshair and the top of the muzzle when aiming. */
export const ADS_CLEARANCE = 0.015;

/**
 * Viewmodel position when aiming down sights, computed from the weapon's bounding box
 * (model space: barrel toward -Z, back end at z=0).
 * The top of the muzzle is placed just below the screen centre; because the model's top is
 * flat and every other point is closer to the eye, the whole weapon stays below the line of
 * sight instead of covering the target.
 */
export function adsOffset(box: THREE.Box3, scale: number, z = ADS_Z, clearance = ADS_CLEARANCE) {
  const muzzleDepth = -(z + scale * box.min.z);
  const y = -scale * box.max.y - Math.tan(clearance) * muzzleDepth;
  return new THREE.Vector3(0, y, z);
}

// Elbows, off-screen behind the bottom corners (viewmodel space).
// The left elbow sits well out to the left so the forearm crosses toward the bottom-left corner instead of hanging straight down.
const R_ELBOW = new THREE.Vector3(0.14, -0.32, 0.32), L_ELBOW = new THREE.Vector3(-0.38, -0.34, 0.12);

const gripSpec = (def: WeaponDef): GripSpec => GRIPS[def.model!] ?? DEFAULT_GRIP;
/** Point of a gun model's box given as fractions: f of the length from the muzzle, v of the height from the top. */
const boxPoint = (gb: THREE.Box3, f: number, v: number) =>
  new THREE.Vector3((gb.min.x + gb.max.x) / 2, gb.max.y - v * (gb.max.y - gb.min.y), gb.min.z + f * (gb.max.z - gb.min.z));

/** One-handed weapons: held further out in first person, a single hand on the grip. */
export const oneHanded = (def: WeaponDef) => ['pistol', 'magnum', 'raygun'].includes(def.id);

/**
 * A weapon model for another player's avatar: the same model as in first person, scaled to a
 * 1.8 m body, with the grip at the origin (barrel toward -Z, top toward +Y, like the camera).
 * The avatar aims it along the player's view each frame.
 */
export function heldModel(def: WeaponDef) {
  const gun = gunModel(def), gb = (gun.userData.gunBox as THREE.Box3 | undefined) ?? (gun.userData.box as THREE.Box3);
  const [gf, gv] = gripSpec(def).grip;
  gun.position.copy(boxPoint(gb, gf, gv)).negate();
  const g = new THREE.Group(); g.add(gun);
  g.scale.setScalar(oneHanded(def) ? 1.5 : 1.25);                // chunky stylised bodies with big hands: real sizes look like toys
  const holder = new THREE.Group(); holder.add(g);
  return holder;
}

function addHands(g: THREE.Group, def: WeaponDef, gb: THREE.Box3) {
  const spec = gripSpec(def);
  const L = gb.max.z - gb.min.z, H = gb.max.y - gb.min.y, W = gb.max.x - gb.min.x;
  const at = (f: number, v: number) => boxPoint(gb, f, v);

  const [gf, gv, tilt] = spec.grip;
  const gd = THREE.MathUtils.clamp(L * 0.14, 0.042, 0.05), gw = THREE.MathUtils.clamp(W * 0.6, 0.034, 0.045); // hands stay hand-sized on small guns
  const rh = gripHand(gw, gd); rh.position.copy(at(gf, gv)); rh.rotation.x = tilt; g.add(rh);
  const wristOf = (hand: THREE.Group) => (hand.userData.wrist as THREE.Vector3).clone().applyEuler(hand.rotation).add(hand.position);
  g.add(forearm(wristOf(rh), R_ELBOW));

  if (spec.fore) {
    const [ff, fv, fh] = spec.fore;
    const lh = foreHand(Math.min(0.05, W * 0.75), Math.max(0.02, fh * H)); lh.position.copy(at(ff, fv)); g.add(lh);
    g.add(forearm(wristOf(lh), L_ELBOW, 0.03));
  } else if (spec.magGrip) {
    const [mf, mv, mt] = spec.magGrip;
    // mirrored grip hand: the back of the left hand faces the camera, fingers wrap round the far side
    const lh = gripHand(gw * 0.8, gd * 0.8); lh.scale.x = -1; lh.position.copy(at(mf, mv)); lh.rotation.x = mt; g.add(lh);
    const lw = (lh.userData.wrist as THREE.Vector3).clone().multiply(lh.scale).applyEuler(lh.rotation).add(lh.position);
    g.add(forearm(lw, L_ELBOW, 0.03));
  }
}

export function buildViewModel(def: WeaponDef) {
  const g = new THREE.Group();
  const gun = gunModel(def); g.add(gun);
  const b = gun.userData.box as THREE.Box3, hgt = b.max.y - b.min.y;
  addHands(g, def, (gun.userData.gunBox as THREE.Box3 | undefined) ?? b);

  const muzzle = new THREE.Group(); muzzle.position.set(0, b.max.y - hgt * 0.25, b.min.z - 0.02); g.add(muzzle);
  const fm = new THREE.MeshBasicMaterial({ color: def.wonder ? def.bolt : (def.tint || 0xffd36b), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
  const size = def.wonder === 'thunder' ? 0.5 : def.pellets > 1 ? 0.36 : 0.24;
  for (let i = 0; i < 2; i++) {
    const p = new THREE.Mesh(new THREE.PlaneGeometry(size, size * 1.6), fm);
    p.rotation.order = 'ZXY'; p.rotation.set(Math.PI / 2, 0, i * Math.PI / 2); p.position.z = -size * 0.6; muzzle.add(p);
  }
  muzzle.add(new THREE.Mesh(new THREE.CircleGeometry(size * 0.45, 6), fm));
  muzzle.visible = false;
  g.userData.muzzle = muzzle;
  g.userData.box = b;
  return g;
}

export function buildGrenadeHand() {
  const g = new THREE.Group();
  const n = outlined(new THREE.IcosahedronGeometry(0.05, 1), mat(0x3d4a2a)); g.add(n);
  const pin = outlined(new THREE.BoxGeometry(0.02, 0.04, 0.02), mat(0xb0b4b8)); pin.position.y = 0.06; g.add(pin);
  const hd = outlined(new THREE.BoxGeometry(0.08, 0.07, 0.09), mat(SKIN)); hd.position.set(0, -0.04, 0.03); g.add(hd);
  const sl = outlined(new THREE.BoxGeometry(0.065, 0.065, 0.3), mat(SLEEVE)); sl.position.set(0, -0.08, 0.2); sl.rotation.x = 0.3; g.add(sl);
  return g;
}
