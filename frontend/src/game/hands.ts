import * as THREE from 'three';
import { outlined } from './world';

// Low-poly first-person hands, in the same flat-shaded + outlined style as the rest of the game.
export const SKIN = 0xc99a78, SLEEVE = 0x3d4a3a, CUFF = 0x2c3529;

const mats = new Map<number, THREE.MeshLambertMaterial>();
const mat = (c: number) => { let m = mats.get(c); if (!m) { m = new THREE.MeshLambertMaterial({ color: c }); mats.set(c, m); } return m; };
const box = (parent: THREE.Object3D, w: number, h: number, d: number, c: number, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) => {
  const m = outlined(new THREE.BoxGeometry(w, h, d), mat(c));
  m.position.set(x, y, z); m.rotation.set(rx, ry, rz); parent.add(m); return m;
};

/**
 * Hand closed around a vertical grip (local Y = grip axis, local -Z = forward / trigger side).
 * The back of the hand is on the +X side, the fingers wrap around the front and end on the -X side
 * (the side the camera sees), the thumb rests above them. `gw` / `gd` = grip width / depth.
 * Origin = centre of the grip at the hand's height; `wrist` = where the forearm starts.
 */
export function gripHand(gw: number, gd: number) {
  const h = new THREE.Group(), hx = gw / 2;
  box(h, 0.02, 0.07, gd + 0.026, SKIN, hx + 0.01, -0.002, 0.003);                        // back of the hand
  box(h, gw + 0.034, 0.036, 0.022, SKIN, 0.002, -0.018, gd / 2 + 0.011);                // heel of the palm, behind the grip
  for (let i = 0; i < 3; i++) {                                                           // middle, ring, little finger
    const y = 0.012 - i * 0.021;
    box(h, gw + 0.032, 0.019, 0.022, SKIN, 0.002, y, -gd / 2 - 0.011);                   // wrapped round the front…
    box(h, 0.017, 0.019, gd * 0.55, SKIN, -hx - 0.0085, y, -gd * 0.2);                   // …fingertips on the left side
  }
  box(h, 0.018, 0.018, gd + 0.012, SKIN, -hx - 0.009, 0.036, 0.004, 0.18, 0, 0);          // thumb
  box(h, 0.014, 0.016, 0.034, SKIN, hx + 0.004, 0.046, -gd / 2 - 0.006, 0, 0.25, 0);     // index along the frame, off the trigger
  h.userData.wrist = new THREE.Vector3(0.006, -0.05, gd / 2 + 0.014);
  return h;
}

/**
 * Support hand under a barrel / handguard (local Z = barrel axis, toward -Z = muzzle).
 * Palm underneath, thumb along the -X side (the side the camera sees), fingers up the +X side.
 * `gw` / `gh` = handguard width / height. `wrist` = where the forearm starts.
 */
export function foreHand(gw: number, gh: number) {
  const h = new THREE.Group(), hx = gw / 2, by = -gh / 2;
  box(h, gw + 0.03, 0.024, 0.075, SKIN, 0, by - 0.012, 0.004);                            // palm
  box(h, 0.02, gh * 0.45 + 0.02, 0.06, SKIN, -hx - 0.01, by + gh * 0.2, 0.012);           // base of the thumb
  box(h, 0.017, 0.017, 0.055, SKIN, -hx - 0.0085, by + gh * 0.5 + 0.01, -0.02, 0, 0.1, 0); // thumb, pointing forward
  for (let i = 0; i < 4; i++) {                                                           // fingers curling up the far side
    const z = -0.028 + i * 0.019;
    box(h, 0.018, gh * 0.8 + 0.016, 0.017, SKIN, hx + 0.009, by + gh * 0.35, z);
  }
  h.userData.wrist = new THREE.Vector3(-0.004, by - 0.022, 0.05);
  return h;
}

const UP = new THREE.Vector3(0, 1, 0);
/** Tapered sleeve from the wrist to a point off-screen (the elbow), both in the parent's space. */
export function forearm(from: THREE.Vector3, to: THREE.Vector3, r = 0.034) {
  const g = new THREE.Group();
  const dir = to.clone().sub(from), len = dir.length(); dir.normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
  // tapers from the wrist to a fuller elbow; 8 sides reads as round without losing the low-poly look
  const sleeve = outlined(new THREE.CylinderGeometry(r * 1.3, r, len, 8), mat(SLEEVE));
  sleeve.position.copy(from).addScaledVector(dir, len / 2); sleeve.quaternion.copy(q); g.add(sleeve);
  const cuff = outlined(new THREE.CylinderGeometry(r * 1.1, r * 1.1, 0.03, 8), mat(CUFF));
  cuff.position.copy(from).addScaledVector(dir, 0.012); cuff.quaternion.copy(q); g.add(cuff);
  return g;
}
