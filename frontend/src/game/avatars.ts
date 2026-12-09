import * as THREE from 'three';
import { cloneSkinned, instance, loadCharacters, type LoadedModel } from './assets';
import type { PeerSnap } from '../net/protocol';
import { WEAPONS, heldModel, papDef } from './weapons';

// The Zombie Apocalypse Kit characters carry oversized kit props (a pistol is over half their height).
// They are all hidden; the avatar holds the player's actual weapon model instead, at the props' grip.
const PROPS = ['Axe', 'Guitar', 'Knife', 'Pistol', 'Rifle', 'Shotgun', 'SMG', 'Spear', 'WoodenBat_Barbed', 'WoodenBat_Saw'];
const HEIGHT = 1.8;
const STATE_COLOR = ['#f2efe6', '#ffb347', '#ff5a4a'];
const MAX_AIM_PITCH = 0.7;
/** A teammate's knife slash: how long the Slash clip plays and the knife shows. */
const SLASH_T = 0.4;
const _aim = new THREE.Quaternion(), _hand = new THREE.Quaternion(), _euler = new THREE.Euler(0, 0, 0, 'YXZ');

export interface Avatar {
  id: number; name: string; root: THREE.Group; mixer: THREE.AnimationMixer;
  acts: Record<string, THREE.AnimationAction>; cur: string; hand: THREE.Group; held: THREE.Object3D | null; heldKey: string;
  knife: THREE.Object3D; knifeT: number;
  label: THREE.Sprite; labelCtx: CanvasRenderingContext2D; labelTex: THREE.CanvasTexture;
  target: THREE.Vector3; yaw: number; pitch: number; snap: PeerSnap | null; shownState: number;
}

/** The knife in an avatar's hand: grip at the origin, blade toward -Z like the held guns, a bit oversized like them. */
function avatarKnife() {
  // Knife.gltf: handle around z = -0.03, blade toward +z, 0.82 long
  const k = instance('knife'), s = 0.42 / 0.82;
  k.scale.setScalar(s); k.rotation.y = Math.PI; k.position.z = -0.03 * s;
  const g = new THREE.Group(); g.add(k); g.visible = false;
  return g;
}

function drawLabel(a: Pick<Avatar, 'labelCtx' | 'labelTex' | 'name'>, state: number) {
  const c = a.labelCtx, w = c.canvas.width, h = c.canvas.height;
  c.clearRect(0, 0, w, h);
  c.font = '600 34px Saira, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
  const text = state === 1 ? a.name + ' · DOWN' : state === 2 ? a.name + ' · DEAD' : a.name;
  c.lineWidth = 6; c.strokeStyle = 'rgba(0,0,0,0.75)'; c.strokeText(text, w / 2, h / 2);
  c.fillStyle = STATE_COLOR[state] ?? STATE_COLOR[0]; c.fillText(text, w / 2, h / 2);
  a.labelTex.needsUpdate = true;
}

/** Third-person bodies of the other players in a co-op game. */
export class Avatars {
  private models: LoadedModel[] = [];
  private scale: number[] = [];
  list = new Map<number, Avatar>();
  constructor(private scene: THREE.Scene) {}

  async load() {
    this.models = await loadCharacters();
    // measure the body only: the hidden props (spear, guitar) would make the box much taller
    this.scale = this.models.map(m => {
      const props = PROPS.map(n => m.scene.getObjectByName(n)).filter((o): o is THREE.Object3D => !!o?.parent);
      const parents = props.map(o => o.parent!);
      props.forEach(o => o.removeFromParent());
      const b = new THREE.Box3().setFromObject(m.scene), s = new THREE.Vector3(); b.getSize(s);
      props.forEach((o, i) => parents[i].add(o));
      return HEIGHT / (s.y || 1);
    });
  }

