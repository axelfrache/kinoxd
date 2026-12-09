import * as THREE from 'three';
import { instance } from './assets';
import { gripHand, SLEEVE, CUFF } from './hands';
import { outlined } from './world';

/**
 * Knife timing (seconds from the press): the arm comes up, slashes, the hit lands at the end of the slash,
 * then the arm drops back. The recovery can be cancelled by firing, reloading or throwing; a new slash waits for
 * `cooldown` seconds after the previous press.
 */
export const KNIFE = { wind: 0.04, hit: 0.11, dur: 0.28, range: 2.1, lunge: 0.6, cooldown: 0.5 } as const;
/** The weapon dips out of the way: fast at the start, back up during the recovery. */
export function knifeDip(e: number) {
  if (e < 0.05) return easeOut(e / 0.05);
  if (e < KNIFE.hit) return 1;
  return 1 - easeInOut(Math.min(1, (e - KNIFE.hit) / (KNIFE.dur - KNIFE.hit)));
}

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2);
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

interface Pose { p: THREE.Vector3; q: THREE.Quaternion }
/** Hand pose in viewmodel space (camera looking down -Z): the blade points along `blade`, its edge leads along `edge`. */
function pose(p: THREE.Vector3, blade: THREE.Vector3, edge: THREE.Vector3): Pose {
  // gripHand: local +Y = grip axis (the blade comes out of the top of the fist), local -Z = the fingers' side (the edge)
  const y = blade.clone().normalize();
  const z = edge.clone().negate(); z.addScaledVector(y, -z.dot(y)).normalize();
  const x = new THREE.Vector3().crossVectors(y, z);
  return { p, q: new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z)) };
}

// Off-screen below the right corner, where the arm comes from and goes back to.
const HIDDEN = pose(V(0.22, -0.4, -0.26), V(0.1, 0.6, -1), V(-1, 0, 0));
// Two slashes that alternate: forehand right → left, then backhand left → right.
const SLASHES: [Pose, Pose][] = [
  [pose(V(0.15, -0.05, -0.36), V(0.7, 0.9, -0.45), V(-1, 0.2, -0.3)), pose(V(-0.13, -0.08, -0.4), V(-1, -0.1, -0.5), V(-0.3, -0.2, -1))],
  [pose(V(-0.1, -0.04, -0.37), V(-0.7, 0.9, -0.45), V(1, 0.2, -0.3)), pose(V(0.14, -0.07, -0.42), V(1, -0.1, -0.5), V(0.3, -0.2, -1))],
];
const ELBOW_Y = -0.36, ELBOW_Z = -0.06; // in front of the camera plane, or the sleeve fills the screen
const TRAIL_N = 24, TRAIL_LIFE = 0.1, TRAIL_STEP = 0.006;
const UP = new THREE.Vector3(0, 1, 0);

/** First-person knife: a gripping hand on a forearm that pivots from an elbow off-screen, plus a short slash trail. */
export class KnifeView {
  readonly group = new THREE.Group();
  private hand = new THREE.Group();
  private sleeve: THREE.Mesh;
  private cuff: THREE.Mesh;
  private wrist: THREE.Vector3;
  private tipInHand: THREE.Vector3;
  private baseInHand: THREE.Vector3;
  private trail: { base: THREE.Vector3; tip: THREE.Vector3; age: number }[] = [];
  private trailGeo = new THREE.BufferGeometry();
  private trailPos = new Float32Array(TRAIL_N * 2 * 3);
  private trailCol = new Float32Array(TRAIL_N * 2 * 4);
  private lastE = -1;
  side = 0;

