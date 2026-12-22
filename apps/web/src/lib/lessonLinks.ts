/** A web link written into a methodology text, with the words in front of it as its caption. */
export interface LessonLink {
  url: string;
  title: string;
  youtube: boolean;
  /** From the «Нұсқаулық» line: what the children build from. `backup` = the official LEGO file for when the main one does not open. */
  instruction?: 'main' | 'backup';
}

const URL_RE = /https?:\/\/[^\s)]+/g;
const YOUTUBE_RE = /^https?:\/\/(?:(?:www|m|music)\.)?(?:youtube\.com\/(?:watch\?|shorts\/|embed\/|live\/)|youtu\.be\/)/;

const PDF_RE = /\.pdf(?:$|[?#])/i;
const INSTRUCTION_RE = /^(?:Нұсқаулық|Инструкция):/;

export const isYoutube = (url: string) => YOUTUBE_RE.test(url);

/**
 * Links of a lesson card's «Оборудование» text: «Құрастыру бейнесі: Alarm, сборка и программа (https://youtu.be/…)»
 * → { title: 'Alarm, сборка и программа', url }.
 * The «Нұсқаулық» line gives the building instructions, PDF included; they come first. Other PDF files are left out:
 * they are uploaded as lesson materials.
 */
export function lessonLinks(text: string | null | undefined): LessonLink[] {
  if (!text) return [];
  const out: LessonLink[] = [];
  const seen = new Set<string>();
  for (const line of text.split('\n')) {
    const isInstruction = INSTRUCTION_RE.test(line);
    let backup = false;
    let from = 0;
    for (const m of line.matchAll(URL_RE)) {
      const url = m[0].replace(/[.,;]+$/, '');
      const before = line.slice(from, m.index);
      from = (m.index ?? 0) + m[0].length;
      backup ||= isInstruction && /қосалқы|запасн/i.test(before);
      if ((!isInstruction && PDF_RE.test(url)) || seen.has(url)) continue;
      seen.add(url);
      if (isInstruction) {
        // «…: Alarm Device, 71 бет: » → «Alarm Device, 71 бет»
        const name = before.replace(/[\s:]+$/, '').replace(/^.*:\s+/, '').replace(/^[\s.,;)]+/, '').slice(0, 120);
        out.push({ url, title: name || 'Нұсқаулық', youtube: isYoutube(url), instruction: backup ? 'backup' : 'main' });
        continue;
      }
      const title = before
        .replace(/^[^:]{1,30}:\s+/, '') // the line's label, «Құрастыру бейнесі: »
        .replace(/^[\s,;)]+|[\s,;(]+$/g, '')
        .replace(/,?\s*PDF$/i, '')
        .slice(0, 120);
      out.push({ url, title: title || new URL(url).hostname.replace(/^www\./, ''), youtube: isYoutube(url) });
    }
  }
  const rank = (x: LessonLink) => (x.instruction === 'main' ? 0 : x.instruction === 'backup' ? 1 : 2);
  return out.sort((a, b) => rank(a) - rank(b));
}

/** Tablets show links in an Android WebView, which cannot draw a PDF by itself: PDFs go through Google's viewer. */
export const tabletUrl = (url: string) =>
  PDF_RE.test(url) ? `https://docs.google.com/gview?embedded=1&url=${encodeURIComponent(url)}` : url;

/** «Инструкция LEGO · Alarm Device (71 стр.)», «Запасная · Motion», «Alarm Device.pdf», «Alarm Device, 71 бет» → the bare model name, «alarm device». */
const modelName = (title: string) =>
  title
    .toLowerCase()
    .replace(/\.pdf$/, '')
    .replace(/^(?:инструкция(?: lego)?|запасная)\s*·\s*/, '')
    .replace(/\s*\(\d+ стр\.\)$/, '')
    .replace(/,.*$/, '') // «, 71 бет», «MILO Arm 1, қозғалыс датчигі»
    .replace(/\s*\(кейін\)$/, '')
    .replace(/^[\d\s.–-]+/, '')
    .replace(/^еңкею датчигі бар cody$/, 'cody tilt sensor')
    .trim();

/** An uploaded lesson material with this instruction, if there is one. */
export const uploadedAs = <M extends { title: string }>(x: LessonLink, materials: M[]): M | undefined =>
  x.instruction ? materials.find((m) => modelName(m.title) === modelName(x.title)) : undefined;

/** The same instruction is already uploaded as a lesson material, so the link would show it twice. */
export const isUploaded = (x: LessonLink, materialTitles: string[]) => !!uploadedAs(x, materialTitles.map((title) => ({ title })));

/** «Alarm Device, 71 бет» → the name and the number of pages, for a button. */
export function splitPages(title: string): { name: string; pages: number | null } {
  const m = title.match(/^(.*?),?\s*(\d+)\s*бет$/);
  return m?.[1] ? { name: m[1], pages: Number(m[2]) } : { name: title, pages: null };
}
