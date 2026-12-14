import type { LessonCard } from './docx-import';

/**
 * Reads explicitly numbered lesson cards from a plain-text methodology.
 *
 * The importer deliberately ignores prose outside a card: only a line beginning
 * with «Урок N» or «Занятие N» starts a lesson. Unrecognised content inside a
 * card is retained as a named section rather than turned into inferred lessons.
 */
const LESSON_HEADER = /^(?:(?:урок|занятие)\s*(?:№\s*)?|№\s*)(\d+)\s*[. :—–-]+\s*(.+)$/i;

const FIELD_LABELS = new Set([
  'Тема',
  'Цель урока',
  'Чему научится ученик',
  'Ценности',
  'Сложность',
  'Подготовить',
  'Инструкция',
  'Видео сборки',
  'Показать детям',
]);

const SECTION_NAMES: Record<string, string> = {
  'ход урока': 'Ход урока',
  'план занятия': 'Ход урока',
  'подробный план': 'Ход урока',
  'практическое задание': 'Практическое задание',
  'практические задания': 'Практические задания',
  программирование: 'Программирование',
  эксперимент: 'Эксперимент',
  'самостоятельная работа': 'Самостоятельная работа',
  игра: 'Игра',
  игры: 'Игры',
  'задания и игры': 'Задания и игры',
  'ожидаемый результат': 'Ожидаемый результат',
  'рекомендации родителям': 'Рекомендации родителям',
  'домашнее задание': 'Домашнее задание',
  'материалы и ссылки': 'Материалы и ссылки',
  материалы: 'Материалы',
  ссылки: 'Ссылки',
};

const clean = (line: string) => line.replace(/^[\s•*\-]+/, '').trim();
const key = (line: string) => clean(line).replace(/[:—–-]\s*$/, '').trim().toLocaleLowerCase('ru-RU');

/** Pure TXT parser. It does not invent absent fields, cards, timing, or numbering. */
export function parseTxtLessonCards(text: string): LessonCard[] {
  const cards: LessonCard[] = [];
  let card: LessonCard | null = null;
  let section: { name: string; lines: string[] } | null = null;
  let pendingField: string | null = null;

  const addLine = (line: string) => {
    if (!card || !line) return;
    if (pendingField) {
      card.fields[pendingField] = [card.fields[pendingField], line].filter(Boolean).join('\n');
      return;
    }
    if (!section) {
      section = { name: 'Материалы исходного документа', lines: [] };
      card.sections.push(section);
    }
    section.lines.push(line);
  };

  for (const raw of text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n')) {
    const line = raw.trim();
    const header = LESSON_HEADER.exec(line);
    if (header) {
      card = { number: Number(header[1]), lang: 'ru', title: header[2].trim(), fields: {}, sections: [] };
      cards.push(card);
      section = null;
      pendingField = null;
      continue;
    }
    if (!card || !line) continue;

    const colon = /^([^:]{1,80}):\s*(.*)$/.exec(clean(line));
    const label = colon?.[1].trim();
    if (colon && label && FIELD_LABELS.has(label)) {
      card.fields[label] = colon[2].trim();
      pendingField = colon[2].trim() ? null : label;
      section = null;
      continue;
    }
    if (FIELD_LABELS.has(clean(line))) {
      pendingField = clean(line);
      card.fields[pendingField] ??= '';
      section = null;
      continue;
    }

    const sectionName = SECTION_NAMES[key(line)];
    if (sectionName) {
      section = { name: sectionName, lines: [] };
      card.sections.push(section);
      pendingField = null;
      continue;
    }
    if (pendingField) {
      addLine(clean(line));
      continue;
    }
    pendingField = null;
    addLine(clean(line));
  }
  return cards;
}
