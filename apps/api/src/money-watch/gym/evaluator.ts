import type { FindingType } from '../money-watch.types';
import type { Truth } from './generator';

/**
 * Training gym, part 2: the score. Same contract as the auditgym grader:
 * one-to-one matching, a finding is a true positive only with the right type, the same records and the right sum
 * (±1 %, at least ±1 ₸) and some evidence; a repeated finding is a false positive, not a free second try.
 * reward = clip(2·F1 − 1 − 0.002·steps, −1, 1): silence on clean books earns 1, accusing clean books costs.
 */

export interface Claim {
  type: FindingType;
  affectedIds: string[];
  amount: number;
  evidenceIds: string[];
}

export interface Score {
  tp: number;
  fp: number;
  fn: number;
  precision: number;
  recall: number;
  f1: number;
  reward: number;
  /** what was missed and what was wrong, for the report */
  missed: Truth[];
  wrong: Claim[];
}

const STEP_COST = 0.002;
const canon = (ids: string[]) => [...ids].sort().join(',');
export const amountOk = (claimed: number, expected: number) => Math.abs(claimed - expected) <= Math.max(Math.abs(expected) * 0.01, 100);

export function f1Of(tp: number, fp: number, fn: number) {
  if (tp + fp + fn === 0) return 1; // clean books, nothing claimed
  return (2 * tp) / (2 * tp + fp + fn);
}

export function score(truth: Truth[], claims: Claim[], steps = 0): Score {
  const open = [...truth];
  const wrong: Claim[] = [];
  let tp = 0;
  for (const c of claims) {
    const i = open.findIndex(
      (t) => t.type === c.type && canon(t.affectedIds) === canon(c.affectedIds) && amountOk(c.amount, t.amount) && c.evidenceIds.length > 0,
    );
    if (i >= 0) {
      tp++;
      open.splice(i, 1);
    } else wrong.push(c);
  }
  const fp = wrong.length;
  const fn = open.length;
  const precision = tp + fp ? tp / (tp + fp) : truth.length ? 0 : 1;
  const recall = tp + fn ? tp / (tp + fn) : 1;
  const f1 = f1Of(tp, fp, fn);
  const reward = Math.max(-1, Math.min(1, 2 * f1 - 1 - STEP_COST * steps));
  return { tp, fp, fn, precision, recall, f1, reward, missed: open, wrong };
}
