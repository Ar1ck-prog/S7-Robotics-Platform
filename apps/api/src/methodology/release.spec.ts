import { methodologyReleaseAt } from './release';

const at = (s: string) => new Date(`${s}:00+05:00`);
const rel = (startsAt: string, prev: string | null, weekly = true) =>
  methodologyReleaseAt({ startsAt: at(startsAt), weekly, prevStartsAt: prev ? at(prev) : null }, 12).toISOString();

describe('methodologyReleaseAt', () => {
  it('ordinary program: 12 h before the session', () => {
    expect(rel('2026-12-25T15:00', '2026-12-18T15:00', false)).toBe(at('2026-12-25T03:00').toISOString());
  });
  it('weekly: Saturday 08:00 after the previous session', () => {
    expect(rel('2027-01-22T15:00', '2027-01-15T15:00')).toBe(at('2027-01-16T08:00').toISOString());
  });
  it('weekly: over the holidays the next lesson is open from the first Saturday', () => {
    expect(rel('2027-01-15T15:00', '2026-12-25T15:00')).toBe(at('2026-12-26T08:00').toISOString());
  });
  it('weekly: the first session opens on the Saturday before its week', () => {
    expect(rel('2026-12-25T15:00', null)).toBe(at('2026-12-19T08:00').toISOString());
    expect(rel('2026-12-21T09:00', null)).toBe(at('2026-12-19T08:00').toISOString());
  });
  it('weekly: two sessions in one week and weekend groups fall back to the ordinary rule', () => {
    expect(rel('2026-12-24T15:00', '2026-12-22T15:00')).toBe(at('2026-12-24T03:00').toISOString());
    expect(rel('2027-01-02T10:00', '2026-12-26T10:00')).toBe(at('2027-01-01T22:00').toISOString());
  });
  it('weekly: days near midnight are counted in the centre zone', () => {
    // Monday 01:00 in Almaty is still Sunday in UTC
    expect(rel('2027-01-18T01:00', '2027-01-11T01:00')).toBe(at('2027-01-16T08:00').toISOString());
  });
});
