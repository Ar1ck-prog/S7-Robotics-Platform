import type { PlanStage } from './methodology.entities';

/**
 * Reads lesson cards out of a methodology .docx (the S7 «Методика с нуля» layout):
 *
 *   [Heading3] Урок 1. Улитка-фонарик
 *   Тема / <text> / Сложность / <text> / Цель урока / <text> / …      ← label, value pairs
 *   [Heading4] Ход урока        «0–10. Знакомство по кругу. …» per line → timed plan
 *   [Heading4] Программа | Сделай сам | Игра | …                       ← free sections
 *
 * The Kazakh edition («Әдістеме») has the same layout: «1-сабақ. Ұлу-шам», Тақырып / Күрделілігі / …,
 * «Сабақ барысы». Its labels are mapped onto the Russian keys below; the lesson text keeps its own language.
 *
 * Pure functions: the caller unzips word/document.xml. The text itself never goes into the repository.
 */

export interface DocxParagraph {
  /** paragraph style id, e.g. "Heading3"; '' for body text */
  style: string;
  text: string;
}

export type CardLang = 'ru' | 'kk';

export interface LessonCard {
  number: number;
  /** language of the card; fields are keyed by the Russian label either way */
  lang: CardLang;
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

/** Kazakh field labels → the Russian keys the rest of the import uses. */
const KK_FIELDS: Record<string, string> = {
  Тақырып: 'Тема',
  Күрделілігі: 'Сложность',
  'Сабақтың мақсаты': 'Цель урока',
  'Оқушы не үйренеді': 'Чему научится ученик',
  Құндылықтар: 'Ценности',
  Нұсқаулық: 'Инструкция',
  'Құрастыру бейнесі': 'Видео сборки',
  'Балаларға көрсету': 'Показать детям',
  Дайындау: 'Подготовить',
};

/** Kazakh section headings that the import treats specially → their Russian names. */
const KK_SECTIONS: Record<string, string> = {
  'Сабақ барысы': 'Ход урока',
  Бағдарлама: 'Программа',
  'Өзің жаса': 'Сделай сам',
  Ойын: 'Игра',
  // 4th edition cards: story → research → experiment → own project → mission ladder
  'Хикая (балаларға оқып беріңіз)': 'История',
  Хикая: 'История',
  'Зерттеу сұрағы': 'История',
  'Басты сұрақ': 'История',
  Тәжірибе: 'Опыт',
  Сынақ: 'Опыт',
  'Өз жобасы': 'Сделай сам',
  Жұмыс: 'Сделай сам',
  'Миссиялар баспалдағы': 'Миссии',
  'Ата-аналарға': 'Родителям',
};

const sectionKey = (card: LessonCard, name: string) => (card.lang === 'kk' ? (KK_SECTIONS[name] ?? name) : name);

/** «Урок 1. Улитка» / «Занятие 1. …» / «1-сабақ. Ұлу-шам» */
const LESSON_HEADING = /^(?:(?:Урок|Занятие)\s+(\d+)|(\d+)-сабақ)\.\s*(.+)$/;

/** Lesson cards in document order; a card ends at the next heading of level 1–3. */
export function parseLessonCards(paras: DocxParagraph[]): LessonCard[] {
  const cards: LessonCard[] = [];
  let card: LessonCard | null = null;
  let head: string[] = [];
  const close = () => {
    if (!card) return;
    for (let i = 0; i + 1 < head.length; i += 2) {
      const label = card.lang === 'kk' ? (KK_FIELDS[head[i]] ?? head[i]) : head[i];
      card.fields[label] = head[i + 1];
    }
    cards.push(card);
    card = null;
    head = [];
  };
  for (const p of paras) {
    const level = headingLevel(p.style);
    if (level >= 1 && level <= 3) {
      close();
      const m = level === 3 ? LESSON_HEADING.exec(p.text) : null;
      if (m) card = { number: Number(m[1] ?? m[2]), lang: m[2] ? 'kk' : 'ru', title: m[3].trim(), fields: {}, sections: [] };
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
  // «Сергіту: «Белдік»: …» / «Тәжірибе: …» — a short label before a colon is the stage title
  const label = /^([^:.«»]{2,30}):\s+(.+)$/s.exec(text);
  if (text.length > 70 && label) return { title: label[1].trim(), minutes, description: label[2].trim() };
  const cut = text.indexOf('. ');
  if (text.length > 70 && cut > 0 && cut < 90) return { title: text.slice(0, cut), minutes, description: text.slice(cut + 2).trim() };
  return { title: text.replace(/\.$/, ''), minutes };
}

const join = (lines: string[]) => lines.join('\n').trim();

/** A table inside a section comes out one cell per line; «Кесте (…):» + its header cells → one «a | b | c» line. */
function joinTable(lines: string[]) {
  const at = lines.findIndex((l) => /^(?:Кесте|Таблица)(?:\s|:).*:$/u.test(l));
  if (at < 0 || at === lines.length - 1) return join(lines);
  return join([...lines.slice(0, at), `${lines[at]} ${lines.slice(at + 1).join(' | ')}`]);
}

/** Text before the first lesson card (how the course works, tips for teachers) — headings kept as lines. */
export function introText(paras: DocxParagraph[]): string {
  const out: string[] = [];
  for (const p of paras) {
    const level = headingLevel(p.style);
    if (level === 3 && LESSON_HEADING.test(p.text)) break;
    if (level === 1 && out.length) break; // the first level/part heading after the intro
    out.push(level ? `\n${p.text}` : p.text);
  }
  return out.join('\n').trim();
}

/** Which plan stage a free section belongs to (its text is shown under that stage). */
function stageFor(plan: PlanStage[], section: string, text: string, lang: CardLang): number {
  const has = (re: RegExp) => plan.findIndex((s) => re.test(`${s.title} ${s.description ?? ''}`));
  if (section === 'Игра') {
    const name = /«([^»]+)»/.exec(text)?.[1];
    const byName = name ? plan.findIndex((s) => `${s.title} ${s.description ?? ''}`.includes(name)) : -1;
    return byName >= 0 ? byName : has(lang === 'kk' ? /ойын/iu : /(?<![а-яё])игра(?![а-яё])/iu);
  }
  if (section === 'Сделай сам') return has(lang === 'kk' ? /Өзің жаса|Өз жобасы|Жұмыс/iu : /Сделай сам/i);
  if (section === 'История') return has(/Хикая|История/iu);
  if (section === 'Опыт') return has(/Тәжірибе|Сынақ|Опыт|Испытан/iu);
  if (section === 'Миссии') return has(/баспалдағ|Миссии/iu);
  if (section === 'Программа') return has(lang === 'kk' ? /бағдарлам/iu : /программ/i);
  return -1;
}

/** Labels for the text the mentor reads, in the card's own language. */
const LABELS: Record<CardLang, Record<string, string>> = {
  ru: {
    Тема: 'Тема',
    'Цель урока': 'Цель',
    'Чему научится ученик': 'Чему научится',
    Ценности: 'Ценности',
    Сложность: 'Сложность',
    Подготовить: 'Подготовить',
    Инструкция: 'Инструкция',
    'Видео сборки': 'Видео сборки',
    'Показать детям': 'Показать детям',
  },
  kk: {
    Тема: 'Тақырып',
    'Цель урока': 'Мақсаты',
    'Чему научится ученик': 'Оқушы не үйренеді',
    Ценности: 'Құндылықтар',
    Сложность: 'Күрделілігі',
    Подготовить: 'Дайындау',
    Инструкция: 'Нұсқаулық',
    'Видео сборки': 'Құрастыру бейнесі',
    'Показать детям': 'Балаларға көрсету',
  },
};

/** «Домашнее задание(-секрет): …», «Үйге тапсырма: …», «Үй тапсырмасы: …» — the first sentence after the colon/dash */
const HOMEWORK = /(?:Домашнее задание(?:-[^\s:]+)?|Үйге тапсырма|[Үү]й тапсырмасы)\s*[:—–]\s*([^]*?\.)(?:\s|$)/;

export function cardToLesson(card: LessonCard): ImportedLesson {
  const f = card.fields;
  const planSection = card.sections.find((s) => sectionKey(card, s.name) === 'Ход урока');
  const plan = (planSection?.lines ?? []).map(planStage).filter((s): s is PlanStage => !!s);

  const extras: string[] = [];
  let homework: string | null = null;
  let parents: string | null = null;
  for (const s of card.sections) {
    if (s === planSection) continue;
    const text = joinTable(s.lines);
    if (sectionKey(card, s.name) === 'Родителям') {
      parents = text || null;
      continue;
    }
    if (!text) continue;
    const hw = HOMEWORK.exec(text);
    if (hw && !homework) homework = hw[1].trim();
    const at = stageFor(plan, sectionKey(card, s.name), text, card.lang);
    if (at >= 0) {
      const st = plan[at];
      st.description = [st.description, `${s.name}: ${text}`].filter(Boolean).join('\n\n');
    } else extras.push(`${s.name}:\n${text}`);
  }

  const line = (key: string) => (f[key] ? `${LABELS[card.lang][key]}: ${f[key]}` : null);
  const goals = [
    [line('Тема'), line('Цель урока'), line('Чему научится ученик'), line('Ценности'), line('Сложность')]
      .filter(Boolean)
      .join('\n'),
    ...extras,
  ]
    .filter(Boolean)
    .join('\n\n');
  const equipment = [line('Подготовить'), line('Инструкция'), line('Видео сборки'), line('Показать детям')]
    .filter(Boolean)
    .join('\n');

  return {
    number: card.number,
    topic: card.title.slice(0, 200),
    goals: goals || null,
    plan,
    equipment: equipment || null,
    parentSummary: parents ?? f['Тема'] ?? null,
    homework,
  };
}
