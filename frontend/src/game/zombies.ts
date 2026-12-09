import * as THREE from 'three';
import { collideCircle, type Door, type GameWindow, type Room, type World } from './world';
import { A, instance, type ModelKey } from './assets';
import type { Sfx } from './audio';
import type { ZSnap } from '../net/protocol';

interface ZType { model: ModelKey; h: number; hp: number; spd: number; dmg: number; w: number; dog?: boolean }
const TYPES: Record<string, ZType> = {
  basic:  { model: 'zBasic',  h: 1.85, hp: 1,   spd: 1,    dmg: 45, w: 0.62 },
  arm:    { model: 'zArm',    h: 1.85, hp: 1,   spd: 1,    dmg: 45, w: 0.62 },
  chubby: { model: 'zChubby', h: 1.95, hp: 1.7, spd: 0.8,  dmg: 60, w: 0.9 },
  rib:    { model: 'zRib',    h: 1.72, hp: 0.7, spd: 1.2,  dmg: 40, w: 0.5 },
  dog:    { model: 'dog',     h: 0.95, hp: 1,   spd: 1,    dmg: 30, w: 0.45, dog: true },
  elite:  { model: 'zChubby', h: 2.9,  hp: 1,   spd: 1,    dmg: 70, w: 1.35 },
};
const ANIM = {
  walk: ['Walk'], run: ['Run_Arms', 'Run'], attack: ['Punch', 'Idle_Attack', 'Run_Attack', 'Attack'],
  break: ['Idle_Attack', 'Punch', 'Idle'], death: ['Death'], hit: ['HitReact', 'HitReact_Left'], idle: ['Idle'],
};
type AnimKey = keyof typeof ANIM;
// Network indices: snapshots carry a zombie's type and animation as small integers.
export const TYPE_KEYS = Object.keys(TYPES);
const ANIM_KEYS = Object.keys(ANIM) as AnimKey[];

/** Someone zombies can chase: the local player first, then the other players in co-op. */
export interface Target { id: number; pos: THREE.Vector3; alive: boolean }
const scaleCache: Record<string, number> = {};
const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const R = 0.35, tmp = new THREE.Vector3();
const FAR_ANIM_HZ = 12;

export interface KillOpts { shock?: boolean; burn?: boolean; fling?: THREE.Vector3 | null; head?: boolean; noPoints?: boolean; pts?: number }
type ZMat = THREE.MeshLambertMaterial;

export interface Zombie {
  /** Unique within a game; assigned by the host, carried in snapshots. */
  id: number;
  /** Replicas only: latest state received from the host. */
  net?: { x: number; y: number; z: number; ry: number; anim: AnimKey; seen: number };
  headshot?: boolean;
  type: string; ty: ZType; root: THREE.Group; obj: THREE.Object3D; mixer: THREE.AnimationMixer;
  acts: Partial<Record<AnimKey, THREE.AnimationAction>>; mats: ZMat[]; body: THREE.Mesh; head: THREE.Mesh; headBone: THREE.Object3D | null | undefined;
  hp: number; speed: number; dmg: number; state: 'inside' | 'outside' | 'breaking' | 'climb'; cur: AnimKey | null; curAct: THREE.AnimationAction | null;
  maxHp: number; baseEm: number; atk: number; flash: number; hitT: number; dead: boolean; deadT: number; plankT: number; climbT: number; groanT: number; doorPhase: boolean;
  win?: GameWindow; elite?: boolean; roarT?: number; windup?: number; enraged?: boolean;
  /** Room it was last routed from (the door phase restarts in each new room); on stairs, whether it is going up. */
  navRoom?: Room | null; stairUp?: boolean;
  vel?: THREE.Vector3 | null; spin?: number; how?: KillOpts; burnT?: number;
  outlines: THREE.Object3D[]; animAcc: number;
  /** Dog deaths: side it falls onto (±1) and how far the body has been lifted off the floor so far. */
  roll?: number; lift?: number;
}

export class Zombies {
  scene: THREE.Scene; world: World; sfx: Sfx; list: Zombie[] = []; hitMeshes: THREE.Mesh[] = [];
  onDeath?: (z: Zombie) => void;
  onSlam?: (z: Zombie) => void;
  onRoar?: (z: Zombie) => void;
  /** Replicas only: a zombie appeared in a snapshot for the first time. */
  onReplica?: (z: Zombie) => void;
  private seq = 0;
  /** Distance LOD: past outlineDist outlines are hidden, past animDist animations tick at FAR_ANIM_HZ. */
  lod = { outlineDist: Infinity, animDist: Infinity };

