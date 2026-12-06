import type { EntityManager } from 'typeorm';
import type { Course, Group, Student } from '../../center/center.entities';
import type { User } from '../../users/user.entity';

/** Deterministic PRNG so every demo database looks the same. */
export function rng(seed = 7) {
  let s = seed >>> 0;
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => Math.floor(next() * (max - min + 1)) + min,
    pick: <T>(arr: readonly T[]) => arr[Math.floor(next() * arr.length)],
    chance: (p: number) => next() < p,
  };
}

export type Rng = ReturnType<typeof rng>;

/** Everything the seed sections share; later stages read from it and add their own data. */
export interface SeedContext {
  ds: EntityManager;
  r: Rng;
  today: string;
  admins: User[];
  mentors: User[];
  parents: User[];
  courses: Course[];
  groups: Group[];
  students: Student[];
  /** parentId per studentId (primary parent) */
  primaryParent: Map<string, string>;
}
