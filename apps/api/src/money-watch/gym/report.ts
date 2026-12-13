import { FINDING_TYPES, type FindingType } from '../money-watch.types';
import { score } from './evaluator';
import { makeEpisode, type EpisodeOptions } from './generator';
import type { Policy } from './env';

export interface PolicyRow {
  policy: string;
  episodes: number;
  tp: number;
  fp: number;
  fn: number;
  /** micro-averaged over all episodes */
  precision: number;
  recall: number;
  f1: number;
  /** mean reward per episode */
  reward: number;
  /** mean reward on the clean episodes only (silence must win there) */
  cleanReward: number | null;
  /** share of clean episodes with not a single false alarm */
  cleanPass: number | null;
}

export interface GymReport {
  split: 'train' | 'dev';
  seeds: [number, number];
  rows: PolicyRow[];
  /** recall per error type for each policy */
  byType: Record<string, Partial<Record<FindingType, { found: number; total: number }>>>;
}

/** Seeds never overlap: train 1…N, dev 100001…; thresholds are tuned on train and reported on dev. */
export const seedsOf = (split: 'train' | 'dev', episodes: number): number[] =>
  Array.from({ length: episodes }, (_, i) => (split === 'train' ? 1 : 100_001) + i);

export async function runGym(policies: Record<string, Policy>, split: 'train' | 'dev' = 'dev', episodes = 200, opts: EpisodeOptions = {}): Promise<GymReport> {
  const seeds = seedsOf(split, episodes);
  const eps = seeds.map((s) => makeEpisode(s, opts));
  const rows: PolicyRow[] = [];
  const byType: GymReport['byType'] = {};
  for (const [name, policy] of Object.entries(policies)) {
    let tp = 0;
    let fp = 0;
    let fn = 0;
    let reward = 0;
    let clean = 0;
    let cleanReward = 0;
    let cleanPass = 0;
    const types: Partial<Record<FindingType, { found: number; total: number }>> = {};
    for (const t of FINDING_TYPES) types[t] = { found: 0, total: 0 };
    for (const e of eps) {
      const res = await policy(e);
      const s = score(e.truth, res.claims, res.steps);
      tp += s.tp;
      fp += s.fp;
      fn += s.fn;
      reward += s.reward;
      if (!e.truth.length) {
        clean++;
        cleanReward += s.reward;
        if (!res.claims.length) cleanPass++;
      }
      for (const t of e.truth) {
        types[t.type]!.total++;
        if (!s.missed.includes(t)) types[t.type]!.found++;
      }
    }
    rows.push({
      policy: name,
      episodes: eps.length,
      tp,
      fp,
      fn,
      precision: tp + fp ? tp / (tp + fp) : 1,
      recall: tp + fn ? tp / (tp + fn) : 1,
      f1: tp + fp + fn ? (2 * tp) / (2 * tp + fp + fn) : 1,
      reward: reward / eps.length,
      cleanReward: clean ? cleanReward / clean : null,
      cleanPass: clean ? cleanPass / clean : null,
    });
    byType[name] = types;
  }
  return { split, seeds: [seeds[0], seeds.at(-1)!], rows, byType };
}