  constructor(scene: THREE.Scene, world: World, sfx: Sfx) { this.scene = scene; this.world = world; this.sfx = sfx; }
  aliveCount() { let n = 0; for (const z of this.list) if (!z.dead) n++; return n; }

  pickType(round: number) {
    const r = Math.random();
    if (round >= 4 && r < 0.15) return 'chubby';
    if (round >= 3 && r < 0.35) return 'rib';
    return Math.random() < 0.5 ? 'basic' : 'arm';
  }

  make(typeKey: string, hp: number, speed: number, id = ++this.seq): Zombie {
    const ty = TYPES[typeKey];
    const root = new THREE.Group(), obj = instance(ty.model);
    if (!scaleCache[typeKey]) {
      // The dog's skeleton (converted from Unity) scales the mesh down while skinning: measure the skinned pose.
      if (ty.dog) obj.updateMatrixWorld(true);
      const b = new THREE.Box3().setFromObject(obj, !!ty.dog), s = new THREE.Vector3(); b.getSize(s);
      scaleCache[typeKey] = ty.h / (s.y || 1);
    }
    obj.scale.multiplyScalar(scaleCache[typeKey]); root.add(obj);
    if (ty.dog) obj.position.z = -0.35; // its pivot is the pelvis: centre the body (tail to snout) on the root
    const mats: ZMat[] = [], outlines: THREE.Object3D[] = [];
    obj.traverse(o => {
      const m = o as THREE.Mesh;
      if (m.isMesh && m.userData.outline) outlines.push(m);
      if (m.isMesh && !m.userData.outline) { const c = (m.material as ZMat).clone(); m.material = c; mats.push(c); m.frustumCulled = false; }
    });
    const mixer = new THREE.AnimationMixer(obj), acts: Zombie['acts'] = {};
    const clips = A.models[ty.model]?.clips ?? [];
    for (const k in ANIM) {
      const c = ANIM[k as AnimKey].map(n => clips.find(c => c.name === n)).find(Boolean);
      if (c) acts[k as AnimKey] = mixer.clipAction(c);
    }
    if (acts.death) { acts.death.setLoop(THREE.LoopOnce, 1); acts.death.clampWhenFinished = true; }
    if (acts.hit) { acts.hit.setLoop(THREE.LoopOnce, 1); }
    const body = new THREE.Mesh(ty.dog ? new THREE.BoxGeometry(0.45, 0.6, 1.1) : new THREE.BoxGeometry(ty.w, ty.h * 0.68, 0.45), hitMat);
    body.position.y = ty.dog ? 0.5 : ty.h * 0.4;
    const head = new THREE.Mesh(new THREE.BoxGeometry(ty.dog ? 0.35 : 0.42, ty.dog ? 0.35 : 0.42, ty.dog ? 0.45 : 0.42), hitMat);
    head.position.set(0, ty.dog ? 0.68 : ty.h * 0.88, ty.dog ? 0.48 : 0);
    root.add(body, head);
    const z: Zombie = { id, type: typeKey, ty, root, obj, mixer, acts, mats, body, head, headBone: ty.dog ? null : obj.getObjectByName('Head'),
      hp: hp * ty.hp, speed: speed * ty.spd, dmg: ty.dmg, state: 'inside', cur: null, curAct: null,
      maxHp: hp * ty.hp, baseEm: 0, atk: 0.4, flash: 0, hitT: 0, dead: false, deadT: 0, plankT: 0, climbT: 0, groanT: 1 + Math.random() * 6, doorPhase: false,
      outlines, animAcc: Math.random() / FAR_ANIM_HZ };
    for (const m of [body, head]) { m.userData.zombie = z; m.userData.part = m === head ? 'head' : 'body'; this.hitMeshes.push(m); }
    this.scene.add(root); this.list.push(z);
    return z;
  }

  spawn(win: GameWindow, hp: number, speed: number, round = 1) {
    const z = this.make(this.pickType(round), hp, speed);
    const lat = new THREE.Vector3(win.n.z, 0, -win.n.x);
    z.root.position.copy(win.out).addScaledVector(win.n, -(5 + Math.random() * 4)).addScaledVector(lat, (Math.random() - 0.5) * 4);
    z.win = win; z.state = 'outside';
    return z;
  }

