import * as THREE from 'three';
import { box, outlined, type World, type GameWindow } from './world';
import { A, instance, type ModelKey } from './assets';
import type { Zombies, Zombie, KillOpts } from './zombies';
import type { Player } from './player';
import type { Sfx } from './audio';
import { FACING_VEC, type MapData, type Vec2, type WallMount } from '../maps/format';
import { FLOOR_H, mountPoint, mountRoom, WALL_H } from '../maps/layout';

const unitBox = new THREE.BoxGeometry(1, 1, 1);
const boltMats: Record<number, THREE.MeshBasicMaterial> = {};
const boltMat = (c: number) => boltMats[c] || (boltMats[c] = new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
const coreMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

export function makeBolt(a: THREE.Vector3, b: THREE.Vector3, color = 0x7fd4ff, thick = 0.035, jag = 0.35) {
  const g = new THREE.Group();
  const len = a.distanceTo(b), n = Math.max(3, Math.round(len / 0.4));
  const dir = b.clone().sub(a).normalize();
  const up = Math.abs(dir.y) > 0.9 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const p1 = new THREE.Vector3().crossVectors(dir, up).normalize(), p2 = new THREE.Vector3().crossVectors(dir, p1);
  const pts = [a.clone()];
  for (let i = 1; i < n; i++) {
    const p = a.clone().lerp(b, i / n), s = Math.sin(i / n * Math.PI) * jag;
    p.addScaledVector(p1, (Math.random() - 0.5) * 2 * s).addScaledVector(p2, (Math.random() - 0.5) * 2 * s); pts.push(p);
  }
  pts.push(b.clone());
  for (let i = 0; i < pts.length - 1; i++) {
    const s = pts[i], e = pts[i + 1], l = s.distanceTo(e);
    for (const [m, t] of [[boltMat(color), thick * 2.8], [coreMat, thick]] as const) {
      const seg = new THREE.Mesh(unitBox, m); seg.scale.set(t, t, l + t);
      seg.position.copy(s).lerp(e, 0.5); seg.lookAt(e); g.add(seg);
    }
  }
  return g;
}

function addCol(world: World, obj: THREE.Object3D) {
  // parents first: called while building, before any render has computed the group's world matrix
  obj.updateWorldMatrix(true, true);
  const b = new THREE.Box3().setFromObject(obj);
  // as tall as a floor, from the floor it stands on
  const y0 = Math.max(0, Math.floor((b.min.y + 0.3) / FLOOR_H)) * FLOOR_H;
  world.colliders.push({ minX: b.min.x, maxX: b.max.x, minZ: b.min.z, maxZ: b.max.z, y0, y1: y0 + WALL_H, type: 'wall', active: true });
}

function switchAt(scene: THREE.Object3D, pos: THREE.Vector3, normal: THREE.Vector3) {
  const g = new THREE.Group(); g.position.copy(pos); g.lookAt(pos.clone().add(normal));
  g.add(box(0.42, 0.62, 0.07, 0x3a3f46));
  const stripe = box(0.42, 0.08, 0.075, 0xe8b04a); stripe.position.y = -0.27; g.add(stripe);
  const pivot = new THREE.Group(); pivot.position.set(0, -0.02, 0.05); g.add(pivot);
  const lever = box(0.06, 0.26, 0.06, 0xd8342a); lever.position.y = 0.13; pivot.add(lever);
  const knob = box(0.1, 0.07, 0.1, 0x1d2024); knob.position.y = 0.27; pivot.add(knob);
  const lampMat = new THREE.MeshBasicMaterial({ color: 0x3dff7a });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.05), lampMat); lamp.position.set(0.14, 0.22, 0.04); g.add(lamp);
  pivot.rotation.x = 0.6;
  scene.add(g); return { g, pivot, lampMat };
}
interface Zone { minX: number; maxX: number; minZ: number; maxZ: number }
/** In the zone of a trap (traps are on the ground floor: not someone upstairs, over it). */
const inZone = (p: { x: number; y: number; z: number }, z: Zone) => p.y < 1.5 && p.x > z.minX && p.x < z.maxX && p.z > z.minZ && p.z < z.maxZ;

