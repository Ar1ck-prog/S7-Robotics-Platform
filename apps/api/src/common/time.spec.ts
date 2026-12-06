import { addDays, daysBetween, inQuietHours, isoWeekday, localDate, localTime, monthBounds, quietHoursEnd, zonedToUtc } from './time';

describe('center time (Asia/Almaty, UTC+5)', () => {
  it('converts local wall time to UTC', () => {
    expect(zonedToUtc('2026-12-07', '16:00').toISOString()).toBe('2026-12-07T11:00:00.000Z');
    expect(zonedToUtc('2026-12-07', '02:30').toISOString()).toBe('2026-12-06T21:30:00.000Z');
  });
  it('formats UTC back to local date/time', () => {
    const at = new Date('2026-12-06T21:30:00.000Z');
    expect(localDate(at)).toBe('2026-12-07');
    expect(localTime(at)).toBe('02:30');
  });
  it('calendar helpers', () => {
    expect(isoWeekday('2026-12-07')).toBe(1); // Monday
    expect(isoWeekday('2026-12-13')).toBe(7);
    expect(addDays('2026-12-30', 3)).toBe('2027-01-02');
    expect(daysBetween('2026-12-01', '2026-12-31')).toBe(30);
    expect(monthBounds('2027-02-14')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
  it('quiet hours crossing midnight', () => {
    expect(inQuietHours(zonedToUtc('2026-12-07', '23:10'), '22:00', '08:00')).toBe(true);
    expect(inQuietHours(zonedToUtc('2026-12-07', '07:59'), '22:00', '08:00')).toBe(true);
    expect(inQuietHours(zonedToUtc('2026-12-07', '12:00'), '22:00', '08:00')).toBe(false);
    expect(quietHoursEnd(zonedToUtc('2026-12-07', '23:10'), '08:00').toISOString()).toBe(zonedToUtc('2026-12-08', '08:00').toISOString());
  });
});
