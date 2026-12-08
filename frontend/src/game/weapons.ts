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
  raygun:  { id: 'raygun',  name: 'RAY GUN',     papName: 'PORPHYRY',    wonder: 'ray',     dmg: 1000, head: 1.5, rpm: 180, auto: false, mag: 20, reserve: 160, reload: 2.8, spread: 0, pellets: 1, range: 80, kick: 0.08, recoil: [0.02, 0.004, 0], splash: 2.2, splashDmg: 400, bolt: 0x5dff6a, len: 0.32, sound: 'ray' },
  thunder: { id: 'thunder', name: 'THUNDER CANNON', papName: 'ZEUS',           wonder: 'thunder', dmg: 0, head: 1, rpm: 60, auto: false, mag: 2, reserve: 12, reload: 3.6, spread: 0, pellets: 1, range: 13, kick: 0.3, recoil: [0.13, 0.02, 0], bolt: 0x9fe6ff, len: 0.62, sound: 'thunder' },
  wunder:  { id: 'wunder',  name: 'WUNDERWAFFE DG-2', papName: 'WUNDERWAFFE DG-3 JZ', wonder: 'tesla', dmg: 0, head: 1, rpm: 70, auto: false, mag: 3, reserve: 9, reload: 3.8, spread: 0, pellets: 1, range: 40, kick: 0.15, recoil: [0.06, 0.01, 0], chain: 10, bolt: 0x7fd4ff, len: 0.7, sound: 'tesla' },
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
const glow = (c: number) => new THREE.MeshBasicMaterial({ color: c });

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
};
// Procedural wonder weapons: rough grip under the back, support hand mid-body.
const WONDER_GRIP: GripSpec = { grip: [0.85, 0.75, -0.3], fore: [0.45, 0.7, 0.2] };