  spawnElite(pos: THREE.Vector3, hp: number) {
    const z = this.make('elite', hp, 1.6);
    this.tintElite(z); z.roarT = 4; z.windup = 0; z.atk = 1.0;
    z.root.position.copy(pos); z.state = 'inside';
    return z;
  }

  private tintElite(z: Zombie) {
    z.elite = true; z.baseEm = 0x2a0000;
    for (const m of z.mats) { m.color.lerp(new THREE.Color(0x8a2a22), 0.35); m.emissive.setHex(z.baseEm); }
  }

  spawnDog(pos: THREE.Vector3, hp: number) {
    const z = this.make('dog', hp, 5.2 + Math.random() * 0.8);
    z.root.position.copy(pos); z.state = 'inside';
    return z;
  }

  play(z: Zombie, key: AnimKey, fade = 0.2) {
    if (z.cur === key) return;
    const a = z.acts[key] || z.acts.walk; if (!a) return;
    a.reset().setEffectiveWeight(1).fadeIn(fade).play();
    if (z.curAct && z.curAct !== a) z.curAct.fadeOut(fade);
    z.cur = key; z.curAct = a;
  }

  damage(z: Zombie, amount: number, isHead: boolean, o: KillOpts = {}) {
    if (z.dead) return null;
    if (z.elite) amount = Math.min(amount, z.maxHp * 0.2);
    z.hp -= amount; z.flash = 0.08;
    for (const m of z.mats) m.emissive.setHex(0x772222);
    if (z.hp <= 0) { this.kill(z, isHead, o); return { killed: true }; }
    if (!z.ty.dog && !z.elite && z.state === 'inside' && z.hitT <= 0 && Math.random() < 0.3 && z.acts.hit) { z.hitT = 0.4; this.play(z, 'hit', 0.08); }
    return { killed: false };
  }

  kill(z: Zombie, isHead: boolean, o: KillOpts = {}) {
    if (z.dead) return;
    z.dead = true; z.deadT = 0; z.flash = 0; z.headshot = isHead;
    if (isHead && z.headBone) z.headBone.scale.setScalar(0.01);
    if (z.ty.dog) { z.roll = Math.random() < 0.5 ? -1 : 1; z.lift = 0; }
    this.hitMeshes = this.hitMeshes.filter(m => m.userData.zombie !== z);
    this.play(z, 'death', 0.1);
    if (z.state === 'climb') z.root.position.y = 0;
    const em = o.shock ? 0x2f8fff : o.burn ? 0xff4a00 : 0;
    for (const m of z.mats) { m.emissive.setHex(em); if (o.burn) m.color.multiplyScalar(0.35); }
    if (o.fling) { z.vel = o.fling.clone(); z.spin = (Math.random() - 0.5) * 10; z.root.position.y += 0.05; }
    z.how = o;
    if (this.onDeath) this.onDeath(z);
  }

  killAll() { const out: Zombie[] = []; for (const z of this.list) if (!z.dead && !z.elite) { this.kill(z, false); out.push(z); } return out; }

  /** Death animation, fling physics and removal; true when the zombie is dead (handled). */
  private tickDead(z: Zombie, i: number, dt: number) {
    if (!z.dead) return false;
    const p = z.root.position;
    z.deadT += dt;
    if (z.vel) {
      p.addScaledVector(z.vel, dt); z.vel.y -= 20 * dt; z.root.rotation.x += z.spin! * dt;
      collideCircle(p, R, this.world.colliders, false);
      const g = this.world.groundAt(p.x, p.z, p.y);
      if (p.y <= g) { p.y = g; z.vel = null; z.root.rotation.x = 0; }
      return true;
    }
    if (z.roll) {
      // the dog's Death clip lost its root motion in the conversion (it thrashes standing up): drop it onto its side
      const k = Math.min(1, Math.max(0, (z.deadT - 0.1) / 0.45)), e = k < 1 ? 1 - (1 - k) ** 3 : 1;
      const bounce = k >= 1 ? Math.max(0, Math.sin(Math.min(1, (z.deadT - 0.55) / 0.25) * Math.PI)) * 0.06 : 0;
      z.root.rotation.z = z.roll * (e * 1.4 - bounce);
      const lift = e * 0.04; p.y += lift - z.lift!; z.lift = lift;
    }
    if (z.how && z.how.shock && z.deadT < 1.2) z.obj.rotation.z = Math.sin(z.deadT * 60) * 0.06;
    if (z.deadT > 2.2) p.y -= dt * 0.6;
    if (z.deadT > 4) this.remove(z, i);
    return true;
  }

