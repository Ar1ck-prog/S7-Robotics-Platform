import { formatPhone, normalizePhone } from './phone';

describe('normalizePhone', () => {
  it.each([
    ['8 701 123 45 67', '+77011234567'],
    ['+7 (701) 123-45-67', '+77011234567'],
    ['7011234567', '+77011234567'],
    ['77011234567', '+77011234567'],
  ])('%s → %s', (input, out) => expect(normalizePhone(input)).toBe(out));

  it.each(['', '123', '+1 555 123 4567', null])('rejects %p', (input) => expect(normalizePhone(input as string)).toBeNull());

  it('formats', () => expect(formatPhone('+77011234567')).toBe('+7 701 123 45 67'));
});
