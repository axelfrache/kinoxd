import * as THREE from 'three';
import { collideCircle, type Collider } from './world';
import type { Zombie } from './zombies';

export class Player {
  cam: THREE.PerspectiveCamera;
  pos = new THREE.Vector3(0, 0, 3);
  vy = 0; yaw = 0; pitch = 0; keys: Record<string, boolean> = {};
  hp = 100; maxHp = 100; hurtT = 99; invuln = 0;
  onGround = true; bob = 0; moving = false; sprinting = false; ads = false;
  /** Set by the game while the fire button is held: shooting cancels the sprint. */
  firing = false;
  /** Co-op: knocked down, waiting for a teammate to revive them (camera on the floor, cannot move). */
  down = false;
  alive = true; shake = 0; r = 0.35; punch = 0;
  slideT = 0; slideCd = 0; slideMax = 0.75; slideDir = new THREE.Vector3(); eye = 1.62; crouching = false;
  sens = 1; fast = false;
  /** Touch joystick: x right, y forward, length 0-1 (0 when unused; the keys apply then). */
  stick = { x: 0, y: 0 };
  /** Height of what is underfoot at (x, z) coming from height `y` (the game hands in the map's floors and stairs). */
  ground: (x: number, z: number, y: number) => number = () => 0;

  constructor(camera: THREE.PerspectiveCamera) { this.cam = camera; }

  look(dx: number, dy: number) {
    const s = 0.0022 * (this.sens || 1) * (this.ads ? 0.6 : 1);
    this.yaw -= dx * s; this.pitch -= dy * s;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch));
  }
  trySlide() {
    if (!this.sprinting || !this.onGround || this.slideCd > 0 || this.slideT > 0) return false;
    this.slideMax = this.fast ? 1.0 : 0.75; this.slideT = this.slideMax; this.slideCd = this.fast ? 0.8 : 1.2;
    this.slideDir.set(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    return true;
  }
  update(dt: number, cols: Collider[], zombies: Zombie[]) {
    const k = this.keys;
    const st = this.stick, stLen = Math.min(1, Math.hypot(st.x, st.y)), analog = stLen > 0.08;
    const f = analog ? st.y : (k.KeyW ? 1 : 0) - (k.KeyS ? 1 : 0), s = analog ? st.x : (k.KeyD ? 1 : 0) - (k.KeyA ? 1 : 0);
    const amt = analog ? 0.25 + 0.75 * stLen : 1; // a half-pushed stick walks slower
    this.slideCd -= dt;
    const sliding = this.slideT > 0;
    this.crouching = !sliding && !!k.KeyC;
    this.sprinting = !sliding && !this.crouching && !!k.ShiftLeft && f > 0 && !this.ads && !this.firing;
    if (sliding) {
      this.slideT -= dt;
      const sp = 3 + (this.fast ? 10.5 : 9) * Math.max(0, this.slideT / this.slideMax);
      this.pos.addScaledVector(this.slideDir, sp * dt);
      this.moving = true;
      if (k.Space) { this.slideT = 0; this.vy = 6.6; this.onGround = false; }
    } else {
      const speed = this.ads ? 2.8 : this.crouching ? 2.3 : this.sprinting ? (this.fast ? 8.4 : 7) : (this.fast ? 5.2 : 4.6);
      const fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw), rx = Math.cos(this.yaw), rz = -Math.sin(this.yaw);
      const mx = fx * f + rx * s, mz = fz * f + rz * s; const ml = Math.hypot(mx, mz);
      this.moving = ml > 0 && this.alive;
      if (this.moving) { this.pos.x += mx / ml * speed * amt * dt; this.pos.z += mz / ml * speed * amt * dt; }
      if (this.moving && this.onGround) this.bob += dt * speed * amt * 2.1;
      if (k.Space && this.onGround && !this.crouching) { this.vy = 6.2; this.onGround = false; }
    }
    for (const z of zombies) {
      if (z.dead || z.state !== 'inside') continue;
      const dx = this.pos.x - z.root.position.x, dz = this.pos.z - z.root.position.z, d = Math.hypot(dx, dz);
      if (d < 0.7 && d > 1e-4) { this.pos.x += dx / d * (0.7 - d); this.pos.z += dz / d * (0.7 - d); }
    }
    collideCircle(this.pos, this.r, cols, false);
    const g = this.ground(this.pos.x, this.pos.z, this.pos.y);
    // walking down stairs or off a step: stay on the ground rather than falling a little every frame
    if (this.onGround && this.vy <= 0 && this.pos.y - g < 0.6) { this.pos.y = g; this.vy = 0; }
    else {
      this.vy -= 20 * dt; this.pos.y += this.vy * dt;
      this.onGround = this.pos.y <= g;
      if (this.onGround) { this.pos.y = g; this.vy = 0; }
    }

    this.hurtT += dt; this.invuln -= dt;
    if (this.hurtT > 3 && this.hp < this.maxHp) this.hp = Math.min(this.maxHp, this.hp + this.maxHp * 0.6 * dt);
    this.shake = Math.max(0, this.shake - dt * 3);
    this.punch -= this.punch * Math.min(1, dt * 14);

    const eyeT = this.down ? 0.45 : this.slideT > 0 ? 0.95 : this.crouching ? 1.15 : 1.62;
    this.eye += (eyeT - this.eye) * Math.min(1, dt * 14);
    const by = this.moving && this.slideT <= 0 ? Math.sin(this.bob) * 0.045 : 0;
    this.cam.position.set(this.pos.x, this.pos.y + this.eye + by, this.pos.z);
    const sh = this.shake * 0.05;
    const roll = this.down ? 0.35 : this.slideT > 0 ? 0.07 : 0;
    this.cam.rotation.set(this.pitch + this.punch + (Math.random() - 0.5) * sh, this.yaw + (Math.random() - 0.5) * sh, roll);
  }
  hurt(d: number) {
    if (!this.alive || this.invuln > 0) return false;
    this.hp -= d; this.hurtT = 0; this.shake = Math.max(this.shake, Math.min(1, d / 40));
    return this.hp <= 0;
  }
}