  constructor() {
    const gw = 0.03, gd = 0.034;
    const fist = gripHand(gw, gd); this.hand.add(fist);
    this.wrist = (fist.userData.wrist as THREE.Vector3).clone();
    // Knife.gltf: handle around z = -0.03, blade toward +z (to 0.68), blade flat in the XZ plane, edge along X.
    const k = instance('knife'), s = 0.36 / 0.82;
    k.scale.setScalar(s);
    k.rotation.set(-Math.PI / 2, Math.PI / 2, 0, 'YXZ'); // model +Z → hand +Y (blade up out of the fist), model X → hand -Z (edge on the fingers' side)
    k.position.y = 0.03 * s;
    this.hand.add(k);
    k.updateMatrix();
    this.tipInHand = V(0, 0, 0.66).applyMatrix4(k.matrix);
    this.baseInHand = V(0, 0, 0.2).applyMatrix4(k.matrix);
    this.group.add(this.hand);

    // forearm: a unit-length tapered sleeve stretched each frame from the wrist to the elbow
    const sg = new THREE.CylinderGeometry(0.036, 0.03, 1, 8); sg.translate(0, 0.5, 0);
    this.sleeve = outlined(sg, new THREE.MeshLambertMaterial({ color: SLEEVE }));
    const cg = new THREE.CylinderGeometry(0.033, 0.033, 0.03, 8); cg.translate(0, 0.015, 0);
    this.cuff = outlined(cg, new THREE.MeshLambertMaterial({ color: CUFF }));
    this.group.add(this.sleeve, this.cuff);

    this.trailGeo.setAttribute('position', new THREE.BufferAttribute(this.trailPos, 3));
    this.trailGeo.setAttribute('color', new THREE.BufferAttribute(this.trailCol, 4));
    const idx: number[] = [];
    for (let i = 0; i < TRAIL_N - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    this.trailGeo.setIndex(idx);
    const trail = new THREE.Mesh(this.trailGeo, new THREE.MeshBasicMaterial({
      vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    }));
    trail.frustumCulled = false; trail.renderOrder = 2;
    this.group.add(trail);
    this.group.visible = false;
  }

  /** Hand pose `e` seconds into a slash. */
  private poseAt(e: number, out: Pose) {
    const [ready, hit] = SLASHES[this.side];
    let a: Pose, b: Pose, t: number;
    if (e < KNIFE.wind) { a = HIDDEN; b = ready; t = easeOut(e / KNIFE.wind); }
    else if (e < KNIFE.hit) { a = ready; b = hit; t = easeOut((e - KNIFE.wind) / (KNIFE.hit - KNIFE.wind)); }
    else { a = hit; b = HIDDEN; t = easeInOut(Math.min(1, (e - KNIFE.hit) / (KNIFE.dur - KNIFE.hit))); }
    out.p.lerpVectors(a.p, b.p, t); out.q.slerpQuaternions(a.q, b.q, t);
    // reach forward through the middle of the slash
    if (e >= KNIFE.wind && e < KNIFE.hit) out.p.z -= Math.sin(t * Math.PI) * 0.06;
    return out;
  }

  /** `e` = seconds since the press, or null when no slash is playing (the trail still fades out). */
  update(e: number | null, dt: number) {
    for (const s of this.trail) s.age += dt;
    while (this.trail.length && this.trail[0].age > TRAIL_LIFE) this.trail.shift();
    if (e !== null) {
      const p = this.poseAt(e, { p: new THREE.Vector3(), q: new THREE.Quaternion() });
      this.hand.position.copy(p.p); this.hand.quaternion.copy(p.q);
      // forearm from the wrist to an elbow that follows the hand a little, off-screen
      const w = this.wrist.clone().applyQuaternion(p.q).add(p.p);
      const elbow = V(0.3 + p.p.x * 0.3, ELBOW_Y, ELBOW_Z);
      const dir = elbow.clone().sub(w), len = dir.length(); dir.normalize();
      const q = new THREE.Quaternion().setFromUnitVectors(UP, dir);
      this.sleeve.position.copy(w); this.sleeve.quaternion.copy(q); this.sleeve.scale.set(1, len, 1);
      this.cuff.position.copy(w); this.cuff.quaternion.copy(q);
      // trail: blade samples along the slash, sub-stepped (the pose is analytic) so it stays smooth at any frame rate
      const from = this.lastE < 0 || this.lastE > e ? e : this.lastE;
      for (let t = from + TRAIL_STEP; t <= e + 1e-6; t += TRAIL_STEP) {
        if (t < KNIFE.wind || t > KNIFE.hit + 0.02) continue;
        const sp = this.poseAt(t, { p: new THREE.Vector3(), q: new THREE.Quaternion() });
        this.trail.push({ base: this.baseInHand.clone().applyQuaternion(sp.q).add(sp.p), tip: this.tipInHand.clone().applyQuaternion(sp.q).add(sp.p), age: e - t });
        if (this.trail.length > TRAIL_N) this.trail.shift();
      }
      this.lastE = e;
    } else this.lastE = -1;
    this.hand.visible = this.sleeve.visible = this.cuff.visible = e !== null;
    this.group.visible = e !== null || this.trail.length > 0;
    this.writeTrail();
  }

  private writeTrail() {
    const n = this.trail.length, P = this.trailPos, C = this.trailCol;
    for (let i = 0; i < TRAIL_N; i++) {
      const s = this.trail[Math.min(i, n - 1)];
      const a = s && i < n ? (1 - s.age / TRAIL_LIFE) * ((i + 1) / n) * 0.4 : 0;
      for (let j = 0; j < 2; j++) {
        const v = s ? (j ? s.tip : s.base) : null, o = (i * 2 + j);
        P[o * 3] = v?.x ?? 0; P[o * 3 + 1] = v?.y ?? 0; P[o * 3 + 2] = v?.z ?? 0;
        C[o * 4] = 1; C[o * 4 + 1] = 0.95; C[o * 4 + 2] = 0.9; C[o * 4 + 3] = j ? a : a * 0.3;
      }
    }
    this.trailGeo.attributes.position.needsUpdate = true; this.trailGeo.attributes.color.needsUpdate = true;
  }
}