  private remove(z: Zombie, i = this.list.indexOf(z)) {
    this.scene.remove(z.root);
    if (i >= 0) this.list.splice(i, 1);
    if (!z.dead) this.hitMeshes = this.hitMeshes.filter(m => m.userData.zombie !== z);
  }

  private followHead(z: Zombie) {
    if (!z.headBone) return;
    z.headBone.getWorldPosition(tmp); z.root.worldToLocal(tmp);
    z.head.position.set(tmp.x, tmp.y + 0.14, tmp.z);
  }

  /**
   * Host / solo simulation. `targets[0]` is the local player (used for sounds and LOD);
   * each zombie chases the nearest living target and calls `onHit` when it strikes one.
   */
  update(dt: number, targets: Target[], onHit: (z: Zombie, t: Target) => void) {
    const W = this.world, me = targets[0].pos;
    // routes through open doors and stairs, worked out once per target room: room → door to take next
    const hops = new Map<string, Map<string, Door>>();
    const nextDoor = (from: string, to: string) => {
      let m = hops.get(to);
      if (!m) {
        m = new Map(); hops.set(to, m);
        const seen = new Set([to]), q = [to];
        while (q.length) {
          const r = q.shift()!;
          for (const d of W.doors) {
            if (!d.open) continue;
            const o = d.a === r ? d.b : d.b === r ? d.a : null;
            if (o && !seen.has(o)) { seen.add(o); m.set(o, d); q.push(o); }
          }
        }
      }
      return m.get(from) ?? null;
    };
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i], p = z.root.position;
      this.tickLod(z, Math.hypot(p.x - me.x, p.z - me.z), dt);
      if (z.flash > 0) { z.flash -= dt; if (z.flash <= 0) for (const m of z.mats) m.emissive.setHex(z.baseEm); }
      if (this.tickDead(z, i, dt)) continue;
      let tgt = targets[0], bd = Infinity;
      for (const t of targets) {
        if (!t.alive) continue;
        const d = (t.pos.x - p.x) ** 2 + (t.pos.z - p.z) ** 2 + ((t.pos.y - p.y) * 2) ** 2;
        if (d < bd) { bd = d; tgt = t; }
      }
      const pp = tgt.pos, pr = W.roomAt(pp.x, pp.z, pp.y), tAlive = tgt.alive;
      z.groanT -= dt;
      if (z.groanT <= 0) { z.groanT = 3 + Math.random() * 7; if (p.distanceTo(me) < 14) this.sfx.groan(); }
      if (z.hitT > 0) z.hitT -= dt;

