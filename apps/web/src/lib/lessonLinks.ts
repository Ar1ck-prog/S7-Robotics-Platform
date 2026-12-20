/** A web link written into a methodology text, with the words in front of it as its caption. */
export interface LessonLink {
  url: string;
  title: string;
  youtube: boolean;
}

const URL_RE = /https?:\/\/[^\s)]+/g;
const YOUTUBE_RE = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?|shorts\/|embed\/|live\/)|youtu\.be\/)/;

export const isYoutube = (url: string) => YOUTUBE_RE.test(url);

/**
 * Links of a lesson card's «Оборудование» text: «Құрастыру бейнесі: Alarm, сборка и программа (https://youtu.be/…)»
 * → { title: 'Alarm, сборка и программа', url }. PDF files are left out: they are uploaded as lesson materials.
 */
export function lessonLinks(text: string | null | undefined): LessonLink[] {
  if (!text) return [];
  const out: LessonLink[] = [];
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    let from = 0;
    for (const m of line.matchAll(URL_RE)) {
      const url = m[0].replace(/[.,;]+$/, '');
      const before = line.slice(from, m.index);
      from = (m.index ?? 0) + m[0].length;
      if (/\.pdf(?:$|[?#])/i.test(url) || seen.has(url)) continue;
      seen.add(url);
      const title = before
        .replace(/^[^:]{1,30}:\s+/, '') // the line's label, «Құрастыру бейнесі: »
        .replace(/^[\s,;)]+|[\s,;(]+$/g, '')
        .replace(/,?\s*PDF$/i, '')
        .slice(0, 120);
      out.push({ url, title: title || new URL(url).hostname.replace(/^www\./, ''), youtube: isYoutube(url) });
    }
  }
  return out;
}
