/**
 * Normalizes Kazakhstan phone numbers to +7XXXXXXXXXX.
 * Accepts "8 701 123 45 67", "+7 (701) 123-45-67", "7011234567".
 * Returns null when the input cannot be a valid number.
 */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  let digits = input.replace(/\D/g, '');
  if (digits.length === 10) digits = '7' + digits;
  if (digits.length === 11 && digits.startsWith('8')) digits = '7' + digits.slice(1);
  if (digits.length !== 11 || !digits.startsWith('7')) return null;
  return '+' + digits;
}

export function formatPhone(p: string): string {
  const d = p.replace(/\D/g, '');
  if (d.length !== 11) return p;
  return `+${d[0]} ${d.slice(1, 4)} ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9, 11)}`;
}

/**
 * Accounts created before the person's real number is known get +7 000 000 …: such a number is never a login,
 * and the invitation asks the person to enter their own.
 */
export const PLACEHOLDER_PHONE_PREFIX = '+7000000';
export const isPlaceholderPhone = (p: string | null | undefined) => !!p && p.startsWith(PLACEHOLDER_PHONE_PREFIX);
