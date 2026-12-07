/**
 * Three interface languages: Русский (source), Қазақша, English.
 *
 * The Russian text itself is the key: `tr('Сохранить')`, `tr('Центр за {0}', month)`. A missing translation
 * falls back to Russian, so nothing ever shows a raw key. Dictionaries live in src/locales/{kk,en}.json and are
 * loaded before the app modules run (see main.tsx), so module-level labels are translated too.
 * Changing the language reloads the page — simpler and safer than re-rendering every cached label.
 * `npm run i18n:check` lists strings without a translation.
 */

export type Lang = 'ru' | 'kk' | 'en';
export const LANGS: { code: Lang; label: string; short: string }[] = [
  { code: 'ru', label: 'Русский', short: 'RU' },
  { code: 'kk', label: 'Қазақша', short: 'KZ' },
  { code: 'en', label: 'English', short: 'EN' },
];

const KEY = 's7.lang';
const isLang = (v: unknown): v is Lang => v === 'ru' || v === 'kk' || v === 'en';

function initialLang(): Lang {
  const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(KEY) : null;
  if (isLang(saved)) return saved;
  const nav = typeof navigator !== 'undefined' ? navigator.language.slice(0, 2) : 'ru';
  return nav === 'kk' ? 'kk' : nav === 'en' ? 'en' : 'ru';
}

let lang: Lang = initialLang();
let dict: Record<string, string> = {};

export const getLang = () => lang;
/** BCP-47 locale for Intl and date-fns */
export const intlLocale = () => (lang === 'kk' ? 'kk-KZ' : lang === 'en' ? 'en-GB' : 'ru-RU');
/**
 * Locale for numbers and dates via Intl. Browsers ship almost no Kazakh data (Chrome prints «2026 M12», «872,802»),
 * and Kazakh conventions match Russian ones (1 250 000,5; dd.mm.yyyy), so Kazakh borrows ru-RU here.
 */
export const numberLocale = () => (lang === 'en' ? 'en-GB' : 'ru-RU');
/** Month names in the nominative case, for «Желтоқсан 2026». */
export const KK_MONTHS = ['қаңтар', 'ақпан', 'наурыз', 'сәуір', 'мамыр', 'маусым', 'шілде', 'тамыз', 'қыркүйек', 'қазан', 'қараша', 'желтоқсан'];

/** Loads the dictionary of the current language. Called once, before the app is imported. */
export async function initI18n() {
  document.documentElement.lang = lang;
  if (lang === 'kk') dict = (await import('../locales/kk.json')).default;
  else if (lang === 'en') dict = (await import('../locales/en.json')).default;
}

/** Remember the language and reload; the caller may first save it to the profile. */
export function setLang(next: Lang, reload = true) {
  localStorage.setItem(KEY, next);
  if (reload && next !== lang) window.location.reload();
}

/** The user picked a language on this device (rather than it being guessed from the browser). */
export const hasChosenLang = () => isLang(localStorage.getItem(KEY));

/** Adopt the language saved in the user's profile (another device may have changed it). */
export function syncLang(fromProfile: string | null | undefined) {
  if (isLang(fromProfile) && fromProfile !== lang && !hasChosenLang()) setLang(fromProfile);
}

/** Translate a Russian UI string; `{0}`, `{1}`… are replaced by the arguments. */
export function tr(ru: string, ...args: unknown[]): string {
  // an empty translation is valid (a Russian ending that English or Kazakh does not need)
  const s = lang === 'ru' ? ru : (dict[ru] ?? ru);
  return args.length ? s.replace(/\{(\d+)\}/g, (m, i) => (Number(i) < args.length ? String(args[Number(i)] ?? '') : m)) : s;
}

/**
 * Russian plural forms [1, 2–4, 5+] → the right one for the current language.
 * English: singular for 1, else the 5+ form; Kazakh nouns do not change after numbers, so the first form.
 */
export function pluralForm(n: number, forms: [string, string, string]) {
  const [one, few, many] = forms.map((f) => tr(f));
  if (lang === 'kk') return one;
  if (lang === 'en') return Math.abs(n) === 1 ? one : many;
  const n10 = Math.abs(n) % 10;
  const n100 = Math.abs(n) % 100;
  if (n10 === 1 && n100 !== 11) return one;
  if (n10 >= 2 && n10 <= 4 && (n100 < 10 || n100 >= 20)) return few;
  return many;
}