export interface TrapCtx {
  zombies: Zombies; player: Player; sfx: Sfx;
  kill(z: Zombie, o: KillOpts): void;
  hurt(d: number): void;
  near(x: number, z: number, r: number): boolean;
}
interface TrapDef {
  id: string; name: string; cost: number; dur: number; cd: number; zone?: Zone;
  swPos: THREE.Vector3; swN: THREE.Vector3;
  requires?: () => boolean; reqMsg?: string;
  start(this: Trap, c: TrapCtx): void; end(this: Trap, c: TrapCtx): void; run(this: Trap, dt: number, c: TrapCtx): void;
}
export interface Trap extends TrapDef {
  sw: ReturnType<typeof switchAt>; pos: THREE.Vector3; state: 'ready' | 'active' | 'cooldown'; t: number; tick: number; fxT?: number;
}

export function buildTraps(scene: THREE.Object3D, world: World, map: MapData) {
  const list: Trap[] = [];
  const make = (def: TrapDef) => {
    const sw = switchAt(scene, def.swPos, def.swN);
    const t: Trap = { ...def, sw, pos: def.swPos.clone().setY(0), state: 'ready', t: 0, tick: 0 };
    list.push(t); return t;
  };
  const swAt = (m: WallMount) => {
    const [x, z] = mountPoint(m, 0.04), n = FACING_VEC[m.facing];
    return { swPos: new THREE.Vector3(x, 1.45, z), swN: new THREE.Vector3(n[0], 0, n[1]) };
  };
  const shutters: { w: GameWindow; s: THREE.Group; target: number }[] = [];
  for (const o of map.objects) if (o.kind === 'trap') {
    if (o.trap === 'electric') electric(o.at, o.switch);
    else if (o.trap === 'fire') fire(o.at, o.rot ?? 0, o.switch);
    else shutter(o.switch);
  }

  // --- Electric doorway ---
  function electric(at: Vec2, sw: WallMount) {
    const door = world.doors.find(d => Math.hypot(d.center.x - at[0], d.center.z - at[1]) < 0.05);
    if (!door) return;
    const c = door.center, alongX = Math.abs(door.side[door.a]!.z - c.z) > 0.5; // the door's wall runs along X
    const u = alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);   // along the wall
    const hw = (alongX ? door.collider.maxX - door.collider.minX : door.collider.maxZ - door.collider.minZ) / 2;
    const ez = alongX ? { minX: c.x - hw, maxX: c.x + hw, minZ: c.z - 0.8, maxZ: c.z + 0.8 } : { minX: c.x - 0.8, maxX: c.x + 0.8, minZ: c.z - hw, maxZ: c.z + hw };
    const emitters = [-1, 1].map(sg => {
      const e = alongX ? box(0.1, 2.3, 0.5, 0x2c3138) : box(0.5, 2.3, 0.1, 0x2c3138);
      e.position.copy(c).addScaledVector(u, sg * (hw - 0.08)).setY(1.15); scene.add(e);
      const strip = new THREE.Mesh(alongX ? new THREE.BoxGeometry(0.02, 2.0, 0.12) : new THREE.BoxGeometry(0.12, 2.0, 0.02), new THREE.MeshBasicMaterial({ color: 0x2a5a80 }));
      strip.position.copy(c).addScaledVector(u, sg * (hw - 0.14)).setY(1.15); scene.add(strip);
      return strip;
    });
    const eLight = new THREE.PointLight(0x7fd4ff, 0, 9, 1.4); eLight.position.copy(c).setY(1.4); scene.add(eLight);
    const eBolts = new THREE.Group(); scene.add(eBolts);
    make({
      id: 'elec', name: 'ELECTRIC TRAP', cost: 1000, dur: 20, cd: 45, zone: ez, ...swAt(sw),
      requires: () => door.open, reqMsg: 'Open this door first',
      start() { emitters.forEach(s => s.material.color.set(0x9fe6ff)); },
      end() { eBolts.clear(); eLight.intensity = 0; emitters.forEach(s => s.material.color.set(0x2a5a80)); },
      run(dt, ctx) {
        this.fxT = (this.fxT || 0) - dt;
        if (this.fxT <= 0) {
          this.fxT = 0.06; eBolts.clear();
          for (let i = 0; i < 3; i++) {
            const y1 = 0.2 + Math.random() * 2.0, y2 = 0.2 + Math.random() * 2.0;
            eBolts.add(makeBolt(c.clone().addScaledVector(u, -(hw - 0.14)).setY(y1), c.clone().addScaledVector(u, hw - 0.14).setY(y2), 0x7fd4ff, 0.03, 0.4));
          }
          eLight.intensity = 10 + Math.random() * 14;
          if (ctx.near(c.x, c.z, 16)) ctx.sfx.zap(0.25);
        }
        for (const z of ctx.zombies.list) if (!z.dead && inZone(z.root.position, ez)) ctx.kill(z, { shock: true });
        this.tick -= dt;
        if (inZone(ctx.player.pos, ez) && this.tick <= 0) { this.tick = 0.3; ctx.hurt(30); }
      },
    });
  }

  // --- Fire grate ---
  function fire(at: Vec2, rot: 0 | 1, sw: WallMount) {
    const [gx, gz] = at, hx = rot ? 1.8 : 1.0, hz = rot ? 1.0 : 1.8;
    const fz = { minX: gx - hx, maxX: gx + hx, minZ: gz - hz, maxZ: gz + hz };
    const grate = new THREE.Group(); grate.position.set(gx, 0.02, gz); grate.rotation.y = rot ? Math.PI / 2 : 0; scene.add(grate);
    const gm = new THREE.MeshLambertMaterial({ color: 0x26221f });
    grate.add(new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.04, 3.6), gm));
    const heatMat = new THREE.MeshBasicMaterial({ color: 0x3a1408 });
    for (let i = -3; i <= 3; i++) { const bar = new THREE.Mesh(new THREE.BoxGeometry(1.9, 0.05, 0.08), heatMat); bar.position.set(0, 0.01, i * 0.5); grate.add(bar); }
    const edge = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.03, 3.7), new THREE.MeshBasicMaterial({ color: 0xe8b04a })); edge.position.y = -0.005; grate.add(edge);
    const fLight = new THREE.PointLight(0xff7a2a, 0, 10, 1.3); fLight.position.set(gx, 1.2, gz); scene.add(fLight);
    const flameMats = [0xff5a10, 0xffb030, 0xffe070].map(col => new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
    const flameGeo = new THREE.ConeGeometry(0.16, 0.6, 5);
    const flames: THREE.Mesh[] = [];
    for (let i = 0; i < 34; i++) {
      const m = new THREE.Mesh(flameGeo, flameMats[i % 3]);
      m.userData = { x: fz.minX + 0.1 + Math.random() * (2 * hx - 0.2), z: fz.minZ + 0.1 + Math.random() * (2 * hz - 0.2), ph: Math.random(), sp: 1.2 + Math.random() };
      m.visible = false; scene.add(m); flames.push(m);
    }
    const room = world.roomAt(gx, gz);
    make({
      id: 'fire', name: 'FIRE TRAP', cost: 1000, dur: 20, cd: 45, zone: fz, ...swAt(sw),
      requires: room ? () => room.open : undefined,
      start() { heatMat.color.set(0xff6a1a); flames.forEach(f => f.visible = true); },
      end() { heatMat.color.set(0x3a1408); flames.forEach(f => f.visible = false); fLight.intensity = 0; },
      run(dt, ctx) {
        for (const f of flames) {
          const ud = f.userData; ud.ph = (ud.ph + dt * ud.sp) % 1;
          f.position.set(ud.x + Math.sin(ud.ph * 9) * 0.05, 0.25 + ud.ph * 1.3, ud.z);
          f.scale.setScalar(1.3 * (1 - ud.ph) + 0.15);
        }
        fLight.intensity = 14 + Math.random() * 8;
        this.fxT = (this.fxT || 0) - dt;
        if (this.fxT <= 0) { this.fxT = 0.4; if (ctx.near(gx, gz, 16)) ctx.sfx.fire(); }
        for (const z of ctx.zombies.list) {
          if (z.dead || !inZone(z.root.position, fz)) continue;
          z.burnT = (z.burnT || 0) + dt;
          if (z.burnT > 0.45) ctx.kill(z, { burn: true });
        }
        this.tick -= dt;
        if (inZone(ctx.player.pos, fz) && this.tick <= 0) { this.tick = 0.3; ctx.hurt(25); }
      },
    });
  }

  // --- Armored shutters on the windows of the switch's room ---
  function shutter(sw: WallMount) {
    const room = mountRoom(map, sw);
    const mine = world.windows.filter(w => room && w.room === room.id).map(w => {
      const alongX = Math.abs(w.n.z) > 0.5, ww = (alongX ? w.collider.maxX - w.collider.minX : w.collider.maxZ - w.collider.minZ) + 0.3;
      const s = new THREE.Group();
      const mm = new THREE.MeshLambertMaterial({ color: 0x6b7078 });
      s.add(outlined(new THREE.BoxGeometry(alongX ? ww : 0.1, 1.45, alongX ? 0.1 : ww), mm));
      for (let i = -2; i <= 2; i++) {
        const r = outlined(new THREE.BoxGeometry(alongX ? ww : 0.13, 0.05, alongX ? 0.13 : ww), new THREE.MeshLambertMaterial({ color: 0x4a4f56 }));
        r.position.y = i * 0.27; s.add(r);
      }
      const hzb = outlined(new THREE.BoxGeometry(alongX ? ww : 0.14, 0.12, alongX ? 0.14 : ww), new THREE.MeshLambertMaterial({ color: 0xe8b04a }));
      hzb.position.y = -0.66; s.add(hzb);
      s.position.copy(w.center).addScaledVector(w.n, 0.3); s.position.y = 3.0; s.visible = false; scene.add(s);
      const sh = { w, s, target: 3.0 }; shutters.push(sh); return sh;
    });
    make({
      id: 'shutter', name: 'ARMORED SHUTTERS', cost: 750, dur: 25, cd: 50, ...swAt(sw),
      start(ctx) {
        ctx.sfx.slam();
        for (const sh of mine) {
          sh.w.blocked = true; sh.s.visible = true; sh.target = 1.72;
          for (const z of ctx.zombies.list) if (!z.dead && z.win === sh.w && z.state === 'climb') ctx.kill(z, {});
        }
      },
      end(ctx) { ctx.sfx.slam(); for (const sh of mine) { sh.w.blocked = false; sh.target = 3.0; } },
      run() {},
    });
  }

  return {
    list,
    activate(t: Trap, c: TrapCtx) { t.state = 'active'; t.t = t.dur; t.tick = 0; t.start(c); c.sfx.lever(); },
    update(dt: number, c: TrapCtx, time: number) {
      for (const sh of shutters) {
        const y = sh.s.position.y;
        if (Math.abs(y - sh.target) > 0.001) sh.s.position.y = sh.target < y ? Math.max(sh.target, y - dt * 9) : Math.min(sh.target, y + dt * 1.5);
        else if (sh.target === 3.0) sh.s.visible = false;
      }
      for (const t of list) {
        if (t.state === 'active') {
          t.t -= dt; t.run(dt, c);
          t.sw.pivot.rotation.x += (-0.6 - t.sw.pivot.rotation.x) * Math.min(1, dt * 12);
          t.sw.lampMat.color.set(Math.sin(time * 14) > 0 ? 0xffa030 : 0x5a2a00);
          if (t.t <= 0) { t.state = 'cooldown'; t.t = t.cd; t.end(c); }
        } else if (t.state === 'cooldown') {
          t.t -= dt; t.sw.lampMat.color.set(0xff3b2f);
          t.sw.pivot.rotation.x += (0.6 - t.sw.pivot.rotation.x) * Math.min(1, dt * 3);
          if (t.t <= 0) t.state = 'ready';
        } else t.sw.lampMat.color.set(t.requires && !t.requires() ? 0x553322 : 0x3dff7a);
      }
    },
  };
}
export type Traps = ReturnType<typeof buildTraps>;