  add(id: number, name: string, char: number) {
    if (this.list.has(id) || !this.models.length) return;
    const ci = char % this.models.length, model = this.models[ci];
    const body = cloneSkinned(model.scene); body.scale.setScalar(this.scale[ci]);
    body.traverse(o => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; });
    const root = new THREE.Group(); root.add(body);
    // hide the kit props and their outline hulls (unnamed siblings sharing the prop's geometry)
    const propGeo = new Set<THREE.BufferGeometry>();
    for (const n of PROPS) { const o = body.getObjectByName(n) as THREE.Mesh | undefined; if (o) { o.visible = false; if (o.geometry) propGeo.add(o.geometry); } }
    body.traverse(o => { if (o.userData.outline && propGeo.has((o as THREE.Mesh).geometry)) o.visible = false; });
    // weapon socket: same parent bone and grip transform as the kit's gun props
    const ref = body.getObjectByName('Pistol'), hand = new THREE.Group();
    if (ref?.parent) { hand.position.copy(ref.position); hand.quaternion.copy(ref.quaternion); ref.parent.add(hand); }
    else root.add(hand);
    // weapon models are in metres: cancel the body's scale and any armature scale above the hand bone
    root.updateMatrixWorld(true);
    const ws = new THREE.Vector3(); (hand.parent ?? root).getWorldScale(ws);
    hand.scale.setScalar(1 / (ws.x || 1));
    const mixer = new THREE.AnimationMixer(body), acts: Record<string, THREE.AnimationAction> = {};
    for (const c of model.clips) acts[c.name] = mixer.clipAction(c);
    if (acts.Death) { acts.Death.setLoop(THREE.LoopOnce, 1); acts.Death.clampWhenFinished = true; }
    if (acts.Slash) { acts.Slash.setLoop(THREE.LoopOnce, 1); acts.Slash.clampWhenFinished = true; acts.Slash.timeScale = acts.Slash.getClip().duration / SLASH_T; }
    const knife = avatarKnife(); hand.add(knife);

    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 64;
    const labelCtx = canvas.getContext('2d')!, labelTex = new THREE.CanvasTexture(canvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, depthWrite: false, transparent: true }));
    label.scale.set(2.0, 0.25, 1); label.position.y = HEIGHT + 0.35; root.add(label);

    const a: Avatar = { id, name, root, mixer, acts, cur: '', hand, held: null, heldKey: '', knife, knifeT: 0, label, labelCtx, labelTex,
      target: new THREE.Vector3(0, 0, 3), yaw: 0, pitch: 0, snap: null, shownState: 0 };
    drawLabel(a, 0);
    root.visible = false; // until the first state arrives
    this.scene.add(root); this.list.set(id, a);
    this.play(a, 'Idle_Gun');
  }

  remove(id: number) {
    const a = this.list.get(id); if (!a) return;
    this.scene.remove(a.root); a.labelTex.dispose(); this.list.delete(id);
  }

  setState(id: number, s: PeerSnap) {
    const a = this.list.get(id); if (!a) return;
    if (!a.snap) { a.root.position.set(...s.p); a.root.rotation.y = s.yaw + Math.PI; a.root.visible = true; }
    a.snap = s; a.target.set(...s.p); a.yaw = s.yaw;
    const key = s.m + ':' + s.l;
    if (key !== a.heldKey) {
      a.heldKey = key;
      if (a.held) a.hand.remove(a.held);
      const base = WEAPONS[s.m];
      a.held = base ? heldModel(s.l ? papDef(base, s.l) : base) : null;
      if (a.held) a.hand.add(a.held);
    }
    if (a.held) a.held.visible = s.st === 0 && a.knifeT <= 0;
    if (a.shownState !== s.st) { a.shownState = s.st; drawLabel(a, s.st); }
  }

  /** A teammate slashed with the knife: swing the arm, knife out instead of the gun. */
  knife(id: number) {
    const a = this.list.get(id); if (!a || a.snap?.st) return;
    a.knifeT = SLASH_T;
    if (a.cur === 'Slash') a.cur = ''; // restart a slash that is still playing
  }

  /** World position of an avatar's chest (sound origin for its shots). */
  chest(id: number) { const a = this.list.get(id); return a ? a.root.position.clone().setY(a.root.position.y + 1.3) : null; }

  private play(a: Avatar, name: string, fade = 0.2) {
    if (a.cur === name) return;
    const next = a.acts[name]; if (!next) return;
    next.reset().fadeIn(fade).play();
    if (a.cur && a.acts[a.cur]) a.acts[a.cur].fadeOut(fade);
    a.cur = name;
  }

  /**
   * The weapon stays in the hand, but the kit's gun animations don't point the hand forward,
   * so the gun is turned to aim where the player looks (body yaw + view pitch) instead of following the bone.
   */
  private aim(a: Avatar) {
    const o = a.knife.visible ? a.knife : a.held;
    if (!o?.visible || !a.root.visible) return;
    a.hand.updateWorldMatrix(true, false);
    a.hand.getWorldQuaternion(_hand);
    _aim.setFromEuler(_euler.set(a.pitch, a.root.rotation.y - Math.PI, 0));
    o.quaternion.copy(_hand.invert().multiply(_aim));
  }

  update(dt: number) {
    const k = Math.min(1, dt * 12);
    for (const a of this.list.values()) {
      const s = a.snap;
      if (s) {
        const p = a.root.position;
        if (p.distanceTo(a.target) > 4) p.copy(a.target); else p.lerp(a.target, k);
        let d = a.yaw + Math.PI - a.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); a.root.rotation.y += d * k;
        a.knifeT = s.st !== 0 ? 0 : Math.max(0, a.knifeT - dt);
        const slashing = a.knifeT > 0;
        a.knife.visible = slashing; if (a.held) a.held.visible = s.st === 0 && !slashing;
        const anim = s.st !== 0 ? 'Death' : slashing ? 'Slash' : s.a === 2 ? 'Run_Gun' : s.a === 1 ? 'Walk_Gun' : s.a === 3 ? 'Duck' : 'Idle_Gun';
        this.play(a, anim, anim === 'Slash' || a.cur === 'Slash' ? 0.06 : 0.2); // the slash is too short for the usual blend
        a.label.visible = true;
      }
      a.mixer.update(dt);
      if (s) a.pitch += (THREE.MathUtils.clamp(s.pt ?? 0, -MAX_AIM_PITCH, MAX_AIM_PITCH) - a.pitch) * k;
      this.aim(a);
    }
  }
}
