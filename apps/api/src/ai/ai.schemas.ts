import { z } from 'zod';

/**
 * Shapes of the structured answers. Numeric limits are checked after the call (structured outputs
 * support only a subset of JSON Schema), so the schemas stay plain.
 */

export const LessonDraftSchema = z.object({
  topic: z.string().describe('Короткое название урока: модель или тема, 2–6 слов'),
  goals: z.string().describe('Строки «Тема: …», «Цель: …», «Чему научится: …», «Ценности: …» — каждая с новой строки'),
  plan: z
    .array(
      z.object({
        title: z.string().describe('Этап, 2–6 слов'),
        minutes: z.number().int().describe('Длительность этапа в минутах'),
        description: z.string().describe('Что делает учитель и дети, 1–3 предложения'),
      }),
    )
    .describe('6–10 этапов; сумма минут равна длительности урока'),
  equipment: z.string().describe('Что подготовить учителю: модели, наборы, карточки, видео'),
  parentSummary: z.string().describe('1–2 предложения для родителей: что дети узнали и сделали'),
  homework: z.string().describe('Небольшое задание домой или пустая строка'),
});
export type LessonDraft = z.infer<typeof LessonDraftSchema>;

export const OutlineSchema = z.object({
  lessons: z
    .array(
      z.object({
        number: z.number().int(),
        topic: z.string().describe('Модель или тема урока, 2–6 слов'),
        goal: z.string().describe('Одно новое умение этого урока, одно предложение'),
      }),
    )
    .describe('Ровно столько уроков, сколько просили, номера по порядку'),
});
export type Outline = z.infer<typeof OutlineSchema>;

export const SlidesSchema = z.object({
  title: z.string().describe('Название урока для титульного слайда'),
  subtitle: z.string().describe('Одна строка под названием: что сегодня сделаем'),
  slides: z
    .array(
      z.object({
        kind: z.enum(['info', 'question', 'task', 'game', 'summary']),
        title: z.string().describe('Заголовок слайда, до 6 слов'),
        bullets: z.array(z.string()).describe('2–5 коротких пунктов, крупно читается с экрана'),
      }),
    )
    .describe('7–12 слайдов в порядке урока'),
});
export type Slides = z.infer<typeof SlidesSchema>;

export const ContractTemplateSchema = z.object({
  name: z.string().describe('Название шаблона, 2–6 слов'),
  body: z.string().describe('Текст договора: «# » — заголовок по центру, «## » — раздел, пустая строка между абзацами'),
  notes: z.array(z.string()).describe('Что проверить юристу или директору перед использованием, 1–5 пунктов'),
});
export type ContractTemplateDraft = z.infer<typeof ContractTemplateSchema>;

export const ContractReviewSchema = z.object({
  summary: z.string().describe('Общий вывод в 1–2 предложениях'),
  issues: z.array(
    z.object({
      severity: z.enum(['high', 'medium', 'low']),
      clause: z.string().describe('Пункт или раздел договора'),
      problem: z.string(),
      suggestion: z.string().describe('Как исправить: конкретная формулировка'),
    }),
  ),
});
export type ContractReview = z.infer<typeof ContractReviewSchema>;

export const DigestSchema = z.object({
  summary: z.string().describe('3–5 тёплых предложений: как прошёл месяц у ребёнка'),
  highlights: z.array(z.string()).describe('2–4 конкретных достижения или темы месяца'),
  tips: z.array(z.string()).describe('2–3 идеи, чем заняться дома, связанные с темами месяца'),
});
export type Digest = z.infer<typeof DigestSchema>;

export const MoneySummarySchema = z.object({
  headline: z.string().describe('Одна фраза: куда в этом месяце ушли деньги и всё ли в порядке'),
  points: z
    .array(
      z.object({
        tone: z.enum(['danger', 'warning', 'info', 'success']),
        text: z.string().describe('Одно-два предложения с цифрами из запроса'),
      }),
    )
    .describe('2–5 пунктов, самое важное первым'),
  advice: z.array(z.string()).describe('1–3 конкретных шага: что проверить или где сэкономить'),
});
export type MoneySummary = z.infer<typeof MoneySummarySchema>;