/**
 * The Overclock machine, assembled from Sci-Fi Essentials Kit props: a grilled crate as the base, the kit's
 * animated chest on top as the chamber (it opens to take the weapon), two barrels topped with glowing tubes.
 * Local +Z is the front. `slotLocal` = where the weapon floats above the open chest, `insideLocal` = in the chest.
 */
export function buildPap(scene: THREE.Object3D, world: World, x: number, z: number, ry: number, y = 0) {
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry;
  const fit = (key: ModelKey, scale: number) => {
    const o = instance(key); o.scale.multiplyScalar(scale); g.add(o);
    const b = new THREE.Box3().setFromObject(o); return { o, b };
  };
  const crate = fit('papCrate', 0.72);                                     // 1.13 × 1.08 × 1.08
  const top = crate.b.max.y;
  const chest = fit('papChest', 0.68);                                     // 1.25 × 0.64 × 0.67, pivot off-centre in Z
  chest.o.position.set(0, top - chest.b.min.y, -(chest.b.min.z + chest.b.max.z) / 2);
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xc58aff });
  for (const sx of [-1, 1]) {
    const barrel = fit('papBarrel', 1.0);
    barrel.o.position.x = sx * (crate.b.max.x + (barrel.b.max.x - barrel.b.min.x) / 2 + 0.03);
    const tube = fit('papTube', 1.7);
    tube.o.traverse(o => { const m = o as THREE.Mesh; if (m.isMesh && !m.userData.outline) m.material = glowMat; }); // the liquid glows in the machine's colour
    tube.o.position.set(barrel.o.position.x, barrel.b.max.y - tube.b.min.y, 0);
  }
  // glowing strip across the front of the base
  const panel = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.08, 0.02), glowMat); panel.position.set(0, top * 0.82, crate.b.max.z + 0.012); g.add(panel);
  const light = new THREE.PointLight(0xb070ff, 6, 6, 1.5); light.position.set(0, top + 0.9, 0.9); g.add(light);

  // chest lid: Open / Close clips, held on their last frame
  const mixer = new THREE.AnimationMixer(chest.o), clips = A.models.papChest?.clips ?? [];
  const act = (n: string) => { const c = clips.find(c => c.name === n); if (!c) return null; const a = mixer.clipAction(c); a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; return a; };
  const open = act('Open'), close = act('Close');
  close?.play(); mixer.setTime(10); // start closed
  let isOpen = false;
  const setOpen = (v: boolean) => {
    if (v === isOpen) return; isOpen = v;
    const a = v ? open : close, b = v ? close : open;
    b?.stop(); a?.reset().play();
  };

  // collisions and bullets: one box over the whole machine
  const w = 2 * (crate.b.max.x + 0.6), h = top + 0.64;
  const hull = new THREE.Mesh(new THREE.BoxGeometry(w, h, 1.1), new THREE.MeshBasicMaterial({ visible: false }));
  hull.position.y = h / 2; g.add(hull);
  scene.add(g); world.solids.push(hull);
  addCol(world, hull);
  return {
    g, pos: new THREE.Vector3(x, y, z), light, glowMat, setOpen, update: (dt: number) => mixer.update(dt),
    slotLocal: new THREE.Vector3(0, top + 0.68, 0.12), insideLocal: new THREE.Vector3(0, top + 0.08, 0.05),
  };
}
export type Pap = ReturnType<typeof buildPap>;
