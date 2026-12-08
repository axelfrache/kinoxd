/** Damage multiplier applied for each zombie a bullet has already gone through. */
export const PEN_FALLOFF = 0.6;

/** A raycast intersection, sorted by distance (what `Raycaster.intersectObjects` returns). */
export interface RayHit<P> { object: { userData: Record<string, unknown> }; point: P }

export interface PierceTarget<Z, P> {
  zombie: Z;
  /** true if the bullet went through this zombie's head box */
  head: boolean;
  /** where the bullet entered this zombie */
  point: P;
  /** damage multiplier: 1 for the first zombie, then × falloff for each zombie crossed */
  mult: number;
}

/**
 * Picks the zombies a single bullet hits.
 * - Zombie hitboxes carry `userData.zombie` (and `userData.part === 'head'` for the head box);
 *   anything else is a wall or solid and stops the bullet.
 * - Each zombie is hit at most once; its head and body boxes count as one hit, a headshot if
 *   the head box is anywhere along the ray.
 * - `penetration` is the number of extra zombies the bullet goes through after the first one.
 * `wall` is the point where the bullet hit a solid, or null if it stopped inside a zombie or hit nothing.
 */
export function pierce<Z, P>(hits: readonly RayHit<P>[], penetration: number, falloff = PEN_FALLOFF) {
  const targets: PierceTarget<Z, P>[] = [];
  const byZombie = new Map<Z, PierceTarget<Z, P>>();
  const spent = () => targets.length > penetration;
  for (const h of hits) {
    const zombie = h.object.userData.zombie as Z | undefined;
    if (!zombie) return { targets, wall: spent() ? null : h.point };
    const head = h.object.userData.part === 'head';
    const seen = byZombie.get(zombie);
    if (seen) { seen.head ||= head; continue; }
    if (spent()) break;
    const t: PierceTarget<Z, P> = { zombie, head, point: h.point, mult: falloff ** targets.length };
    targets.push(t); byZombie.set(zombie, t);
  }
  return { targets, wall: null as P | null };
}