function wonderModel(def: WeaponDef) {
  const g = new THREE.Group();
  const P = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => { const o = outlined(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); g.add(o); return o; };
  const C = (r1: number, r2: number, h: number, s = 10) => new THREE.CylinderGeometry(r1, r2, h, s);
  const H = Math.PI / 2, bc = def.bolt!;
  if (def.id === 'raygun') {
    P(C(0.045, 0.055, 0.2), mat(0xc9ccd0), 0, 0, -0.12, H);
    for (const z of [-0.07, -0.12, -0.17]) P(C(0.068, 0.068, 0.018), mat(0xc0392b), 0, 0, z, H);
    P(C(0.018, 0.034, 0.08), mat(0x8a8f96), 0, 0, -0.26, H);
    P(C(0.022, 0.022, 0.15, 8), glow(bc), 0, 0.058, -0.12, H);
    P(new THREE.BoxGeometry(0.012, 0.07, 0.09), mat(0xc0392b), 0, 0.05, -0.02);
    P(new THREE.BoxGeometry(0.045, 0.13, 0.06), mat(0x6b3a22), 0, -0.09, -0.02, 0.3);
  } else if (def.id === 'thunder') {
    P(new THREE.BoxGeometry(0.13, 0.14, 0.42), mat(0x4a5560), 0, 0, -0.2);
    P(C(0.12, 0.12, 0.12, 12), mat(0x8a96a0), 0, 0.01, -0.47, H);
    P(C(0.085, 0.085, 0.125, 12), glow(bc), 0, 0.01, -0.475, H);
    P(C(0.035, 0.035, 0.13, 8), mat(0x2b2f36), 0, 0.01, -0.475, H);
    for (const sx of [-0.09, 0.09]) P(C(0.04, 0.04, 0.28, 8), mat(0xb87333), sx, 0.03, -0.18, H);
    for (const z of [-0.08, -0.16, -0.24]) P(new THREE.BoxGeometry(0.14, 0.02, 0.03), glow(bc), 0, 0.075, z);
    P(new THREE.BoxGeometry(0.05, 0.14, 0.07), mat(0x2b2f36), 0, -0.12, -0.05, 0.25);
    P(new THREE.BoxGeometry(0.05, 0.12, 0.06), mat(0x2b2f36), 0, -0.11, -0.3, -0.1);
  } else {
    P(new THREE.BoxGeometry(0.07, 0.09, 0.32), mat(0x6b4a2e), 0, -0.01, -0.05);
    P(new THREE.BoxGeometry(0.075, 0.1, 0.22), mat(0x5a5f66), 0, 0.0, -0.3);
    P(C(0.022, 0.022, 0.24, 8), mat(0x3a3f46), 0, 0.0, -0.52, H);
    for (const z of [-0.47, -0.53, -0.59]) P(C(0.04, 0.04, 0.02, 10), mat(0xb87333), 0, 0.0, z, H);
    for (const z of [-0.24, -0.36]) {
      P(C(0.022, 0.022, 0.04, 8), mat(0xb87333), 0, 0.065, z);
      P(new THREE.IcosahedronGeometry(0.048, 0), glow(bc), 0, 0.12, z);
    }
    P(new THREE.BoxGeometry(0.045, 0.13, 0.06), mat(0x3a2a1c), 0, -0.1, -0.12, 0.3);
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
  if (def.wonder) {
    const g = wonderModel(def); wrap.add(g);
    const b = new THREE.Box3().setFromObject(wrap), c = new THREE.Vector3(); b.getCenter(c);
    g.position.set(-c.x, -c.y, -b.max.z);
  } else {
    const gun = instance(def.model!); gun.rotation.y = Math.PI; wrap.add(gun);
    let b = new THREE.Box3().setFromObject(wrap);
    const s = new THREE.Vector3(); b.getSize(s);
    gun.scale.multiplyScalar(def.len / s.z);
    b = new THREE.Box3().setFromObject(wrap);
    const c = new THREE.Vector3(); b.getCenter(c);
    gun.position.set(-c.x, -c.y, -b.max.z);
    wrap.userData.gunBox = new THREE.Box3().setFromObject(wrap); // before accessories: grip anchors are relative to the gun itself
    if (def.accessory === 'bipod') mountBipod(wrap);
  }
  if (def.tint) wrap.traverse(obj => {
    const o = obj as THREE.Mesh;
    const m = o.material as THREE.MeshLambertMaterial | undefined;
    if (o.isMesh && !o.userData.outline && m && m.emissive) {
      const nm = m.clone(); nm.emissive = new THREE.Color(def.tint); nm.emissiveIntensity = def.pap ? 0.3 : 0.25; o.material = nm;
    }
  });
  wrap.userData.box = new THREE.Box3().setFromObject(wrap);
  return wrap;
}

/** Uniform scale applied to the first-person model (wonder weapons are built larger). */
export const viewScale = (def: WeaponDef) => (def.wonder ? 0.62 : 1);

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

const gripSpec = (def: WeaponDef): GripSpec =>
  def.wonder ? (def.wonder === 'ray' ? { grip: WONDER_GRIP.grip } : WONDER_GRIP) : GRIPS[def.model!] ?? WONDER_GRIP;
/** Point of a gun model's box given as fractions: f of the length from the muzzle, v of the height from the top. */
const boxPoint = (gb: THREE.Box3, f: number, v: number) =>
  new THREE.Vector3((gb.min.x + gb.max.x) / 2, gb.max.y - v * (gb.max.y - gb.min.y), gb.min.z + f * (gb.max.z - gb.min.z));

/**
 * Model axes (barrel -Z, top +Y) → the hand socket of the kit characters, where the barrel runs along -X and
 * the top along +Z, then pitched down so the gun follows the forearm of the "Idle_Gun" / "Run_Gun" poses.
 */
export const HELD_PITCH = -0.5;
const HELD_FRAME = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), HELD_PITCH).multiply(
  new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(
    new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(1, 0, 0))));

/** One-handed weapons: held further out in first person, a single hand on the grip. */
export const oneHanded = (def: WeaponDef) => ['pistol', 'magnum', 'raygun'].includes(def.id);

/**
 * A weapon model for another player's avatar: the same model as in first person, scaled to a
 * 1.8 m body, with the grip at the origin, in the frame of the Zombie Apocalypse Kit characters' hand socket.
 */
export function heldModel(def: WeaponDef) {
  const gun = gunModel(def), gb = (gun.userData.gunBox as THREE.Box3 | undefined) ?? (gun.userData.box as THREE.Box3);
  const [gf, gv] = gripSpec(def).grip;
  gun.position.copy(boxPoint(gb, gf, gv)).negate();
  const g = new THREE.Group(); g.add(gun);
  g.quaternion.copy(HELD_FRAME);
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

  const muzzle = new THREE.Group(); muzzle.position.set(0, def.wonder ? 0 : b.max.y - hgt * 0.25, b.min.z - 0.02); g.add(muzzle);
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

export function buildKnife() {
  const g = new THREE.Group();
  const k = instance('knife'); k.rotation.y = Math.PI;
  const w = new THREE.Group(); w.add(k);
  const b = new THREE.Box3().setFromObject(w), s = new THREE.Vector3(); b.getSize(s);
  k.scale.multiplyScalar(0.32 / s.z);
  g.add(w);
  const sl = outlined(new THREE.BoxGeometry(0.1, 0.1, 0.45), mat(SLEEVE)); sl.position.set(0.02, -0.04, 0.26); g.add(sl);
  const hd = outlined(new THREE.BoxGeometry(0.08, 0.08, 0.1), mat(SKIN)); hd.position.set(0, 0, 0.02); g.add(hd);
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
