import type { PlanStage } from './methodology.entities';

/**
 * Reads lesson cards out of a methodology .docx (the S7 «Методика с нуля» layout):
 *
 *   [Heading3] Урок 1. Улитка-фонарик
 *   Тема / <text> / Сложность / <text> / Цель урока / <text> / …      ← label, value pairs
 *   [Heading4] Ход урока        «0–10. Знакомство по кругу. …» per line → timed plan
 *   [Heading4] Программа | Сделай сам | Игра | …                       ← free sections
 *
 * Pure functions: the caller unzips word/document.xml. The text itself never goes into the repository.
 */

export interface DocxParagraph {
  /** paragraph style id, e.g. "Heading3"; '' for body text */
  style: string;
  text: string;
}

export interface LessonCard {
  number: number;
  title: string;
  fields: Record<string, string>;
  sections: { name: string; lines: string[] }[];
}

export interface ImportedLesson {
  number: number;
  topic: string;
  goals: string | null;
  plan: PlanStage[];
  equipment: string | null;
  parentSummary: string | null;
  homework: string | null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e: string) =>
    e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1))) : ENTITIES[e.toLowerCase()],
  );

/** Splits word/document.xml into paragraphs (tables come out one cell paragraph at a time). */
export function docxParagraphs(xml: string): DocxParagraph[] {
  const out: DocxParagraph[] = [];
  for (const chunk of xml.split('</w:p>')) {
    const style = /<w:pStyle w:val="([^"]+)"/.exec(chunk)?.[1] ?? '';
    let text = '';
    for (const m of chunk.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:br\/>/g)) {
      if (m[1] !== undefined) text += decode(m[1]);
      else text += m[0] === '<w:br/>' ? '\n' : ' ';
    }
    text = text.replace(/[ \t ]+/g, ' ').trim();
    if (text) out.push({ style, text });
  }
  return out;
}

const headingLevel = (style: string) => {
  const m = /^(?:Heading|heading|Заголовок)\s?(\d)$/.exec(style);
  return m ? Number(m[1]) : 0;
};

/** Lesson cards in document order; a card ends at the next heading of level 1–3. */
export function parseLessonCards(paras: DocxParagraph[]): LessonCard[] {
  const cards: LessonCard[] = [];
  let card: LessonCard | null = null;
  let head: string[] = [];
  const close = () => {
    if (!card) return;
    for (let i = 0; i + 1 < head.length; i += 2) card.fields[head[i]] = head[i + 1];
    cards.push(card);
    card = null;
    head = [];
  };
  for (const p of paras) {
    const level = headingLevel(p.style);
    if (level >= 1 && level <= 3) {
      close();
      const m = level === 3 ? /^Урок\s+(\d+)\.\s*(.+)$/.exec(p.text) : null;
      if (m) card = { number: Number(m[1]), title: m[2].trim(), fields: {}, sections: [] };
      continue;
    }
    if (!card) continue;
    if (level >= 4) card.sections.push({ name: p.text, lines: [] });
    else if (card.sections.length) card.sections[card.sections.length - 1].lines.push(p.text);
    else head.push(p.text);
  }
  close();
  return cards;
}

/** «0–10. Знакомство по кругу. Учитель спрашивает…» → { title: 'Знакомство по кругу', minutes: 10, description: 'Учитель…' } */
export function planStage(line: string): PlanStage | null {
  const m = /^(\d+)\s*[–—-]\s*(\d+)\.\s*(.+)$/s.exec(line);
  if (!m) return null;
  const minutes = Math.max(0, Number(m[2]) - Number(m[1]));
  const text = m[3].trim();
  const cut = text.indexOf('. ');
  if (text.length > 70 && cut > 0 && cut < 90) return { title: text.slice(0, cut), minutes, description: text.slice(cut + 2).trim() };
  return { title: text.replace(/\.$/, ''), minutes };
}

const join = (lines: string[]) => lines.join('\n').trim();

/** Which plan stage a free section belongs to (its text is shown under that stage). */
function stageFor(plan: PlanStage[], section: string, text: string): number {
  const has = (re: RegExp) => plan.findIndex((s) => re.test(`${s.title} ${s.description ?? ''}`));
  if (section === 'Игра') {
    const name = /«([^»]+)»/.exec(text)?.[1];
    const byName = name ? plan.findIndex((s) => `${s.title} ${s.description ?? ''}`.includes(name)) : -1;
    return byName >= 0 ? byName : has(/\bИгра\b/i);
  }
  if (section === 'Сделай сам') return has(/Сделай сам/i);
  if (section === 'Программа') return has(/программ/i);
  return -1;
}

export function cardToLesson(card: LessonCard): ImportedLesson {
  const f = card.fields;
  const planSection = card.sections.find((s) => s.name === 'Ход урока');
  const plan = (planSection?.lines ?? []).map(planStage).filter((s): s is PlanStage => !!s);

  const extras: string[] = [];
  let homework: string | null = null;
  for (const s of card.sections) {
    if (s === planSection) continue;
    const text = join(s.lines);
    if (!text) continue;
    // «Домашнее задание: …» or «Домашнее задание-секрет: …» — the first sentence after the colon/dash
    const hw = /Домашнее задание(?:-[^\s:]+)?\s*[:—–]\s*([^]*?\.)(?:\s|$)/.exec(text);
    if (hw && !homework) homework = hw[1].trim();
    const at = stageFor(plan, s.name, text);
    if (at >= 0) {
      const st = plan[at];
      st.description = [st.description, `${s.name}: ${text}`].filter(Boolean).join('\n\n');
    } else extras.push(`${s.name}:\n${text}`);
  }

  const line = (label: string, key: string) => (f[key] ? `${label}: ${f[key]}` : null);
  const goals = [
    [line('Тема', 'Тема'), line('Цель', 'Цель урока'), line('Чему научится', 'Чему научится ученик'), line('Ценности', 'Ценности'), line('Сложность', 'Сложность')]
      .filter(Boolean)
      .join('\n'),
    ...extras,
  ]
    .filter(Boolean)
    .join('\n\n');
  const equipment = [line('Подготовить', 'Подготовить'), line('Инструкция', 'Инструкция'), line('Видео сборки', 'Видео сборки'), line('Показать детям', 'Показать детям')]
    .filter(Boolean)
    .join('\n');

  return {
    number: card.number,
    topic: card.title.slice(0, 200),
    goals: goals || null,
    plan,
    equipment: equipment || null,
    parentSummary: f['Тема'] ?? null,
    homework,
  };
}