      let tx: number | null = null, tz: number | null = null, moving = true;
      /** Taking (or about to take) stairs; otherwise the flights are in the way like furniture. */
      let useStairs = false;
      if (z.state === 'outside') {
        const win = z.win!;
        tx = win.out.x; tz = win.out.z;
        if (Math.hypot(p.x - tx, p.z - tz) < 0.3) z.state = 'breaking';
      } else if (z.state === 'breaking') {
        const win = z.win!;
        moving = false; this.play(z, 'break');
        this.face(z, win.n.x, win.n.z, dt);
        if (win.blocked) z.plankT = 0;
        else if (win.count > 0) {
          z.plankT += dt;
          if (z.plankT > 1.1) { z.plankT = 0; win.setCount(win.count - 1); this.sfx.plank(); }
        } else { z.state = 'climb'; z.climbT = 0; }
      } else if (z.state === 'climb') {
        const win = z.win!;
        moving = false; this.play(z, 'walk');
        z.climbT += dt / 1.1;
        const k = Math.min(1, z.climbT);
        p.lerpVectors(win.out, win.in, k); p.y = Math.sin(k * Math.PI) * 1.05;
        if (k >= 1) { p.y = 0; z.state = 'inside'; }
      } else {
        const zr = W.roomAt(p.x, p.z, p.y), zst = W.stairsAt(p.x, p.z, p.y), pst = W.stairsAt(pp.x, pp.z, pp.y);
        tx = pp.x; tz = pp.z;
        useStairs = !!zst || !!pst;
        if (zst && zst !== pst) {
          // on a flight: keep going toward the target's floor
          const up = pp.y > p.y + 0.6 ? true : pp.y < p.y - 0.6 ? false : z.stairUp ?? pp.y >= p.y;
          z.stairUp = up; z.doorPhase = false;
          const e = up ? zst.head : zst.foot; tx = e.x; tz = e.z;
        } else if (!zst) {
          z.stairUp = undefined;
          if (zr !== z.navRoom) { z.navRoom = zr; z.doorPhase = false; }
          if (pst && zr && (zr.id === pst.lower || zr.id === pst.upper) && Math.abs(pp.y - p.y) > 0.8) {
            // the target is on stairs that start or end in this room: go to their end on this floor
            const e = zr.id === pst.upper ? pst.head : pst.foot;
            if (Math.hypot(p.x - e.x, p.z - e.z) > 0.6) { tx = e.x; tz = e.z; }
          } else if (zr && pr && zr !== pr) {
            const d = nextDoor(zr.id, pr.id);
            if (d?.stairs) useStairs = true;
            if (d) {
              const near = d.side[zr.id]!, far = d.side[d.a === zr.id ? d.b : d.a]!;
              if (!z.doorPhase && Math.hypot(p.x - near.x, p.z - near.z) < 0.8) z.doorPhase = true;
              const tg = z.doorPhase ? far : near; tx = tg.x; tz = tg.z;
            }
          } else z.doorPhase = false;
        }
        const dp = Math.hypot(pp.x - p.x, pp.z - p.z), level = Math.abs(pp.y - p.y) < 1.3; // no attacking through a floor
        const reach = z.elite ? 2.3 : z.ty.dog ? 1.4 : 1.25;
        if (z.elite) {
          z.roarT! -= dt;
          if (z.roarT! <= 0) { z.roarT = 9 + Math.random() * 5; this.onRoar && this.onRoar(z); }
          if (!z.enraged && z.hp < z.maxHp * 0.5) {
            z.enraged = true; z.speed = 3.1; z.baseEm = 0x661000; for (const m of z.mats) m.emissive.setHex(z.baseEm);
            this.onRoar && this.onRoar(z);
          }
        }
        if (z.elite && (z.windup! > 0 || (dp < reach && tAlive && level))) {
          moving = false; this.face(z, pp.x - p.x, pp.z - p.z, dt);
          if (z.windup! > 0) {
            z.windup! -= dt;
            if (z.windup! <= 0) { z.atk = z.enraged ? 1.1 : 1.6; this.onSlam && this.onSlam(z); }
          } else {
            this.play(z, 'idle', 0.2); z.atk -= dt;
            if (z.atk <= 0) { z.windup = 0.6; this.play(z, 'attack', 0.1); if (z.curAct) z.curAct.timeScale = 0.8; }
          }
        } else if (dp < reach && tAlive && level) {
          moving = false; this.face(z, pp.x - p.x, pp.z - p.z, dt);
          if (z.hitT <= 0) this.play(z, 'attack', 0.12);
          z.atk -= dt;
          if (z.atk <= 0) { z.atk = z.ty.dog ? 0.8 : 1.1; onHit(z, tgt); }
        } else z.atk = Math.max(z.atk, z.ty.dog ? 0.25 : 0.4);
      }

