import * as THREE from 'three';
import { cloneSkinned, loadCharacters, type LoadedModel } from './assets';
import type { PeerSnap } from '../net/protocol';

// The Zombie Apocalypse Kit characters carry every kit weapon parented to the hand bone;
// the avatar shows the one closest to what the player holds and hides the rest.
const HELD: Record<string, string> = {
  pistol: 'Pistol', revolver: 'Pistol', smg: 'SMG', rifle: 'Rifle', rifleLong: 'Rifle',
  shotgun: 'Shotgun', shotgunShort: 'Shotgun', wonder: 'Rifle',
};
const PROPS = ['Axe', 'Guitar', 'Knife', 'Pistol', 'Rifle', 'Shotgun', 'SMG', 'Spear', 'WoodenBat_Barbed', 'WoodenBat_Saw'];
const HEIGHT = 1.8;
const STATE_COLOR = ['#f2efe6', '#ffb347', '#ff5a4a'];

export interface Avatar {
  id: number; name: string; root: THREE.Group; mixer: THREE.AnimationMixer;
  acts: Record<string, THREE.AnimationAction>; cur: string; props: Record<string, THREE.Object3D>;
  label: THREE.Sprite; labelCtx: CanvasRenderingContext2D; labelTex: THREE.CanvasTexture;
  target: THREE.Vector3; yaw: number; snap: PeerSnap | null; shownState: number;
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
    this.scale = this.models.map(m => {
      const b = new THREE.Box3().setFromObject(m.scene), s = new THREE.Vector3(); b.getSize(s);
      return HEIGHT / (s.y || 1);
    });
  }

  add(id: number, name: string, char: number) {
    if (this.list.has(id) || !this.models.length) return;
    const ci = char % this.models.length, model = this.models[ci];
    const body = cloneSkinned(model.scene); body.scale.setScalar(this.scale[ci]);
    body.traverse(o => { if ((o as THREE.Mesh).isMesh) o.frustumCulled = false; });
    const root = new THREE.Group(); root.add(body);
    const props: Record<string, THREE.Object3D> = {};
    for (const n of PROPS) { const o = body.getObjectByName(n); if (o) { props[n] = o; o.visible = false; } }
    const mixer = new THREE.AnimationMixer(body), acts: Record<string, THREE.AnimationAction> = {};
    for (const c of model.clips) acts[c.name] = mixer.clipAction(c);
    if (acts.Death) { acts.Death.setLoop(THREE.LoopOnce, 1); acts.Death.clampWhenFinished = true; }

    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 64;
    const labelCtx = canvas.getContext('2d')!, labelTex = new THREE.CanvasTexture(canvas);
    labelTex.colorSpace = THREE.SRGBColorSpace;
    const label = new THREE.Sprite(new THREE.SpriteMaterial({ map: labelTex, depthWrite: false, transparent: true }));
    label.scale.set(2.0, 0.25, 1); label.position.y = HEIGHT + 0.35; root.add(label);

    const a: Avatar = { id, name, root, mixer, acts, cur: '', props, label, labelCtx, labelTex,
      target: new THREE.Vector3(0, 0, 3), yaw: 0, snap: null, shownState: 0 };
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
    const held = HELD[s.m] ?? 'Pistol';
    for (const [n, o] of Object.entries(a.props)) o.visible = s.st === 0 && n === held;
    if (a.shownState !== s.st) { a.shownState = s.st; drawLabel(a, s.st); }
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

  update(dt: number) {
    const k = Math.min(1, dt * 12);
    for (const a of this.list.values()) {
      const s = a.snap;
      if (s) {
        const p = a.root.position;
        if (p.distanceTo(a.target) > 4) p.copy(a.target); else p.lerp(a.target, k);
        let d = a.yaw + Math.PI - a.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); a.root.rotation.y += d * k;
        this.play(a, s.st !== 0 ? 'Death' : s.a === 2 ? 'Run_Gun' : s.a === 1 ? 'Walk_Gun' : s.a === 3 ? 'Duck' : 'Idle_Gun');
        a.label.visible = true;
      }
      a.mixer.update(dt);
    }
  }
}
