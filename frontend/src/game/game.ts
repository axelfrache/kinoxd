import * as THREE from 'three';
import { buildWorld, outlined, collideCircle, type WallBuy, type Door, type PerkMachine, type GameWindow, type MysteryBox } from './world';
import { KnifeView, KNIFE, knifeDip } from './knife';
import { WEAPONS, BOX_POOL, BOX_WEIGHT, PAP_COST, papDef, buildViewModel, buildGrenadeHand, gunModel, viewScale, adsOffset, viewHip, viewAdsZ, type WeaponDef } from './weapons';
import { buildTraps, buildPap, makeBolt, type Trap, type Pap, type TrapCtx } from './traps';
import { loadAll, A } from './assets';
import { PERKS } from './perks';
import { isTouchDevice, loadTouchSettings, saveTouchSettings, TOUCH_LOOK, type TouchSettings } from './touch';
import { canFullscreen, enterFullscreen, exitFullscreen, isFullscreen, onFullscreenChange } from './fullscreen';
import { FACING_VEC, facingYaw, floorOf, type MapData } from '../maps/format';
import { floorY, mountPoint } from '../maps/layout';
import { builtinMap, DEFAULT_MAP_ID } from '../maps/builtin';
import { createSky, NIGHT_HORIZON, BLOOD_HORIZON } from './sky';
import { Zombies, type Zombie, type KillOpts, type Target } from './zombies';
import { Player } from './player';
import { pierce } from './penetration';
import { sfx, initAudio, withVolume } from './audio';
import { Avatars } from './avatars';
import type { NetClient } from '../net/client';
import { r2, type DropId, type GameMsg, type LifeState, type PeerAnim, type PeerSnap, type PlayerInfo, type Vec3 } from '../net/protocol';
import type { HudStore, HudState } from './hudStore';
import { MODES, zCount, zHp as baseHp, dogHp, isDogRound, type GameMode, type ModeRules } from './modes';

/** Another player in a co-op game, as last reported by their own browser. */
interface Peer { id: number; name: string; char: number; st: LifeState; pts: number; kills: number; pos: THREE.Vector3; snap: PeerSnap | null }
interface InvWeapon { def: WeaponDef; base: WeaponDef; lvl: number; mag: number; reserve: number; inMachine?: boolean }
type Interact =
  | { kind: 'wall'; o: WallBuy } | { kind: 'door'; o: Door } | { kind: 'perk'; o: PerkMachine }
  | { kind: 'box'; o: MysteryBox } | { kind: 'pap'; o: Pap } | { kind: 'trap'; o: Trap } | { kind: 'window'; o: GameWindow }
  | { kind: 'revive'; o: Peer };
interface Fx { m: THREE.Mesh; v: THREE.Vector3; life: number }
interface TFx { m: THREE.Object3D; life: number; max: number; upd?: (k: number, dt: number) => void }

const hex = (n: number) => '#' + n.toString(16).padStart(6, '0');

/** What the on-screen controls drive. */
export interface TouchApi {
  /** Joystick: x right, y forward, length 0-1. */
  move(x: number, y: number): void;
  /** Swipe, in screen pixels. */
  look(dx: number, dy: number): void;
  fire(down: boolean): void;
  aim(): void; sprint(on: boolean): void; jump(down: boolean): void; crouch(): void;
  reload(): void; knife(): void; nade(): void; swap(): void; pause(): void;
  /** Like the F key: a press buys or opens, holding rebuilds barricades and revives. */
  use(down: boolean): void;
  /** Lets go of everything (controls hidden). */
  release(): void;
  /** Asks for fullscreen (call it from a tap handler). */
  fullscreen(): void;
  setSettings(patch: Partial<TouchSettings>): void;
}

export interface GameApi {
  /**
   * Solo when `net` is omitted; otherwise a co-op game in the client's room (the room host simulates the zombies).
   * Plays `map` (already validated) or the default map.
   */
  start(mode: GameMode, net?: NetClient, map?: MapData): void;
  /** On-screen controls (phones). */
  touch: TouchApi; resume(): void; restart(): void; quit(): void; toggleFullscreen(): void; setSens(v: number): void; dispose(): void;
}