      if (moving && tx !== null && tz !== null) {
        const run = z.speed > 2.6;
        if (z.hitT <= 0) this.play(z, run ? 'run' : 'walk');
        if (z.curAct) z.curAct.timeScale = z.cur === 'run' ? z.speed / (z.ty.dog ? 5 : 4) : z.cur === 'walk' ? Math.max(0.7, z.speed / 1.3) : 1;
        let dx = tx - p.x, dz = tz - p.z; const d = Math.hypot(dx, dz) || 1;
        dx /= d; dz /= d;
        const sp = z.speed * (z.hitT > 0 ? 0.25 : 1);
        p.x += dx * sp * dt; p.z += dz * sp * dt;
        this.face(z, dx, dz, dt);
      }
      if (z.state === 'inside' || z.state === 'outside') {
        for (const o of this.list) {
          if (o === z || o.dead || o.state === 'climb') continue;
          const ox = p.x - o.root.position.x, oz = p.z - o.root.position.z, d2 = ox * ox + oz * oz;
          if (d2 < 0.5 && d2 > 1e-6) { const d = Math.sqrt(d2), push = (0.707 - d) * 0.5; p.x += ox / d * push; p.z += oz / d * push; }
        }
        collideCircle(p, z.elite ? 0.6 : R, W.colliders, false);
        if (!useStairs && W.stairBlocks.length) collideCircle(p, z.elite ? 0.6 : R, W.stairBlocks, false);
        if (W.voidBlocks.length) collideCircle(p, z.elite ? 0.6 : R, W.voidBlocks, false);
        if (z.state === 'inside') p.y = W.groundAt(p.x, p.z, p.y);
      }
      this.followHead(z);
    }
  }

  /** Host: compact state of every living zombie, for the snapshot sent to the other players. */
  snapshot(): ZSnap[] {
    const out: ZSnap[] = [];
    const q = (v: number) => Math.round(v * 100) / 100;
    for (const z of this.list) {
      if (z.dead) continue;
      const p = z.root.position;
      out.push([z.id, TYPE_KEYS.indexOf(z.type), q(p.x), q(p.y), q(p.z), q(z.root.rotation.y), Math.max(0, ANIM_KEYS.indexOf(z.cur ?? 'walk')), Math.ceil(z.hp), z.enraged ? 1 : 0]);
    }
    return out;
  }

  /** Guests: create / update the replicas from a host snapshot. */
  applySnapshot(snap: ZSnap[], now: number) {
    const byId = new Map<number, Zombie>();
    for (const z of this.list) byId.set(z.id, z);
    for (const [id, ti, x, y, zz, ry, ai, hp, fl] of snap) {
      let z = byId.get(id);
      if (!z) {
        const type = TYPE_KEYS[ti] ?? 'basic';
        z = this.make(type, hp, 1, id);
        if (type === 'elite') this.tintElite(z);
        z.state = 'inside'; z.root.position.set(x, y, zz); z.root.rotation.y = ry;
        this.onReplica?.(z);
      }
      if (z.dead) continue;
      z.net = { x, y, z: zz, ry, anim: ANIM_KEYS[ai] ?? 'walk', seen: now };
      z.hp = hp; if (hp > z.maxHp) z.maxHp = hp;
      if (fl & 1 && !z.enraged) { z.enraged = true; z.baseEm = 0x661000; for (const m of z.mats) m.emissive.setHex(z.baseEm); }
    }
  }

  byId(id: number) { return this.list.find(z => z.id === id); }

  /** Guests: move the replicas toward the latest snapshot, animate them, drop the stale ones. */
  updateRemote(dt: number, me: THREE.Vector3, now: number) {
    const k = Math.min(1, dt * 12);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i], p = z.root.position;
      this.tickLod(z, Math.hypot(p.x - me.x, p.z - me.z), dt);
      if (z.flash > 0) { z.flash -= dt; if (z.flash <= 0) for (const m of z.mats) m.emissive.setHex(z.baseEm); }
      if (this.tickDead(z, i, dt)) continue;
      const n = z.net;
      // not in the host's snapshots any more (despawned): drop it
      if (!n || now - n.seen > 1.5) { this.remove(z, i); continue; }
      const far = Math.hypot(n.x - p.x, n.z - p.z) > 3;
      if (far) p.set(n.x, n.y, n.z); else { p.x += (n.x - p.x) * k; p.y += (n.y - p.y) * k; p.z += (n.z - p.z) * k; }
      let d = n.ry - z.root.rotation.y; d = Math.atan2(Math.sin(d), Math.cos(d)); z.root.rotation.y += d * k;
      this.play(z, n.anim);
      z.groanT -= dt;
      if (z.groanT <= 0) { z.groanT = 3 + Math.random() * 7; if (p.distanceTo(me) < 14) this.sfx.groan(); }
      this.followHead(z);
    }
  }

  /** Animation and outline level of detail: far zombies animate at a lower rate and lose their outline. */
  tickLod(z: Zombie, dist: number, dt: number) {
    const outline = dist < this.lod.outlineDist || !!z.elite;
    if (z.outlines.length && z.outlines[0].visible !== outline) for (const o of z.outlines) o.visible = outline;
    z.animAcc += dt;
    if (dist < this.lod.animDist || z.elite || z.dead || z.animAcc >= 1 / FAR_ANIM_HZ) { z.mixer.update(z.animAcc); z.animAcc = 0; }
  }

  face(z: Zombie, dx: number, dz: number, dt: number) {
    const a = Math.atan2(dx, dz); let d = a - z.root.rotation.y;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    z.root.rotation.y += d * Math.min(1, dt * 8);
  }
}