export async function createGame(container: HTMLElement, hud: HudStore): Promise<GameApi> {
  // ---------- lifecycle helpers ----------
  const disposers: (() => void)[] = [];
  const timers = new Set<number>();
  function on<K extends keyof WindowEventMap>(t: Window, type: K, f: (e: WindowEventMap[K]) => void, o?: AddEventListenerOptions): void;
  function on<K extends keyof DocumentEventMap>(t: Document, type: K, f: (e: DocumentEventMap[K]) => void, o?: AddEventListenerOptions): void;
  function on<K extends keyof HTMLElementEventMap>(t: HTMLElement, type: K, f: (e: HTMLElementEventMap[K]) => void, o?: AddEventListenerOptions): void;
  function on(t: EventTarget, type: string, f: (e: never) => void, o?: AddEventListenerOptions) {
    const h = f as unknown as EventListener;
    t.addEventListener(type, h, o); disposers.push(() => t.removeEventListener(type, h, o));
  }
  const later = (f: () => void, ms: number) => { const id = window.setTimeout(() => { timers.delete(id); f(); }, ms); timers.add(id); return id; };

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  // phones: fewer pixels, steadier frame rate
  renderer.setPixelRatio(Math.min(devicePixelRatio, isTouchDevice() ? 1.25 : 1.5)); renderer.setSize(innerWidth, innerHeight); renderer.autoClear = false;
  container.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = NIGHT_HORIZON.clone(); scene.fog = new THREE.Fog(NIGHT_HORIZON.getHex(), 22, 95);
  const bg = scene.background as THREE.Color, fog = scene.fog as THREE.Fog;
  let bloodK = 0; // 0 → 1 while a dog round turns the sky red
  const camera = new THREE.PerspectiveCamera(75, innerWidth / innerHeight, 0.05, 200); camera.rotation.order = 'YXZ';
  scene.add(new THREE.HemisphereLight(0x7f8fc4, 0x2a2520, 0.75));
  const moon = new THREE.DirectionalLight(0xa9bcf0, 0.6); scene.add(moon);
  const vScene = new THREE.Scene(), vCam = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.01, 10);
  vScene.add(new THREE.HemisphereLight(0xdfe6ff, 0x3a332c, 2.2));
  const vd = new THREE.DirectionalLight(0xffffff, 1.2); vd.position.set(1, 2, 1); vScene.add(vd);
  const flashLight = new THREE.PointLight(0xffc870, 0, 8, 2); scene.add(flashLight);
  on(window, 'resize', () => {
    renderer.setSize(innerWidth, innerHeight);
    for (const c of [camera, vCam]) { c.aspect = innerWidth / innerHeight; c.updateProjectionMatrix(); }
  });

  await loadAll(p => { hud.set({ cta: 'LOADING ' + Math.round(p * 100) + '%' }); });
  hud.set({ cta: 'CLICK TO PLAY · FULLSCREEN' });
  const sky = createSky(A.sky); scene.add(sky.mesh);
  moon.position.copy(sky.moonDir).multiplyScalar(50); // moonlight comes from the moon of the panorama
  /** Everything a map puts in the scene, under one group so another map can replace it before a game. */
  function buildLevel(map: MapData) {
    const root = new THREE.Group(); scene.add(root);
    const world = buildWorld(root, map);
    for (const o of map.objects) {
      const y = floorY(floorOf(o));
      if (o.kind === 'wallbuy') {
        const [x, z] = mountPoint(o), n = FACING_VEC[o.facing];
        world.addWallBuy(WEAPONS[o.weapon], new THREE.Vector3(x, y + 1.5, z), new THREE.Vector3(n[0], 0, n[1]));
      } else if (o.kind === 'perk') world.addPerk(PERKS[o.perk], o.at[0], o.at[1], y);
    }
    const oc = map.objects.find(o => o.kind === 'overclock')!; // required by the validator
    const papM = buildPap(root, world, oc.at[0], oc.at[1], facingYaw(oc.facing), floorY(floorOf(oc)));
    const traps = buildTraps(root, world, map);
    const spawns = map.objects.flatMap(o => o.kind === 'spawn' ? [o.at] : []);
    return { map, root, world, papM, traps, spawns };
  }
  let level = buildLevel(builtinMap(DEFAULT_MAP_ID)!);
  let { world, papM, traps } = level;
  /** Where player `char` (0-3) starts: one spawn each, or (co-op) side by side around the only one. */
  const spawnPoint = (char: number) => {
    const sp = level.spawns, [x, z] = sp[char % sp.length];
    return new THREE.Vector3(x + (net && sp.length === 1 ? char - 1.5 : 0), 0, z);
  };
  const myChar = () => net?.state.players.find(pl => pl.id === net!.state.you)?.char ?? 0;

  const zombies = new Zombies(scene, world, sfx);
  const player = new Player(camera);
  player.ground = (x, z, y) => world.groundAt(x, z, y); // `world` is replaced when another map is played
  const G = {
    state: 'menu' as 'menu' | 'play' | 'over', paused: false, locked: false, noLock: false, round: 0, inRound: false, breakT: 0,
    points: 500, kills: 0, heads: 0, toSpawn: 0, spawnT: 0, inv: [] as InvWeapon[], cur: 0, vm: null as THREE.Group | null,
    fireT: 0, reloadT: 0, reloading: false, mouseDown: false, clicked: false, swapT: 0, knifeT: 0, knifeHit: false, knifeSide: 1, knifeTarget: null as Zombie | null, knifeReady: 0,
    recoil: 0, bloom: 0, flashT: 0, perks: new Set<string>(), powers: { x2: 0, insta: 0 } as Record<'x2' | 'insta', number>,
    drops: [] as { id: DropId; m: THREE.Mesh; life: number; key: number; y: number }[], dropsRound: 0,
    repairT: 0, repairPts: 0, time: 0, interact: null as Interact | null, dogRound: false, lastKill: new THREE.Vector3(),
    box: { state: 'idle' as 'idle' | 'rolling' | 'ready', t: 0, def: null as WeaponDef | null, model: null as THREE.Group | null, swapT: 0 },
    nades: 2, nadeList: [] as { m: THREE.Mesh; v: THREE.Vector3; fuse: number; bounced: number }[], throwT: 0, nadeOut: false,
    shots: [] as { m: THREE.Mesh; v: THREE.Vector3; d: WeaponDef; life: number }[], tfx: [] as TFx[], recoilRec: 0, lastShot: 0, aatT: -9,
    pap: { state: 'idle' as 'idle' | 'working' | 'ready', t: 0, w: null as InvWeapon | null, model: null as THREE.Group | null, upgraded: false },
    elitePending: 0, eliteAt: 0, eliteT: 0 as number | undefined, wantFs: undefined as boolean | undefined, pauseAt: 0,
  };
  // ---------- Co-op ----------
  let net: NetClient | null = null;
  let isHost = true; // a solo game is its own host
  const avatars = new Avatars(scene);
  const peers = new Map<number, Peer>();
  /** Local player's co-op life: 0 alive, 1 down (bleeding out), 2 dead until the next round. */
  const life = { st: 0 as LifeState, bleedT: 0, reviveT: 0, reviveId: 0, overT: 0 };
  const BLEED_OUT = 30, REVIVE_TIME = 3, NET_HZ = 15;
  let netAcc = 0, dropKey = 0;
  const send = (to: 'all' | 'host' | number, d: GameMsg) => { net?.send(to, d); };
  const myId = () => net?.state.you ?? 0;
  const v3 = (v: THREE.Vector3): Vec3 => [r2(v.x), r2(v.y), r2(v.z)];
  const killFx = (o: KillOpts) => (o.shock ? 1 : o.burn ? 2 : 0) as 0 | 1 | 2;
  /** Who zombies can chase: the local player first (sounds, LOD), then the other players. */
  function targets(): Target[] {
    const t: Target[] = [{ id: myId(), pos: player.pos, alive: player.alive && life.st === 0 }];
    for (const pe of peers.values()) if (pe.snap) t.push({ id: pe.id, pos: pe.pos, alive: pe.st === 0 });
    return t;
  }

  const nadeVm = buildGrenadeHand(); nadeVm.visible = false; vScene.add(nadeVm);
  const boomLight = new THREE.PointLight(0xffa040, 0, 14, 1.4); scene.add(boomLight);
  const knifeView = new KnifeView(); vScene.add(knifeView.group);
  const spawnLight = new THREE.PointLight(0xff6040, 0, 10, 1.5); scene.add(spawnLight);
  zombies.onDeath = z => {
    G.lastKill.copy(z.root.position);
    if (net && isHost) { const o = z.how ?? {}; send('all', { k: 'zdie', id: z.id, h: !!z.headshot, f: o.fling ? v3(o.fling) : undefined, o: killFx(o) }); }
    if (z.elite) {
      addPoints(500); // team reward: every player gets it
      if (isHost) spawnDrop((['max', 'x2', 'insta', 'nuke'] as DropId[])[Math.floor(Math.random() * 4)], inside(z.root.position) ? z.root.position : player.pos);
      banner('THE BUTCHER HAS FALLEN', '+500', 3); sfx.roar(true);
    }
    if (inside(z.root.position)) later(() => world.addBlood(z.root.position.x + (Math.random() - 0.5) * 0.6, z.root.position.z + (Math.random() - 0.5) * 0.6, z.root.position.y), 500);
  };

  zombies.onReplica = z => {
    if (!z.elite) return;
    banner('THE BUTCHER', 'An elite approaches', 3); sfx.thunder(); later(() => sfx.roar(), 500);
  };

  // ---------- FX ----------
  const fxPool: Fx[] = [], fxGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
  function burst(pos: THREE.Vector3, color: number, n: number, spd = 3) {
    for (let i = 0; i < n; i++) {
      const m = new THREE.Mesh(fxGeo, new THREE.MeshBasicMaterial({ color }));
      m.position.copy(pos);
      fxPool.push({ m, v: new THREE.Vector3((Math.random() - 0.5) * spd, Math.random() * spd, (Math.random() - 0.5) * spd), life: 0.5 + Math.random() * 0.3 });
      scene.add(m);
    }
  }
  function updateFx(dt: number) {
    for (let i = G.tfx.length - 1; i >= 0; i--) {
      const f = G.tfx[i]; f.life -= dt;
      if (f.life <= 0) { scene.remove(f.m); G.tfx.splice(i, 1); continue; }
      if (f.upd) f.upd(f.life / f.max, dt);
    }
    boomLight.intensity = Math.max(0, boomLight.intensity - dt * 200);
    for (let i = fxPool.length - 1; i >= 0; i--) {
      const f = fxPool[i]; f.life -= dt; f.v.y -= 12 * dt; f.m.position.addScaledVector(f.v, dt);
      if (f.v.y < 0) { const g = world.groundAt(f.m.position.x, f.m.position.z, f.m.position.y) + 0.03; if (f.m.position.y < g) { f.m.position.y = g; f.v.set(0, 0, 0); } }
      if (f.life <= 0) { scene.remove(f.m); (f.m.material as THREE.Material).dispose(); fxPool.splice(i, 1); }
    }
  }

  // ---------- Timed FX ----------
  const sphGeo = new THREE.IcosahedronGeometry(1, 1), ringGeo = new THREE.RingGeometry(0.75, 1, 28);
  const tfx = (m: THREE.Object3D, life: number, upd?: TFx['upd']) => { scene.add(m); G.tfx.push({ m, life, max: life, upd }); };
  function fxBoom(pos: THREE.Vector3, r: number, color: number) {
    const mm = new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false });
    const m = new THREE.Mesh(sphGeo, mm);
    m.position.copy(pos);
    tfx(m, 0.35, k => { m.scale.setScalar(r * (0.25 + 0.75 * Math.sqrt(1 - k))); mm.opacity = 0.6 * k * k; });
    const sMat = new THREE.MeshLambertMaterial({ color: 0x2a2724, transparent: true, opacity: 0.6, depthWrite: false });
    const sm = new THREE.Mesh(sphGeo, sMat);
    sm.position.copy(pos);
    tfx(sm, 1.4, k => { sm.scale.setScalar(r * 0.7 * (1.2 - k * 0.6)); sm.position.y += 0.01; sMat.opacity = 0.6 * k; });
    boomLight.color.set(color); boomLight.position.copy(pos).setY(Math.max(1, pos.y)); boomLight.intensity = 70;
  }
  function addBolt(a: THREE.Vector3, b: THREE.Vector3, color: number, life = 0.2) { const g = makeBolt(a, b, color, 0.03, 0.4); tfx(g, life, k => { g.visible = k > 0.2 || Math.random() > 0.5; }); }
  const chest = (z: Zombie) => z.root.position.clone().setY(z.root.position.y + (z.ty.dog ? 0.55 : 1.2));
  const camDir = () => { const v = new THREE.Vector3(); camera.getWorldDirection(v); return v; };
  function muzzleWorld() {
    const d = camDir(), r = new THREE.Vector3().crossVectors(d, camera.up).normalize();
    return camera.position.clone().addScaledVector(d, 0.7).addScaledVector(r, player.ads ? 0 : 0.16).add(new THREE.Vector3(0, -0.12, 0));
  }

  // ---------- HUD ----------
  let popId = 0, hitId = 0, nukeId = 0;
  function popPoints(n: number) {
    const id = ++popId;
    hud.set({ pops: [...hud.get().pops, { id, n, dx: -20 - Math.random() * 50 }] });
    later(() => hud.set({ pops: hud.get().pops.filter(p => p.id !== id) }), 900);
  }
  function addPoints(n: number) { n *= G.powers.x2 > 0 ? 2 : 1; G.points += n; popPoints(n); }
  function spend(n: number) { if (G.points < n) { sfx.deny(); return false; } G.points -= n; popPoints(-n); sfx.buy(); return true; }
  let bannerTimer: number | undefined;
  function banner(text: string, sub = '', dur = 3) {
    const html = text + (sub ? '<small>' + sub + '</small>' : '');
    hud.set({ banner: { html, on: true } });
    if (bannerTimer !== undefined) { clearTimeout(bannerTimer); timers.delete(bannerTimer); }
    bannerTimer = later(() => hud.set({ banner: { html, on: false } }), dur * 1000);
  }
  function hitmarker(kill: boolean) { hud.set({ hit: { id: ++hitId, kill } }); sfx.hit(kill); }
  function renderPerks() { hud.set({ perks: [...G.perks].map(id => ({ letter: PERKS[id].letter, color: hex(PERKS[id].glow) })) }); }

  // ---------- Weapons ----------
  const curW = () => G.inv[G.cur] as InvWeapon | undefined;
  let adsPos = new THREE.Vector3(), hipPos = new THREE.Vector3(0.17, -0.15, -0.3); // set per weapon in equip()
  function equip(i: number) {
    if (!G.inv[i]) return;
    G.cur = i; G.reloading = false; G.swapT = 0.35;
    if (G.vm) vScene.remove(G.vm);
    const w = G.inv[i];
    const s = viewScale(w.def);
    G.vm = buildViewModel(w.def); G.vm.scale.setScalar(s); vScene.add(G.vm);
    adsPos = adsOffset(G.vm.userData.box as THREE.Box3, s, viewAdsZ(w.def));
    hipPos = viewHip(w.def);
  }
  function give(def: WeaponDef) {
    const w: InvWeapon = { def, base: def, lvl: 0, mag: def.mag, reserve: def.reserve };
    if (G.inv.length < 2) { G.inv.push(w); equip(G.inv.length - 1); }
    else { const slot = G.inv[G.cur].inMachine ? 1 - G.cur : G.cur; G.inv[slot] = w; equip(slot); }
  }
  function startReload() {
    const w = curW();
    if (!w || w.inMachine || G.reloading || w.mag >= w.def.mag || w.reserve <= 0 || knifeBusy()) return;
    cancelKnife();
    G.reloading = true; G.reloadT = w.def.reload * (G.perks.has('quick') ? 0.5 : 1); sfx.reload();
  }
  const ray = new THREE.Raycaster();
  function damageZ(z: Zombie, amount: number, o: KillOpts = {}) {
    if (net && !isHost) return remoteHit(z, amount, o);
    const r = zombies.damage(z, G.powers.insta > 0 ? 1e9 : amount, !!o.head, o);
    if (!r) return null;
    if (r.killed) onKill(z, o.noPoints ? 0 : (o.pts ?? (o.head ? 100 : 60)), !!o.head);
    else if (!o.noPoints) addPoints(10);
    return r;
  }
  /** Guest: the host owns zombie health. Report the hit, and predict the outcome for instant feedback. */
  function remoteHit(z: Zombie, amount: number, o: KillOpts) {
    if (z.dead) return null;
    const dmg = G.powers.insta > 0 ? 1e9 : amount;
    send('host', { k: 'hit', id: z.id, dmg: Math.round(dmg), h: !!o.head, f: o.fling ? v3(o.fling) : undefined, o: killFx(o), pts: o.pts, np: o.noPoints || undefined });
    z.flash = 0.08; for (const m of z.mats) m.emissive.setHex(0x772222);
    z.hp -= z.elite ? Math.min(dmg, z.maxHp * 0.2) : dmg;
    return { killed: z.hp <= 0 };
  }
  /** Host: apply a guest's hit and tell them what it earned. */
  function onRemoteHit(from: number, m: Extract<GameMsg, { k: 'hit' }>) {
    const z = zombies.byId(m.id); if (!z || z.dead) return;
    const o: KillOpts = { head: m.h, shock: m.o === 1, burn: m.o === 2, fling: m.f ? new THREE.Vector3(...m.f) : null, pts: m.pts, noPoints: m.np };
    const r = zombies.damage(z, G.powers.insta > 0 ? 1e9 : m.dmg, m.h, o);
    if (!r) return;
    if (r.killed) maybeDrop(z.root.position);
    const n = o.noPoints ? 0 : r.killed ? (o.pts ?? (o.head ? 100 : 60)) : 10;
    if (n || r.killed) send(from, { k: 'award', n, kill: r.killed, head: m.h && r.killed });
  }
  function applyRecoil(d: WeaponDef) {
    const [v, h, bias] = d.recoil || [0.01, 0.004, 0];
    const m = (player.ads ? 0.65 : 1) * (player.crouching ? 0.8 : 1) * ((d.pap ?? 0) >= 2 ? 0.8 : 1);
    const kv = v * m * (0.85 + Math.random() * 0.3), kh = (h * (Math.random() * 2 - 1) + bias) * m;
    player.pitch = Math.min(1.5, player.pitch + kv); player.yaw -= kh;
    G.recoilRec += kv * 0.6; player.punch += kv * 1.2; G.lastShot = G.time;
  }
  function fire() {
    const w = curW();
    if (!w || w.inMachine || life.st !== 0 || G.reloading || G.swapT > 0 || knifeBusy() || G.throwT > 0 || G.fireT > 0) return;
    cancelKnife();
    if (w.mag <= 0) { if (w.reserve > 0) startReload(); else sfx.empty(); G.fireT = 0.25; return; }
    const d = w.def;
    w.mag--; G.fireT = 60 / (d.rpm * (G.perks.has('double') && !d.wonder ? 1.33 : 1));
    sfx.shot(d.sound); send('all', { k: 'shot', s: d.sound }); G.flashT = 0.05; G.recoil = Math.min(1.4, G.recoil + d.kick * 4);
    applyRecoil(d);
    if (d.wonder === 'ray') shootRay(d);
    else if (d.wonder === 'thunder') thunderBlast(d);
    else if (d.wonder === 'tesla') teslaShot(d);
    else hitscan(d);
    if (w.mag === 0 && w.reserve > 0) later(startReload, 150);
  }
  const zOf = (o: THREE.Object3D) => o.userData.zombie as Zombie | undefined;
  function hitscan(d: WeaponDef) {
    const spread = d.spread * (player.ads && d.pellets === 1 ? 0.3 : 1) * (player.moving ? 1.5 : 1) * (player.crouching ? 0.75 : 1) + G.bloom;
    G.bloom = Math.min(0.05, G.bloom + d.spread * 0.35);
    const colliders = [...zombies.hitMeshes, ...world.solids], hitZ = new Map<Zombie, { dmg: number; head: boolean; point: THREE.Vector3 }>();
    for (let i = 0; i < d.pellets; i++) {
      const dir = new THREE.Vector3((Math.random() - 0.5) * 2 * spread, (Math.random() - 0.5) * 2 * spread, -1).normalize().applyQuaternion(camera.quaternion);
      ray.set(camera.position, dir); ray.far = d.range;
      const { targets, wall } = pierce<Zombie, THREE.Vector3>(ray.intersectObjects(colliders, false), d.penetration ?? 0);
      for (const t of targets) {
        const e = hitZ.get(t.zombie) || { dmg: 0, head: false, point: t.point };
        e.dmg += d.dmg * t.mult * (t.head ? d.head : 1) * (G.perks.has('double') ? 2 : 1); e.head = e.head || t.head; hitZ.set(t.zombie, e);
        burst(t.point, d.pap ? d.tint! : 0x6b8f3a, 4, 2.5);
      }
      if (wall) burst(wall, 0xffd9a0, 3, 2);
    }
    let any = false, kill = false, first = true;
    for (const [z, e] of hitZ) {
      const r = damageZ(z, e.dmg, { head: e.head });
      const isFirst = first; first = false;
      if (!r) continue; any = true;
      if (r.killed) { kill = true; if (e.head) burst(e.point, 0x4f6f2a, 12, 4); }
      // lightning rounds (Overclock III) only proc on the first zombie hit, not on every penetrated one
      if (isFirst && d.aat && G.time - G.aatT > 1.5 && Math.random() < 0.18) {
        G.aatT = G.time; sfx.tesla();
        teslaChain(z, 5, 0xffd24a, e.point, Math.max(1500, zHp(G.round) * 0.9));
      }
    }
    if (any) hitmarker(kill);
  }
  function teslaChain(first: Zombie, count: number, color: number, from: THREE.Vector3, dmg = 1e9) {
    let cur: Zombie | null = first, prev = from, kills = 0; const hit = new Set<Zombie>();
    while (cur && hit.size < count) {
      hit.add(cur); const cp = chest(cur);
      addBolt(prev, cp, color, 0.25);
      burst(cp, color, 5, 3);
      const r = damageZ(cur, dmg, { shock: true, pts: 50 }); if (r && r.killed) kills++;
      prev = cp;
      let best: Zombie | null = null, bd = 6.5;
      for (const z of zombies.list) {
        if (z.dead || hit.has(z)) continue;
        const dd = z.root.position.distanceTo(cur.root.position); if (dd < bd) { bd = dd; best = z; }
      }
      cur = best;
    }
    return kills;
  }
  function visible(from: THREE.Vector3, to: THREE.Vector3) {
    const dir = to.clone().sub(from), len = dir.length(); dir.normalize();
    ray.set(from, dir); ray.far = Math.max(0.01, len - 0.3);
    return !ray.intersectObjects(world.solids, false).length;
  }
  function teslaShot(d: WeaponDef) {
    const from = muzzleWorld(), fwd = camDir();
    ray.set(camera.position, fwd); ray.far = d.range;
    const h = ray.intersectObjects([...zombies.hitMeshes, ...world.solids], false)[0];
    let first = h && zOf(h.object);
    if (!first) {
      let best = 0.94;
      for (const z of zombies.list) {
        if (z.dead) continue;
        const v = chest(z).sub(camera.position), dist = v.length(), c = v.dot(fwd) / dist;
        if (dist < d.range && c > best && visible(camera.position, chest(z))) { best = c; first = z; }
      }
    }
    if (first) { const k = teslaChain(first, d.chain!, d.bolt!, from); hitmarker(k > 0); }
    else addBolt(from, h ? h.point : camera.position.clone().addScaledVector(fwd, 12), d.bolt!);
    player.shake = Math.max(player.shake, 0.4);
  }
  function thunderBlast(d: WeaponDef) {
    const fwd = camDir(), o = camera.position.clone(); let n = 0;
    for (const z of zombies.list) {
      if (z.dead) continue;
      const c = chest(z), v = c.clone().sub(o), dist = v.length(), cos = v.dot(fwd) / dist;
      if (dist > d.range || !(dist < 2.5 || cos > 0.74) || !visible(o, c)) continue;
      const f = fwd.clone().setY(0).normalize().multiplyScalar(13 + Math.random() * 5); f.y = 6 + Math.random() * 3;
      damageZ(z, 1e9, { fling: f, pts: 50 }); n++;
    }
    for (let i = 0; i < 4; i++) {
      const rm = new THREE.MeshBasicMaterial({ color: d.tint || d.bolt, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
      const m = new THREE.Mesh(ringGeo, rm);
      const delay = i * 0.06, dur = 0.45 + delay;
      m.position.copy(o); m.lookAt(o.clone().add(fwd)); m.visible = false;
      tfx(m, dur, k => {
        const t = (1 - k) * dur - delay; if (t < 0) return; m.visible = true;
        m.position.copy(o).addScaledVector(fwd, 1 + t * 26); m.scale.setScalar(0.5 + t * 9); rm.opacity = 0.6 * Math.max(0, 1 - t / 0.45);
      });
    }
    burst(o.clone().addScaledVector(fwd, 2), 0xb8c4cc, 16, 6);
    player.shake = 1.2; if (n) hitmarker(true);
  }
  const rayGeo = new THREE.BoxGeometry(0.06, 0.06, 0.8), rayGlow = new THREE.BoxGeometry(0.16, 0.16, 1.0);
  function shootRay(d: WeaponDef) {
    const dir = camDir(), from = muzzleWorld();
    const m = new THREE.Mesh(rayGeo, new THREE.MeshBasicMaterial({ color: 0xffffff }));
    m.add(new THREE.Mesh(rayGlow, new THREE.MeshBasicMaterial({ color: d.bolt, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false })));
    const v = camera.position.clone().addScaledVector(dir, 30).sub(from).normalize();
    m.position.copy(from); m.lookAt(from.clone().add(v)); scene.add(m);
    G.shots.push({ m, v, d, life: 2 });
  }
  function updateShots(dt: number) {
    for (let i = G.shots.length - 1; i >= 0; i--) {
      const s = G.shots[i], step = 45 * dt; s.life -= dt;
      ray.set(s.m.position, s.v); ray.far = step;
      const h = ray.intersectObjects([...zombies.hitMeshes, ...world.solids], false)[0];
      if (h || s.life <= 0 || s.m.position.y < 0) {
        scene.remove(s.m); G.shots.splice(i, 1);
        const p = h ? h.point : s.m.position;
        const hz = h && zOf(h.object);
        if (h && hz) {
          const head = h.object.userData.part === 'head';
          const r = damageZ(hz, s.d.dmg * (head ? s.d.head : 1) * (s.d.pap ? [1, 2, 3, 4.5][s.d.pap] : 1), { head, pts: 60 });
          hitmarker(!!(r && r.killed));
        }
        explode(p, s.d.splash!, s.d.splashDmg!, { color: s.d.bolt, self: 20, small: true, skipHit: true });
        continue;
      }
      s.m.position.addScaledVector(s.v, step);
    }
  }
  /** The look and sound of an explosion, without its damage (also used for other players' explosions). */
  function explodeFx(pos: THREE.Vector3, radius: number, color: number | undefined, small: boolean) {
    sfx.explode(!small); fxBoom(pos, radius * 0.75, color || 0xffa030);
    burst(pos, color || 0xffb040, small ? 10 : 22, small ? 4 : 8); if (!small) burst(pos, 0x3a3632, 12, 5);
  }
  function explode(pos: THREE.Vector3, radius: number, dmg: number, o: { color?: number; self?: number; small?: boolean; skipHit?: boolean } = {}) {
    explodeFx(pos, radius, o.color, !!o.small);
    send('all', { k: 'boom', p: v3(pos), r: radius, c: o.color || 0xffa030, small: !!o.small });
    let any = false, kill = false;
    for (const z of [...zombies.list]) {
      if (z.dead) continue;
      const c = chest(z), d = c.distanceTo(pos); if (d > radius) continue;
      const k = 1 - (d / radius) * 0.6;
      const f = c.clone().sub(pos).setY(0).normalize().multiplyScalar(6 * k); f.y = 4 + 3 * k;
      const r = damageZ(z, dmg * k, { fling: o.small ? null : f, pts: 60 });
      if (r) { any = true; if (r.killed) kill = true; }
    }
    const pd = camera.position.distanceTo(pos);
    player.shake = Math.max(player.shake, Math.max(0, 1 - pd / (o.small ? 6 : 16)));
    if (o.self && pd < radius) hurtPlayer(o.self * (1 - pd / radius));
    if (any && !o.skipHit) hitmarker(kill);
  }
  // ---------- Grenades ----------
  const nadeGeo = new THREE.IcosahedronGeometry(0.08, 1), nadeMat = new THREE.MeshLambertMaterial({ color: 0x3d4a2a });
  function throwNade() {
    if (G.nades <= 0 || G.throwT > 0 || knifeBusy() || life.st !== 0) return;
    cancelKnife();
    G.nades--; G.throwT = 0.55; G.nadeOut = false; G.reloading = false; sfx.pin();
  }
  function releaseNade() {
    const dir = camDir();
    const m = outlined(nadeGeo, nadeMat); m.position.copy(camera.position).addScaledVector(dir, 0.5).add(new THREE.Vector3(0, -0.1, 0)); scene.add(m);
    const v = dir.multiplyScalar(15).add(new THREE.Vector3(0, 3.2, 0));
    G.nadeList.push({ m, v, fuse: 2.0, bounced: 0 });
  }
  function updateNades(dt: number) {
    for (let i = G.nadeList.length - 1; i >= 0; i--) {
      const n = G.nadeList[i], p = n.m.position;
      n.v.y -= 20 * dt; p.addScaledVector(n.v, dt);
      n.m.rotation.x += n.v.length() * dt * 2;
      const gy = world.groundAt(p.x, p.z, p.y - n.v.y * dt) + 0.08;
      if (p.y < gy) { p.y = gy; if (Math.abs(n.v.y) > 1.5 && n.bounced++ < 4) sfx.bounce(); n.v.y = Math.abs(n.v.y) * 0.35; n.v.x *= 0.6; n.v.z *= 0.6; }
      const nr = world.roomAt(p.x, p.z, p.y - 0.5);
      if (nr && p.y > nr.y + 3.1 && !world.holeAt(p.x, p.z, nr.floor + 1)) { p.y = nr.y + 3.1; n.v.y = -Math.abs(n.v.y) * 0.3; }
      const bx = p.x, bz = p.z; collideCircle(p, 0.08, world.colliders, false, -0.05, 0.1);
      const nx = p.x - bx, nz = p.z - bz, nl = Math.hypot(nx, nz);
      if (nl > 1e-5) { const ux = nx / nl, uz = nz / nl, dot = n.v.x * ux + n.v.z * uz; if (dot < 0) { n.v.x -= 1.6 * dot * ux; n.v.z -= 1.6 * dot * uz; n.v.x *= 0.6; n.v.z *= 0.6; } }
      n.fuse -= dt;
      if (n.fuse <= 0) {
        scene.remove(n.m); G.nadeList.splice(i, 1);
        explode(p.clone().setY(Math.max(0.4, p.y)), 5, Math.min(zHp(G.round) * 1.25, 1400), { self: 70 });
      }
    }
  }
  /** The slash itself can't be interrupted; its recovery can. */
  const knifeBusy = () => G.knifeT > 0 && !G.knifeHit;
  function cancelKnife() { if (G.knifeT > 0 && G.knifeHit) G.knifeT = 0; }
  function knife() {
    if (knifeBusy() || G.time < G.knifeReady || G.swapT > 0 || life.st !== 0) return;
    G.knifeReady = G.time + KNIFE.cooldown;
    G.reloading = false; G.knifeT = KNIFE.dur; G.knifeHit = false; G.knifeTarget = null;
    G.knifeSide ^= 1; knifeView.side = G.knifeSide;
    sfx.knife(); send('all', { k: 'knife' });
  }
  /** Closest zombie in front within reach. */
  function knifeTarget(range: number) {
    const fwd = new THREE.Vector3(); camera.getWorldDirection(fwd);
    let best: Zombie | null = null, bd = range;
    for (const z of zombies.list) {
      if (z.dead || z.state === 'outside') continue;
      const dx = z.root.position.x - player.pos.x, dz = z.root.position.z - player.pos.z, d = Math.hypot(dx, dz);
      if (d < bd && (dx * fwd.x + dz * fwd.z) / (d || 1) > 0.55) { best = z; bd = d; }
    }
    return best;
  }
  /** Runs every frame of a slash: picks the target when the slash starts, lunges toward it, strikes at the end. */
  function updateKnife(dt: number) {
    const e0 = KNIFE.dur - G.knifeT;
    G.knifeT = Math.max(0, G.knifeT - dt);
    const e = KNIFE.dur - G.knifeT;
    if (e0 < KNIFE.wind && e >= KNIFE.wind) G.knifeTarget = knifeTarget(KNIFE.range + KNIFE.lunge);
    const t = G.knifeTarget;
    if (t && !G.knifeHit && e >= KNIFE.wind) {
      // short lunge so a zombie just out of reach still gets hit
      const dx = t.root.position.x - player.pos.x, dz = t.root.position.z - player.pos.z, d = Math.hypot(dx, dz);
      const step = Math.min(KNIFE.lunge / (KNIFE.hit - KNIFE.wind) * dt, d - 1.0);
      if (step > 0) { player.pos.x += dx / d * step; player.pos.z += dz / d * step; }
    }
    if (!G.knifeHit && e >= KNIFE.hit) { G.knifeHit = true; knifeStrike(); }
  }
  function knifeStrike() {
    let z = G.knifeTarget;
    if (!z || z.dead || Math.hypot(z.root.position.x - player.pos.x, z.root.position.z - player.pos.z) > KNIFE.range) z = knifeTarget(KNIFE.range);
    G.knifeTarget = null;
    if (!z) return;
    const r = damageZ(z, 150, { pts: 130 });
    burst(z.body.getWorldPosition(new THREE.Vector3()), 0x6b8f3a, 8, 3);
    sfx.knifeHit(); player.shake = Math.max(player.shake, 0.3);
    camera.fov -= 4; camera.updateProjectionMatrix(); // punch; eases back with the normal FOV blend
    if (r) hitmarker(r.killed);
  }
  function onKill(z: Zombie, pts: number, head: boolean) {
    G.kills++; if (head) G.heads++; if (pts) addPoints(pts);
    maybeDrop(z.root.position);
  }

  // ---------- Power-ups ----------
  const DROPS: Record<DropId, { label: string; color: number }> = {
    max:   { label: 'MAX AMMO', color: 0x4fc3f7 },
    x2:    { label: 'DOUBLE POINTS', color: 0xffd54f },
    insta: { label: 'INSTA-KILL', color: 0xef5350 },
    nuke:  { label: 'NUKE', color: 0xff9800 },
  };
  const dropGeo = new THREE.OctahedronGeometry(0.35);
  function maybeDrop(pos: { x: number; y: number; z: number }) {
    if (G.dogRound || G.dropsRound >= 4 || Math.random() > 0.04 || !inside(pos)) return;
    G.dropsRound++;
    const ids = Object.keys(DROPS) as DropId[];
    spawnDrop(ids[Math.floor(Math.random() * ids.length)], pos);
  }
  /** Power-ups are spawned by the host and announced to the others; `key` identifies one across browsers. */
  function spawnDrop(id: DropId, pos: { x: number; y?: number; z: number }, key = ++dropKey) {
    const m = outlined(dropGeo, new THREE.MeshBasicMaterial({ color: DROPS[id].color }));
    const y = world.groundAt(pos.x, pos.z, pos.y ?? 0);
    m.position.set(pos.x, y + 1, pos.z);
    const l = new THREE.PointLight(DROPS[id].color, 5, 4, 1.5); m.add(l);
    scene.add(m); G.drops.push({ id, m, life: 25, key, y });
    if (net && isHost) send('all', { k: 'drop', key, id, x: r2(pos.x), z: r2(pos.z), y: r2(y) });
  }
  function applyDrop(id: DropId) {
    sfx.powerup(); banner(DROPS[id].label, '', 2.5);
    if (id === 'max') { for (const w of G.inv) w.reserve = w.def.reserve; G.nades = 4; }
    else if (id === 'nuke') {
      sfx.nuke(); hud.set({ nukeId: ++nukeId });
      if (isHost) zombies.killAll(); addPoints(400);
    } else G.powers[id] = 30;
  }
  function updateDrops(dt: number) {
    for (let i = G.drops.length - 1; i >= 0; i--) {
      const d = G.drops[i]; d.life -= dt;
      d.m.rotation.y += dt * 2; d.m.position.y = d.y + 1 + Math.sin(G.time * 3) * 0.15;
      d.m.visible = d.life > 6 || Math.sin(d.life * 14) > 0;
      const close = life.st === 0 && Math.hypot(d.m.position.x - player.pos.x, d.m.position.z - player.pos.z) < 1.3 && Math.abs(d.y - player.pos.y) < 1.5;
      if (close || d.life <= 0) {
        scene.remove(d.m); G.drops.splice(i, 1);
        // whoever touches it first picks it up for the whole team
        if (close) { send('all', { k: 'pick', key: d.key }); applyDrop(d.id); }
      }
    }
    for (const k of ['x2', 'insta'] as const) G.powers[k] = Math.max(0, G.powers[k] - dt);
  }

  // ---------- Rounds ----------
  let rules: ModeRules = MODES.classic;
  const zHp = (r: number) => baseHp(r, rules.hpCap);
  function zSpeed(r: number) {
    if (Math.random() < Math.min(0.85, Math.max(0, (r - 3) * 0.12))) return 3.6 + Math.random() * 0.8;
    if (r >= 2 && Math.random() < 0.4) return 2.3 + Math.random() * 0.3;
    return 1.25 + Math.random() * 0.4;
  }
  /** Host: start the next round's spawns. Everyone (host and guests) then runs roundStartUi. */
  function startRound() {
    G.round++; G.inRound = true;
    G.dogRound = isDogRound(G.round, rules.startRound);
    // more players, more zombies (+50% per extra player, like the genre's co-op modes)
    const crowd = 1 + 0.5 * peers.size;
    G.toSpawn = Math.round((G.dogRound ? 8 + (G.round / 5 - 1) * 4 : zCount(G.round)) * crowd); G.spawnT = G.dogRound ? 4 : 2;
    G.elitePending = !G.dogRound && G.round >= 6 && (G.round - 6) % 4 === 0 ? (G.round >= 18 ? 2 : 1) : 0;
    G.eliteAt = Math.floor(G.toSpawn * 0.6);
    roundStartUi();
  }
  function roundStartUi() {
    G.dropsRound = 0; G.repairPts = 0;
    if (G.round > rules.startRound) G.nades = Math.min(4, G.nades + 2);
    if (life.st === 2) respawn();
    hud.set({ round: String(G.round), roundFlash: true });
    later(() => hud.set({ roundFlash: false }), 1400);
    if (G.dogRound) { banner('ROUND ' + G.round, 'The dogs are loose', 3.5); sfx.nuke(); }
    else banner('ROUND ' + G.round, G.round === rules.startRound ? rules.intro : '', 3);
    sfx.roundStart();
  }
  function spawnElite(p: THREE.Vector3) {
    const z = zombies.spawnElite(p, zHp(G.round) * 10);
    G.eliteT = 0;
    addBolt(p.clone().setY(14), p.clone().setY(0.1), 0xff5a4a, 0.5);
    addBolt(p.clone().setY(14).add(new THREE.Vector3(0.8, 0, 0.4)), p.clone().setY(0.1), 0xffb0a0, 0.35);
    spawnLight.position.set(p.x, 2, p.z); spawnLight.intensity = 80; burst(p.clone().setY(0.6), 0xff5a4a, 26, 7);
    fxBoom(p.clone().setY(0.5), 2.5, 0xff4a3a);
    sfx.thunder(); later(() => sfx.roar(), 500);
    player.shake = Math.max(player.shake, 0.8);
    banner('THE BUTCHER', 'An elite approaches', 3);
    return z;
  }
  zombies.onSlam = z => {
    const p = z.root.position, d = Math.abs(p.y - player.pos.y) < 2 ? d2(p, player.pos) : 99;
    sfx.slam(); sfx.explode(false);
    const dust = p.clone(); dust.y = p.y + 0.3;
    const rm = new THREE.MeshBasicMaterial({ color: 0xc8b49a, transparent: true, opacity: 0.8, side: THREE.DoubleSide, depthWrite: false });
    const m = new THREE.Mesh(ringGeo, rm);
    m.rotation.x = -Math.PI / 2; m.position.copy(dust).setY(p.y + 0.06);
    tfx(m, 0.5, k => { m.scale.setScalar(0.5 + (1 - k) * 3.4); rm.opacity = 0.8 * k; });
    burst(dust, 0x8a7a66, 18, 6);
    player.shake = Math.max(player.shake, Math.max(0, 1.4 - d / 8));
    if (d < 3.3) {
      hurtPlayer(70 * (1 - d / 5));
      const k = (3.3 - d) * 0.9; player.pos.x += (player.pos.x - p.x) / (d || 1) * k; player.pos.z += (player.pos.z - p.z) / (d || 1) * k; player.vy = 4; player.onGround = false;
    }
    for (const pe of peers.values()) {
      const dp = d2(p, pe.pos);
      if (pe.st !== 0 || dp >= 3.3 || Math.abs(pe.pos.y - p.y) >= 2) continue;
      const k = (3.3 - dp) * 0.9;
      send(pe.id, { k: 'hurt', dmg: 70 * (1 - dp / 5), kb: [r2((pe.pos.x - p.x) / (dp || 1) * k), r2((pe.pos.z - p.z) / (dp || 1) * k)] });
    }
  };
  zombies.onRoar = () => { sfx.roar(); player.shake = Math.max(player.shake, 0.3); };
  function dogSpawnPoint() {
    const rooms = world.rooms.filter(r => r.open);
    for (let i = 0; i < 30; i++) {
      const r = rooms[Math.floor(Math.random() * rooms.length)];
      const p = new THREE.Vector3(r.minX + 1.2 + Math.random() * (r.maxX - r.minX - 2.4), r.y, r.minZ + 1.2 + Math.random() * (r.maxZ - r.minZ - 2.4));
      if (d2(p, player.pos) < 7 || world.groundAt(p.x, p.z, p.y) !== r.y) continue; // not by the player, not in a stairwell
      if (world.colliders.some(c => c.active && (c.y0 === undefined || (c.y0 < r.y + 1.7 && c.y1! > r.y + 0.3)) && p.x > c.minX - 0.5 && p.x < c.maxX + 0.5 && p.z > c.minZ - 0.5 && p.z < c.maxZ + 0.5)) continue;
      return p;
    }
    return null;
  }
  function updateRounds(dt: number) {
    if (G.inRound) {
      if (G.elitePending > 0 && G.toSpawn <= G.eliteAt) {
        G.eliteT = (G.eliteT ?? 0) - dt;
        if (G.eliteT <= 0) { const p = dogSpawnPoint(); if (p) { spawnElite(p); G.elitePending--; G.eliteT = 12; } }
      }
      if (G.toSpawn > 0) {
        G.spawnT -= dt;
        if (G.dogRound) {
          if (G.spawnT <= 0 && zombies.aliveCount() < 6) {
            const p = dogSpawnPoint();
            if (p) {
              zombies.spawnDog(p, dogHp(G.round, rules.hpCap)); G.toSpawn--;
              spawnLight.position.set(p.x, 1.5, p.z); spawnLight.intensity = 40; burst(p.clone().setY(0.8), 0xff7040, 14, 5); sfx.door();
            }
            G.spawnT = 1.2 + Math.random();
          }
        } else if (G.spawnT <= 0 && zombies.aliveCount() < rules.maxAlive) {
          const wins = world.windows.filter(w => world.room(w.room).open);
          zombies.spawn(wins[Math.floor(Math.random() * wins.length)], zHp(G.round), zSpeed(G.round), G.round);
          G.toSpawn--; G.spawnT = Math.max(0.5, 2.2 - G.round * 0.12);
        }
      } else if (zombies.aliveCount() === 0 && !G.elitePending) {
        G.inRound = false; G.breakT = 8; roundEndUi();
        if (G.dogRound) spawnDrop('max', inside(G.lastKill) ? G.lastKill : player.pos);
      }
    } else { G.breakT -= dt; if (G.breakT <= 0) startRound(); }
  }

  function roundEndUi() { sfx.roundEnd(); banner('ROUND ' + G.round + ' SURVIVED', 'Get ready', 4); }

  // ---------- Interaction ----------
  const d2 = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
  /** Inside the rooms (at the height of `p`). */
  const inside = (p: { x: number; y: number; z: number }) => !!world.roomAt(p.x, p.z, p.y);
  function findInteract(): Interact | null {
    const p = player.pos; let best: Interact | null = null, bd = 1e9;
    /** Ground distance to something standing at height `y`, or far away when it is on another floor. */
    const at = (q: { x: number; z: number }, y: number) => Math.abs(p.y - y) < 1.6 ? d2(p, q) : 1e9;
    const consider = (it: Interact, d: number, r: number) => { if (d < r && d < bd) { best = it; bd = d; } };
    for (const wb of world.wallBuys) consider({ kind: 'wall', o: wb }, at(wb.pos, wb.pos.y - 1.5), 1.9);
    for (const dr of world.doors) if (!dr.open) consider({ kind: 'door', o: dr }, at(dr.center, dr.center.y), 2.6);
    for (const pk of world.perks) consider({ kind: 'perk', o: pk }, at(pk.pos, pk.pos.y), 1.9);
    if (G.box.state !== 'rolling') consider({ kind: 'box', o: world.box }, at(world.box.pos, world.box.pos.y), 2.0);
    consider({ kind: 'pap', o: papM }, at(papM.pos, papM.pos.y), 2.0);
    for (const t of traps.list) consider({ kind: 'trap', o: t }, at(t.pos, 0), 1.6);
    for (const pe of peers.values()) if (pe.st === 1) consider({ kind: 'revive', o: pe }, at(pe.pos, pe.pos.y), 1.8);
    for (const w of world.windows) {
      if (w.count >= 6 || !world.room(w.room).open || p.y > 1.6) continue;
      const side = (p.x - w.center.x) * w.n.x + (p.z - w.center.z) * w.n.z;
      if (side > 0) consider({ kind: 'window', o: w }, d2(p, w.center), 2.3);
    }
    return best;
  }
  function promptFor(it: Interact | null): string {
    if (!it) return '';
    if (it.kind === 'wall') {
      const d = it.o.def, own = G.inv.find(w => w.def.id === d.id);
      return own ? `<b>F</b> — Ammo ${d.name} <b>[${d.ammo}]</b>` : `<b>F</b> — Buy ${d.name} <b>[${d.cost}]</b>`;
    }
    if (it.kind === 'door') return `<b>F</b> — Open the way to the Warehouse <b>[${it.o.cost}]</b>`;
    if (it.kind === 'perk') return G.perks.has(it.o.id) ? `${it.o.name} — owned` : `<b>F</b> — ${it.o.name} <b>[${it.o.cost}]</b><small>${it.o.desc}</small>`;
    if (it.kind === 'window') return `Hold <b>F</b> — Rebuild the barricade`;
    if (it.kind === 'revive') {
      const pct = life.reviveId === it.o.id ? Math.floor(life.reviveT / REVIVE_TIME * 100) : 0;
      return `Hold <b>F</b> — Revive ${it.o.name}` + (pct ? `<small>${pct}%</small>` : '');
    }
    if (it.kind === 'trap') {
      const t = it.o;
      if (t.requires && !t.requires()) return `${t.name}<small>${t.reqMsg || 'Unavailable'}</small>`;
      if (t.state === 'active') return `${t.name} — active <b>${Math.ceil(t.t)}s</b>`;
      if (t.state === 'cooldown') return `${t.name} — cooling down <b>${Math.ceil(t.t)}s</b>`;
      return `<b>F</b> — Activate ${t.name} <b>[${t.cost}]</b>`;
    }
    if (it.kind === 'pap') {
      const P = G.pap;
      if (P.state === 'working') return `Upgrading…`;
      if (P.state === 'ready') return `<b>F</b> — Take ${P.w!.def.name}`;
      const w = curW(); if (!w || w.inMachine) return '';
      if (w.lvl >= 3) return `Overclock — ${w.def.name} is at max level`;
      return `<b>F</b> — Overclock level ${['I', 'II', 'III'][w.lvl]} <b>[${PAP_COST[w.lvl]}]</b><small>${w.lvl === 2 ? 'Damage ×4.5 · Lightning rounds' : w.lvl === 1 ? 'Damage ×3 · fire rate +15%' : 'Damage ×2 · magazine +50%'}</small>`;
    }
    return G.box.state === 'ready' ? `<b>F</b> — Take ${G.box.def!.name}` : `<b>F</b> — Mystery box <b>[${world.box.cost}]</b><small>Random weapon</small>`;
  }
  function interact(it: Interact | null) {
    if (!it) return;
    if (it.kind === 'wall') {
      const d = it.o.def, own = G.inv.find(w => w.def.id === d.id);
      if (own) { if (own.reserve < d.reserve && spend(d.ammo!)) own.reserve = d.reserve; }
      else if (spend(d.cost!)) give(d);
    } else if (it.kind === 'door') {
      if (spend(it.o.cost)) { world.openDoor(it.o); sfx.door(); send('all', { k: 'door', i: world.doors.indexOf(it.o) }); }
    } else if (it.kind === 'trap') {
      const t = it.o;
      if (t.state === 'ready' && (!t.requires || t.requires()) && spend(t.cost)) { traps.activate(t, trapCtx); send('all', { k: 'trap', i: traps.list.indexOf(t) }); }
    } else if (it.kind === 'pap') {
      const P = G.pap, w = curW();
      if (P.state === 'ready') {
        P.w!.inMachine = false; clearPapModel(); P.state = 'idle'; papM.setOpen(false);
        const idx = G.inv.indexOf(P.w!); P.w = null; sfx.buy();
        if (idx >= 0) equip(idx);
      } else if (P.state === 'idle' && w && !w.inMachine && w.lvl < 3 && spend(PAP_COST[w.lvl])) {
        w.inMachine = true; P.w = w; P.state = 'working'; P.t = 3.6; G.reloading = false; sfx.papRun();
        showPapModel(w.def);
        const other = G.inv.findIndex(x => x !== w); if (other >= 0) equip(other);
      }
    } else if (it.kind === 'box') {
      if (G.box.state === 'ready') { give(G.box.def!); clearBoxModel(); G.box.state = 'idle'; sfx.buy(); }
      else if (G.box.state === 'idle' && spend(world.box.cost)) { G.box.state = 'rolling'; G.box.t = 4.2; G.box.swapT = 0; sfx.boxRoll(); }
    } else if (it.kind === 'perk' && !G.perks.has(it.o.id)) {
      if (spend(it.o.cost)) {
        G.perks.add(it.o.id); sfx.perk();
        if (it.o.id === 'iron') { player.maxHp = 250; player.hp = 250; }
        if (it.o.id === 'energy') player.fast = true;
        renderPerks();
      }
    }
  }
  function clearBoxModel() { if (G.box.model) { scene.remove(G.box.model); G.box.model = null; } }
  function showBoxModel(def: WeaponDef) {
    clearBoxModel();
    const m = gunModel(def); m.scale.setScalar(1.3); m.rotation.y = Math.PI / 2;
    const g = new THREE.Group(); g.add(m); g.position.set(world.box.pos.x, world.box.pos.y + 0.75, world.box.pos.z + 0.05);
    scene.add(g); G.box.model = g; G.box.def = def;
    return g;
  }
  function updateBox(dt: number) {
    const B = G.box, base = world.box;
    base.light.intensity = B.state === 'rolling' ? 10 + Math.sin(G.time * 30) * 4 : 4;
    if (B.state === 'rolling') {
      B.t -= dt; B.swapT -= dt;
      const k = 1 - B.t / 4.2;
      if (B.swapT <= 0) { B.swapT = 0.06 + k * k * 0.35; showBoxModel(WEAPONS[BOX_POOL[Math.floor(Math.random() * BOX_POOL.length)]]); }
      B.model!.position.y = base.pos.y + 0.75 + k * 0.7; B.model!.rotation.y = Math.sin(G.time * 2) * 0.2;
      if (B.t <= 0) {
        const pool = BOX_POOL.filter(id => !G.inv.some(w => w.base.id === id)), list = pool.length ? pool : BOX_POOL;
        let tot = 0; for (const id of list) tot += BOX_WEIGHT[id] ?? 1;
        let r = Math.random() * tot, pick = list[0];
        for (const id of list) { r -= BOX_WEIGHT[id] ?? 1; if (r <= 0) { pick = id; break; } }
        const m = showBoxModel(WEAPONS[pick]);
        m.position.y = 1.45; B.state = 'ready'; B.t = 9; sfx.powerup();
      }
    } else if (B.state === 'ready') {
      B.t -= dt;
      B.model!.position.y = 1.45 - Math.max(0, 3 - B.t) / 3 * 0.7;
      if (B.t <= 0) { clearBoxModel(); B.state = 'idle'; }
    }
  }
  function clearPapModel() { if (G.pap.model) { papM.g.remove(G.pap.model); G.pap.model = null; } }
  function showPapModel(def: WeaponDef) {
    clearPapModel();
    const m = gunModel(def); m.scale.setScalar(1.5);
    const g = new THREE.Group(); g.add(m); m.rotation.y = Math.PI / 2;
    const c = new THREE.Box3().setFromObject(g).getCenter(new THREE.Vector3()); m.position.sub(c); // centred over the chest
    g.position.copy(papM.slotLocal); papM.g.add(g); G.pap.model = g;
  }
  function updatePap(dt: number) {
    const P = G.pap;
    papM.update(dt);
    papM.light.intensity = P.state === 'working' ? 8 + Math.sin(G.time * 25) * 5 : 6;
    papM.glowMat.color.setHSL(0.72 + ((G.time * (P.state === 'working' ? 1.2 : 0.1)) % 1) * 0.25, 0.9, 0.68);
    if (P.state === 'working') {
      P.t -= dt;
      const k = P.t / 3.6;
      if (!P.upgraded && k < 0.5) {
        P.upgraded = true; const w = P.w!; w.lvl++; w.def = papDef(w.base, w.lvl); w.mag = w.def.mag; w.reserve = w.def.reserve;
        showPapModel(w.def);
      }
      // the chest opens, the weapon sinks in, the lid closes over it while it is upgraded, then it rises back out
      papM.setOpen(P.t > 2.9 || P.t < 0.7);
      const sink = THREE.MathUtils.smoothstep(Math.min(3.6 - P.t, P.t), 0, 0.6);
      if (P.model) P.model.position.lerpVectors(papM.slotLocal, papM.insideLocal, sink);
      if (P.t <= 0) { P.state = 'ready'; P.upgraded = false; sfx.powerup(); }
    } else if (P.state === 'ready' && P.model) {
      P.model.position.y = papM.slotLocal.y + Math.sin(G.time * 3) * 0.02;
    }
  }
  function updateRepair(dt: number) {
    const it = G.interact;
    if (!(it && it.kind === 'window' && player.keys.KeyF)) { G.repairT = 0.2; return; }
    G.repairT -= dt;
    if (G.repairT <= 0) {
      G.repairT = 0.55; it.o.setCount(it.o.count + 1); sfx.repair();
      if (net && !isHost) send('host', { k: 'rep', i: world.windows.indexOf(it.o) });
      if (G.repairPts < 300) { G.repairPts += 10; addPoints(10); }
    }
  }

  function updateRevive(dt: number) {
    const it = G.interact;
    if (!(it && it.kind === 'revive' && player.keys.KeyF)) { life.reviveT = 0; return; }
    if (life.reviveId !== it.o.id) { life.reviveId = it.o.id; life.reviveT = 0; }
    life.reviveT += dt;
    if (life.reviveT >= REVIVE_TIME) { life.reviveT = 0; it.o.st = 0; send(it.o.id, { k: 'revive' }); sfx.perk(); }
  }

  // ---------- Player damage ----------
  function onZombieHit(z: Zombie, t: Target) {
    if (t.id === myId()) hurtPlayer(z.dmg); else send(t.id, { k: 'hurt', dmg: z.dmg });
  }
  function hurtPlayer(dmg: number) {
    if (G.state !== 'play') return;
    sfx.hurt();
    if (player.hurt(dmg)) {
      if (G.perks.has('wind')) {
        G.perks.clear(); renderPerks(); player.maxHp = 100; player.hp = 100; player.invuln = 3; player.fast = false;
        for (const z of zombies.list) if (!z.dead && !z.elite && d2(z.root.position, player.pos) < 4) zombies.kill(z, false);
        banner('PHOENIX TONIC', 'Perks lost', 2.5);
      } else if (net) goDown(); else gameOver();
    }
  }
  function goDown() {
    life.st = 1; life.bleedT = BLEED_OUT; player.alive = false; player.down = true; player.hp = 0;
    G.mouseDown = false; G.reloading = false; player.ads = false;
    banner('YOU ARE DOWN', 'A teammate can revive you', 3);
  }
  function getUp(hpFrac: number) {
    life.st = 0; player.alive = true; player.down = false; player.hp = player.maxHp * hpFrac; player.invuln = 2;
  }
  function respawn() { getUp(1); player.pos.copy(spawnPoint(myChar())); player.vy = 0; banner('BACK IN THE FIGHT', '', 2); }
  function updateLife(dt: number) {
    if (life.st === 1) {
      life.bleedT -= dt;
      if (life.bleedT <= 0) { life.st = 2; banner('YOU BLED OUT', 'You will respawn next round', 4); }
    }
    if (!net || !isHost) return;
    // host: the game ends once nobody is standing
    let standing = life.st === 0;
    for (const pe of peers.values()) if (pe.st === 0) standing = true;
    life.overT = standing ? 0 : life.overT + dt;
    if (life.overT > 0.5) { send('all', { k: 'over' }); gameOver(); }
  }
  const trapCtx: TrapCtx = {
    zombies, player, sfx,
    // only the host kills zombies; a guest's trap kills arrive from the host like any other death
    kill: (z, o) => { if (z.dead || !isHost) return; if (z.elite) { zombies.damage(z, z.maxHp * 0.006, false, o); return; } zombies.kill(z, false, o); G.kills++; },
    hurt: d => hurtPlayer(d),
    near: (x, z, r) => Math.hypot(player.pos.x - x, player.pos.z - z) < r,
  };
  function gameOver() {
    if (G.state === 'over') return;
    G.state = 'over'; player.alive = false; player.hp = 0;
    hud.set({ phase: 'over', overTitle: net ? 'GAME OVER' : 'YOU DIED', stats: { rounds: G.round, kills: G.kills, heads: G.heads, points: G.points } });
    later(() => { document.exitPointerLock?.(); hud.set({ overVisible: true }); }, 1200);
  }

  // ---------- Input ----------
  const canvas = renderer.domElement;
  let touchCfg = loadTouchSettings();
  hud.set({ touch: touchCfg.enabled, touchCfg, canFs: canFullscreen() });
  function lock() {
    const root = document.documentElement;
    if (touchCfg.enabled) {
      // no pointer to lock on a phone: fullscreen and landscape when the browser allows it (only works when this
      // runs inside a tap: the menus also ask for it from their own handlers, before anything asynchronous)
      G.noLock = true;
      if (G.wantFs !== false) enterFullscreen();
      return;
    }
    const goLock = () => {
      if (document.pointerLockElement === canvas) return;
      try { const p = canvas.requestPointerLock() as unknown as Promise<void> | undefined; if (p && p.catch) p.catch(lockFailed); } catch { lockFailed(); }
    };
    if (!document.fullscreenElement && root.requestFullscreen && G.wantFs !== false) {
      root.requestFullscreen({ navigationUI: 'hide' }).then(goLock, goLock);
    } else goLock();
  }
  function lockFailed() { G.noLock = true; canvas.style.cursor = 'crosshair'; }
  const fp = (document as unknown as { featurePolicy?: { allowsFeature(f: string): boolean } }).featurePolicy;
  if (fp && !fp.allowsFeature('pointer-lock')) lockFailed();
  const fsChange = () => {
    if (!isFullscreen() && G.state === 'play' && !G.paused) pause();
    hud.set({ fsLabel: isFullscreen() ? 'EXIT FULLSCREEN' : 'FULLSCREEN', fullscreen: isFullscreen() });
  };
  disposers.push(onFullscreenChange(fsChange));
  canvas.style.cursor = 'none';
  let started = false;
  function start(mode: GameMode, client?: NetClient, map?: MapData) {
    if (started) return; started = true;
    if (map && JSON.stringify(map) !== JSON.stringify(level.map)) {
      scene.remove(level.root);
      level = buildLevel(map); ({ world, papM, traps } = level); zombies.world = world;
    }
    player.pos.copy(spawnPoint(0));
    if (touchCfg.enabled) touchApi.setSettings({ games: touchCfg.games + 1 }); // the button names fade out after the first games
    rules = MODES[mode];
    zombies.lod = { outlineDist: rules.outlineDist, animDist: rules.animDist };
    if (!rules.perks) world.removePerks();
    initAudio(); lock(); hud.set({ startHidden: true, phase: 'play', mode });
    G.inv = []; give(WEAPONS.pistol); G.state = 'play'; G.round = rules.startRound - 1;
    if (client) {
      net = client; isHost = client.isHost;
      client.onMessage = onNet;
      client.onPlayers = syncPeers;
      client.onClosed = reason => { banner(reason === 'host_left' ? 'THE HOST LEFT' : 'CONNECTION LOST', 'Game over', 4); gameOver(); };
      const me = client.state.players.find(pl => pl.id === client.state.you);
      player.pos.copy(spawnPoint(me?.char ?? 0));
      syncPeers(client.state.players);
      avatars.load().then(() => syncPeers(net?.state.players ?? []));
    }
    if (isHost) startRound();
  }

  // ---------- Co-op messages ----------
  function syncPeers(players: PlayerInfo[]) {
    const me = myId();
    for (const pl of players) {
      if (pl.id !== me && !peers.has(pl.id)) peers.set(pl.id, { id: pl.id, name: pl.name, char: pl.char, st: 0, pts: 0, kills: 0, pos: new THREE.Vector3(0, 0, 3), snap: null });
    }
    for (const id of [...peers.keys()]) {
      if (!players.some(pl => pl.id === id)) { const pe = peers.get(id)!; peers.delete(id); avatars.remove(id); banner(pe.name + ' LEFT', '', 2.5); }
    }
    for (const pe of peers.values()) avatars.add(pe.id, pe.name, pe.char); // no-op until the characters are loaded
  }
  function onSnap(m: Extract<GameMsg, { k: 'snap' }>) {
    zombies.applySnapshot(m.z, G.time);
    m.w.forEach((c, i) => { const w = world.windows[i]; if (w && w.count !== c) w.setCount(c); });
    G.dogRound = m.dog;
    if (m.r !== G.round) { G.round = m.r; roundStartUi(); }
    if (G.inRound && !m.ir) roundEndUi();
    G.inRound = m.ir;
  }
  function onNet(from: number, m: GameMsg) {
    if (G.state !== 'play') return;
    switch (m.k) {
      case 'pl': {
        const pe = peers.get(from); if (!pe) return;
        pe.snap = m.s; pe.st = m.s.st; pe.pts = m.s.pts; pe.kills = m.s.kills; pe.pos.set(...m.s.p);
        avatars.setState(from, m.s);
        break;
      }
      case 'snap': if (!isHost) onSnap(m); break;
      case 'zdie': {
        if (isHost) return;
        const z = zombies.byId(m.id);
        if (z && !z.dead) zombies.kill(z, m.h, { shock: m.o === 1, burn: m.o === 2, fling: m.f ? new THREE.Vector3(...m.f) : null });
        break;
      }
      case 'hit': if (isHost) onRemoteHit(from, m); break;
      case 'award': if (m.n) addPoints(m.n); if (m.kill) { G.kills++; if (m.head) G.heads++; } break;
      case 'hurt':
        hurtPlayer(m.dmg);
        if (m.kb) { player.pos.x += m.kb[0]; player.pos.z += m.kb[1]; player.vy = 4; player.onGround = false; player.shake = Math.max(player.shake, 0.8); }
        break;
      case 'door': { const d = world.doors[m.i]; if (d && !d.open) { world.openDoor(d); sfx.door(); } break; }
      case 'trap': { const t = traps.list[m.i]; if (t && t.state === 'ready') traps.activate(t, trapCtx); break; }
      case 'rep': { const w = world.windows[m.i]; if (isHost && w && w.count < 6) w.setCount(w.count + 1); break; }
      case 'drop': if (!isHost) spawnDrop(m.id, m, m.key); break;
      case 'pick': {
        const i = G.drops.findIndex(d => d.key === m.key);
        if (i >= 0) { const d = G.drops[i]; scene.remove(d.m); G.drops.splice(i, 1); applyDrop(d.id); }
        break;
      }
      case 'revive': if (life.st === 1) { getUp(0.5); banner('REVIVED', '', 2); sfx.powerup(); } break;
      case 'knife': { avatars.knife(from); const c = avatars.chest(from); if (c) withVolume(1 - c.distanceTo(player.pos) / 30, () => sfx.knife()); break; }
      case 'shot': { const c = avatars.chest(from); if (c) withVolume(1 - c.distanceTo(player.pos) / 40, () => sfx.shot(m.s)); break; }
      case 'boom': explodeFx(new THREE.Vector3(...m.p), m.r, m.c, m.small); break;
      case 'over': gameOver(); break;
    }
  }
  /** ~15 Hz: our player for everyone; zombies, round and barricades from the host. */
  function netTick(dt: number) {
    if (!net) return;
    netAcc += dt; if (netAcc < 1 / NET_HZ) return; netAcc = 0;
    const w = curW();
    const a: PeerAnim = player.crouching ? 3 : !player.moving ? 0 : player.sprinting ? 2 : 1;
    send('all', { k: 'pl', s: { p: v3(player.pos), yaw: r2(player.yaw), pt: r2(player.pitch), m: w && !w.inMachine ? w.base.id : '', l: w ? w.lvl : 0, a, st: life.st, pts: G.points, kills: G.kills } });
    if (isHost) send('all', { k: 'snap', r: G.round, ir: G.inRound, dog: G.dogRound, w: world.windows.map(wi => wi.count), z: zombies.snapshot() });
  }
  function pause() {
    if (G.state !== 'play' || G.paused) return;
    G.paused = true; G.pauseAt = performance.now(); G.mouseDown = false; player.ads = false; player.keys = {};
    hud.set({ paused: true, pauseStats: `Round ${G.round} · ${G.kills} kills · ${G.points} points` });
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function resume() { hud.set({ paused: false }); G.paused = false; clock.getDelta(); lock(); }
  on(document, 'pointerlockerror', () => { lockFailed(); });
  on(document, 'pointerlockchange', () => {
    G.locked = document.pointerLockElement === canvas;
    if (G.locked) G.noLock = false;
    if (!G.locked && G.state === 'play' && !G.noLock) pause();
  });
  const mouse = { x: innerWidth / 2, y: innerHeight / 2, inside: true };
  on(document, 'mouseleave', () => { mouse.inside = false; });
  on(document, 'mouseenter', () => { mouse.inside = true; });
  on(document, 'mousemove', e => {
    mouse.x = e.clientX; mouse.y = e.clientY; mouse.inside = true;
    // touch: the on-screen controls do the looking (a tap also sends mouse events)
    if (G.state === 'play' && !G.paused && !touchCfg.enabled) {
      const mx = e.movementX || 0, my = e.movementY || 0;
      if (Math.abs(mx) > 250 || Math.abs(my) > 250) return;
      player.look(mx, my);
    }
  });
  let edgeL = false, edgeR = false;
  function edgeTurn(dt: number) {
    if (!document.hasFocus()) return;
    let tx = 0, ty = 0;
    if (player.keys.ArrowLeft) tx -= 1; if (player.keys.ArrowRight) tx += 1;
    if (player.keys.ArrowUp) ty -= 1; if (player.keys.ArrowDown) ty += 1;
    if (G.noLock && !G.locked && mouse.inside && !touchCfg.enabled) {
      const ex = Math.max(40, innerWidth * 0.06), ey = Math.max(30, innerHeight * 0.06);
      if (mouse.x < ex) tx -= (1 - mouse.x / ex) * 0.8; else if (mouse.x > innerWidth - ex) tx += (1 - (innerWidth - mouse.x) / ex) * 0.8;
      if (mouse.y < ey) ty -= (1 - mouse.y / ey) * 0.6; else if (mouse.y > innerHeight - ey) ty += (1 - (innerHeight - mouse.y) / ey) * 0.6;
    }
    edgeL = tx < 0; edgeR = tx > 0;
    if (tx || ty) player.look(tx * 900 * dt, ty * 600 * dt);
  }
  on(canvas, 'mousedown', e => {
    if (G.state !== 'play' || G.paused) return;
    if (!G.locked) lock();
    e.preventDefault();
    if (e.button === 0) { G.mouseDown = true; G.clicked = true; }
    if (e.button === 2) player.ads = true;
  });
  on(window, 'mouseup', e => { if (e.button === 0) G.mouseDown = false; if (e.button === 2) player.ads = false; });
  on(window, 'contextmenu', e => e.preventDefault());
  on(window, 'wheel', () => { if (G.state === 'play' && G.inv.length > 1) equip((G.cur + 1) % G.inv.length); });
  on(window, 'keydown', e => {
    if (e.code === 'Escape' || e.code === 'KeyP') { if (G.state === 'play') { if (!G.paused) pause(); else if (performance.now() - (G.pauseAt || 0) > 300) resume(); } return; }
    if (G.state !== 'play' || G.paused) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    player.keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyR') startReload();
    if (e.code === 'KeyV') knife();
    if (e.code === 'KeyG') throwNade();
    if (e.code === 'KeyC' && player.trySlide()) sfx.slide();
    if (e.code === 'KeyF') interact(G.interact);
    if (e.code === 'Digit1' && G.cur !== 0) equip(0);
    if (e.code === 'Digit2' && G.cur !== 1) equip(1);
  });
  on(window, 'keyup', e => { player.keys[e.code] = false; });
  const releaseAll = () => { player.keys = {}; G.mouseDown = false; player.ads = false; };
  on(window, 'blur', releaseAll);
  on(document, 'visibilitychange', releaseAll);
  disposers.push(onFullscreenChange(releaseAll));
  on(document, 'pointerlockchange', releaseAll);

  // Touch auto-fire: is the crosshair on a zombie within the weapon's range? (checked ten times a second)
  let aimT = 0, aimHit = false;
  const aimRay = new THREE.Raycaster(), aimDir = new THREE.Vector3();
  function aimedAtZombie(dt: number, range: number) {
    aimT -= dt;
    if (aimT > 0) return aimHit;
    aimT = 0.1;
    camera.getWorldDirection(aimDir); aimRay.set(camera.position, aimDir); aimRay.far = range;
    const h = aimRay.intersectObjects([...zombies.hitMeshes, ...world.solids], false)[0];
    const z = h?.object.userData.zombie as Zombie | undefined;
    aimHit = !!z && !z.dead;
    return aimHit;
  }
  const playing = () => G.state === 'play' && !G.paused;
  const touchApi: TouchApi = {
    move(x, y) { player.stick.x = x; player.stick.y = y; },
    look(dx, dy) { if (playing()) player.look(dx * TOUCH_LOOK * touchCfg.look, dy * TOUCH_LOOK * touchCfg.look); },
    fire(down) { if (!playing()) { G.mouseDown = false; return; } G.mouseDown = down; if (down) G.clicked = true; },
    aim() { if (playing()) player.ads = !player.ads; },
    sprint(on) { player.keys.ShiftLeft = on && playing(); },
    jump(down) { player.keys.Space = down && playing(); },
    crouch() {
      if (!playing()) return;
      if (player.sprinting && player.trySlide()) { sfx.slide(); player.keys.KeyC = false; } else player.keys.KeyC = !player.keys.KeyC;
    },
    reload() { if (playing()) startReload(); },
    knife() { if (playing()) knife(); },
    nade() { if (playing()) throwNade(); },
    use(down) { player.keys.KeyF = down && playing(); if (down && playing()) interact(G.interact); },
    swap() { if (playing() && G.inv.length > 1) equip((G.cur + 1) % G.inv.length); },
    pause() { pause(); },
    fullscreen() { G.wantFs = true; enterFullscreen(); },
    release() { player.stick.x = player.stick.y = 0; G.mouseDown = false; player.keys.ShiftLeft = player.keys.Space = player.keys.KeyF = false; },
    setSettings(patch) {
      touchCfg = { ...touchCfg, ...patch }; saveTouchSettings(touchCfg);
      hud.set({ touch: touchCfg.enabled, touchCfg });
      canvas.style.cursor = touchCfg.enabled ? 'default' : 'none';
    },
  };

  // ---------- Loop ----------
  const clock = new THREE.Clock();
  const vmPos = hipPos.clone();
  let adsK = 0; // 0 = hip, 1 = fully aimed
  let sprintK = 0; // 0 = weapon up, 1 = full sprint pose
  const SPRINT_IN = 0.18, SPRINT_OUT = 0.14, SPRINT_FIRE_MAX = 0.25;
  function updateViewModel(dt: number) {
    const vm = G.vm; if (!vm) return;
    const cw = curW(); vm.visible = !(cw && cw.inMachine) && life.st === 0;
    const blend = Math.min(1, dt * 14);
    vmPos.lerp(player.ads ? adsPos : hipPos, blend); adsK += ((player.ads ? 1 : 0) - adsK) * blend;
    const kick = G.recoil * (1 - adsK * 0.7); // keep the muzzle from jumping over the target while aiming
    const bobA = player.moving ? (player.ads ? 0.15 : 1) : 0;
    vm.position.set(vmPos.x + Math.cos(player.bob * 0.5) * 0.012 * bobA, vmPos.y + Math.abs(Math.sin(player.bob * 0.5)) * 0.012 * bobA, vmPos.z + kick * 0.06);
    vm.rotation.set(kick * 0.25, 0, 0);
    if (sprintK > 0) {
      // Weapon carried across the chest, muzzle up and to the left, with a running figure-eight sway.
      const e = sprintK * sprintK * (3 - 2 * sprintK), ph = player.bob * 0.5;
      vm.position.x += (-0.03 + Math.sin(ph) * 0.025) * e;
      vm.position.y += (-0.03 - Math.abs(Math.cos(ph)) * 0.02) * e;
      vm.position.z += 0.03 * e;
      vm.rotation.x += (0.18 + Math.sin(ph * 2) * 0.04) * e;
      vm.rotation.y += 0.55 * e;
      vm.rotation.z += (0.45 + Math.sin(ph) * 0.07) * e;
    }
    if (player.slideT > 0) { vm.rotation.z = 0.35; vm.position.x -= 0.04; vm.position.y -= 0.02; }
    nadeVm.visible = G.throwT > 0;
    if (G.throwT > 0) {
      const k = 1 - G.throwT / 0.55;
      vm.position.y -= Math.sin(Math.min(1, k * 1.4) * Math.PI) * 0.3;
      const wind = Math.min(1, k / 0.55), fling = Math.max(0, (k - 0.55) / 0.45);
      nadeVm.position.set(-0.12 + fling * 0.1, -0.12 + wind * 0.1 - fling * 0.25, -0.3 + wind * 0.12 - fling * 0.25);
      nadeVm.rotation.set(-0.4 + wind * 0.6 - fling * 1.6, 0.2, 0);
      nadeVm.children[0].visible = nadeVm.children[1].visible = fling < 0.1;
    }
    if (G.reloading && cw) { const k = Math.sin(Math.min(1, 1 - G.reloadT / (cw.def.reload * (G.perks.has('quick') ? 0.5 : 1))) * Math.PI); vm.rotation.x -= k * 0.7; vm.rotation.z = k * 0.4; vm.position.y -= k * 0.08; }
    if (G.swapT > 0) vm.position.y -= G.swapT * 0.9;
    const ke = G.knifeT > 0 ? KNIFE.dur - G.knifeT : null;
    if (ke !== null) { const k = knifeDip(ke); vm.position.y -= k * 0.4; vm.rotation.x -= k * 0.5; }
    knifeView.update(ke, dt);
    const muzzle = vm.userData.muzzle as THREE.Group;
    muzzle.visible = G.flashT > 0;
    if (G.flashT > 0) muzzle.rotation.z = Math.random() * 6;
    G.recoil = Math.max(0, G.recoil - dt * 6);
  }
  function updateHud() {
    const w = curW();
    const patch: Partial<HudState> = { points: G.points };
    if (w) {
      const low = w.mag <= Math.ceil(w.def.mag * 0.25);
      patch.wname = w.inMachine ? 'IN THE MACHINE' : w.def.name;
      patch.wcolor = w.def.pap ? hex(w.def.tint!) : '';
      patch.mag = String(w.mag); patch.res = '/ ' + w.reserve; patch.magLow = low;
      patch.reloadHint = G.reloading ? 'RELOADING…' : (w.mag === 0 && w.reserve === 0 ? 'NO AMMO' : (low ? (touchCfg.enabled ? 'RELOAD' : '[R] RELOAD') : ''));
    }
    if (touchCfg.enabled) patch.pad = { ads: player.ads, crouch: player.crouching || player.slideT > 0, sprint: player.sprinting, swap: G.inv.length > 1, nade: G.nades > 0 };
    patch.vignette = Math.min(0.95, (1 - player.hp / player.maxHp) * 1.3);
    patch.crossOpacity = player.ads ? 0 : 1 - sprintK;
    patch.crossGap = 6 + ((w ? w.def.spread : 0) * (player.moving ? 1.5 : 1) + G.bloom) * 380;
    patch.nades = G.nades;
    patch.prompt = promptFor(G.interact);
    const boss = zombies.list.find(z => z.elite && !z.dead);
    patch.bossPct = boss ? Math.max(0, boss.hp / boss.maxHp * 100) : null;
    patch.powers = (Object.entries(G.powers) as [DropId, number][]).filter(([, t]) => t > 0).map(([id, t]) => ({ color: '#' + DROPS[id].color.toString(16), t: Math.ceil(t) }));
    patch.edgeL = edgeL; patch.edgeR = edgeR;
    patch.team = [...peers.values()].map(pe => ({ name: pe.name, pts: pe.pts, st: pe.st }));
    patch.life = life.st === 1 ? `DOWN · bleeding out in ${Math.ceil(life.bleedT)}s` : life.st === 2 ? 'DEAD · you respawn next round' : '';
    hud.set(patch);
  }
  let raf = 0;
  function frame() { raf = requestAnimationFrame(frame); step(Math.min(0.05, clock.getDelta())); }
  // Browsers stop animation frames in background tabs; the host must keep simulating for the others.
  // Hidden tabs get ~1 timer tick per second, so catch up the elapsed time in small steps (at most 1 s).
  const bgTick = window.setInterval(() => {
    if (!document.hidden || !net) return;
    for (let t = Math.min(1, clock.getDelta()); t > 0; t -= 0.05) step(Math.min(0.05, t), false);
  }, 50);
  disposers.push(() => clearInterval(bgTick));
  function step(dt: number, draw = true) {
    // a co-op game cannot be paused: the menu opens but the world keeps going
    if (G.state === 'play' && (!G.paused || net)) {
      G.time += dt;
      G.fireT -= dt; G.flashT -= dt; G.swapT = Math.max(0, G.swapT - dt);
      G.bloom = Math.max(0, G.bloom - dt * 0.12);
      if (G.throwT > 0) { G.throwT -= dt; if (!G.nadeOut && G.throwT < 0.25) { G.nadeOut = true; releaseNade(); } }
      if (G.time - G.lastShot > 0.12 && G.recoilRec > 0) { const r = Math.min(G.recoilRec, G.recoilRec * dt * 7 + dt * 0.01); player.pitch -= r; G.recoilRec -= r; }
      if (G.knifeT > 0) updateKnife(dt);
      if (G.reloading) {
        G.reloadT -= dt;
        const w = curW();
        if (G.reloadT <= 0 && w) { const n = Math.min(w.def.mag - w.mag, w.reserve); w.mag += n; w.reserve -= n; G.reloading = false; }
      }
      const w = curW();
      edgeTurn(dt);
      const auto = touchCfg.enabled && touchCfg.autoFire && !!w && aimedAtZombie(dt, w.def.range);
      player.firing = G.mouseDown || G.clicked || auto;
      player.update(dt, world.colliders, zombies.list);
      // Sprint-out: the weapon has to be raised before it can fire; a click made while sprinting is kept until then.
      sprintK = player.sprinting ? Math.min(1, sprintK + dt / SPRINT_IN) : Math.max(0, sprintK - dt / SPRINT_OUT);
      const raised = sprintK <= SPRINT_FIRE_MAX;
      if (w && raised && (G.clicked || auto || (w.def.auto && G.mouseDown))) fire();
      if (raised) G.clicked = false;
      if (isHost) zombies.update(dt, targets(), onZombieHit); else zombies.updateRemote(dt, player.pos, G.time);
      world.update(dt, G.time);
      G.interact = life.st === 0 ? findInteract() : null; updateRepair(dt); updateRevive(dt); updateLife(dt);
      if (isHost) updateRounds(dt);
      updateDrops(dt); updateFx(dt); updateBox(dt);
      updateNades(dt); updateShots(dt); updatePap(dt); traps.update(dt, trapCtx, G.time);
      spawnLight.intensity = Math.max(0, spawnLight.intensity - dt * 80);
      bloodK += ((G.dogRound && G.inRound ? 1 : 0) - bloodK) * Math.min(1, dt * 1.5);
      bg.copy(NIGHT_HORIZON).lerp(BLOOD_HORIZON, bloodK); fog.color.copy(bg);
      flashLight.intensity = G.flashT > 0 ? 12 : 0; flashLight.position.copy(camera.position);
      const tf = player.ads ? 55 : player.slideT > 0 ? 86 : player.sprinting ? 82 : 75;
      if (Math.abs(camera.fov - tf) > 0.1) { camera.fov += (tf - camera.fov) * Math.min(1, dt * 12); camera.updateProjectionMatrix(); }
      avatars.update(dt); netTick(dt);
      updateViewModel(dt); updateHud();
    } else if (G.state === 'over') {
      camera.position.y = Math.max(0.4, camera.position.y - dt * 1.5); camera.rotation.z = Math.min(0.6, camera.rotation.z + dt * 0.5);
      if (isHost) zombies.update(dt, targets(), () => {}); else zombies.updateRemote(dt, player.pos, G.time);
      avatars.update(dt); updateFx(dt);
    } else if (G.state === 'menu') {
      G.time += dt; const t = G.time * 0.08;
      camera.position.set(Math.cos(t) * 6, 2.6, Math.sin(t) * 6); camera.rotation.set(-0.15, Math.PI / 2 - t + Math.PI, 0);
      camera.lookAt(0, 1.2, 0);
    }
    if (!draw) return;
    sky.update(camera.position, bloodK);
    renderer.clear(); renderer.render(scene, camera);
    if (G.state === 'play') { renderer.clearDepth(); renderer.render(vScene, vCam); }
  }

  hud.set({ ready: true });
  frame();

  return {
    start,
    touch: touchApi,
    resume,
    restart: () => location.reload(),
    quit: () => location.reload(), // back to the main menu (and out of the co-op room)
    toggleFullscreen() {
      if (isFullscreen()) { G.wantFs = false; exitFullscreen(); }
      else { G.wantFs = true; enterFullscreen(); }
    },
    setSens(v: number) { player.sens = v; hud.set({ sens: v }); },
    dispose() {
      cancelAnimationFrame(raf);
      disposers.forEach(f => f());
      timers.forEach(id => clearTimeout(id));
      renderer.dispose();
      renderer.domElement.remove();
    },
  };
}
