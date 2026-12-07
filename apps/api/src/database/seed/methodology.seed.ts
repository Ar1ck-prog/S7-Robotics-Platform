import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { jpegsToPdf } from '../../common/pdf';
import { Material, MaterialKind, MaterialStatus, MethodologyLesson, Program, Skill } from '../../methodology/methodology.entities';
import { StorageService } from '../../storage/storage.service';
import type { SeedContext } from './seed-context';

const LEGO_TOPICS = [
  'Знакомство с конструктором',
  'Простые механизмы: рычаг',
  'Зубчатая передача',
  'Ременная передача',
  'Мотор и вентилятор',
  'Датчик наклона',
  'Датчик расстояния',
  'Алгоритмы: последовательность',
  'Циклы в программе',
  'Умный шлагбаум',
  'Карусель с мотором',
  'Робот-уборщик',
  'Проект «Мой город»',
  'Червячная передача',
  'Подъёмный кран',
  'Ветряная мельница',
  'Шагающий робот',
  'Условия: если — то',
  'Датчик цвета',
  'Сортировщик деталей',
  'Гоночная машина',
  'Мини-соревнования',
  'Проект «Помощник дома»',
  'Защита проектов',
  'Колесо обозрения',
  'Робот-художник',
  'Дистанционное управление',
  'Робот-лягушка',
  'Мост и прочность',
  'Механическая рука',
  'Итоговый проект',
  'Фестиваль роботов',
];
const ARDUINO_TOPICS = [
  'Что такое Arduino',
  'Светодиод и резистор',
  'Мигалка: первая программа',
  'Кнопка и цифровой вход',
  'Светофор',
  'Пьезопищалка и мелодии',
  'Потенциометр и аналоговый вход',
  'ШИМ: плавный свет',
  'Фоторезистор: ночник',
  'Датчик температуры',
  'Ультразвуковой дальномер',
  'Сервопривод',
  'Парктроник',
  'Монитор порта и отладка',
  'Массивы и бегущий огонь',
  'RGB-светодиод',
  'Матрица 8×8',
  'Функции в коде',
  'ЖК-дисплей',
  'Метеостанция',
  'Мотор и драйвер',
  'Машинка на Arduino',
  'Bluetooth-управление',
  'Робот по линии',
  'Проектная неделя 1',
  'Проектная неделя 2',
  'Умная теплица',
  'Сигнализация',
  'Игра «Саймон»',
  'Подготовка к защите',
  'Защита проектов',
  'Итоговый хакатон',
];

const esc = (s: string) => s.replace(/[<>&]/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' })[c]!);

/** A 16:9 demo slide rendered from SVG. */
async function slide(opts: { program: string; number: number; topic: string; idx: number; total: number; color: string; heading: string; bullets: string[] }) {
  const W = 1600;
  const H = 900;
  const bullets = opts.bullets
    .map(
      (b, i) =>
        `<g transform="translate(140 ${430 + i * 78})"><circle cx="0" cy="-12" r="9" fill="${opts.color}"/><text x="32" y="0" font-size="38" fill="#0F172A">${esc(b)}</text></g>`,
    )
    .join('');
  const cover = opts.idx === 1;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="DejaVu Sans, Arial, sans-serif">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#47B1EE"/><stop offset="1" stop-color="${opts.color}"/></linearGradient></defs>
  <rect width="${W}" height="${H}" fill="${cover ? 'url(#g)' : '#F8FAFC'}"/>
  ${cover ? '' : `<rect width="${W}" height="14" fill="url(#g)"/>`}
  <text x="120" y="${cover ? 300 : 150}" font-size="30" font-weight="700" fill="${cover ? '#E0F2FE' : opts.color}">${esc(opts.program.toUpperCase())} · УРОК ${opts.number}</text>
  <text x="120" y="${cover ? 420 : 260}" font-size="${cover ? 84 : 64}" font-weight="800" fill="${cover ? '#FFFFFF' : '#0F172A'}">${esc(cover ? opts.topic : opts.heading)}</text>
  ${cover ? `<text x="120" y="510" font-size="36" fill="#E0F2FE">Методика для ментора · S7 Robotics</text>` : bullets}
  <text x="${W - 120}" y="${H - 60}" text-anchor="end" font-size="26" fill="${cover ? '#E0F2FE' : '#64748B'}">${opts.idx} / ${opts.total}</text>
</svg>`;
  const png = await sharp(Buffer.from(svg)).png().toBuffer();
  return { webp: await sharp(png).webp({ quality: 85 }).toBuffer(), jpeg: await sharp(png).jpeg({ quality: 80 }).toBuffer(), width: W, height: H };
}

/** Two programs (LEGO, Arduino) × 32 lessons with plans, skills and a ready-to-view demo presentation per lesson. */
export async function seedMethodology(ctx: SeedContext) {
  const storage = new StorageService();
  await storage.ensureBucket(5);
  const skillNames: [string, string][] = [
    ['Конструирование', 'LEGO'],
    ['Механика', 'LEGO'],
    ['Алгоритмическое мышление', 'Общее'],
    ['Программирование', 'Общее'],
    ['Работа в команде', 'Общее'],
    ['Презентация проекта', 'Общее'],
    ['Электроника', 'Электроника'],
    ['Пайка и схемы', 'Электроника'],
    ['Датчики', 'Общее'],
    ['Инженерное мышление', 'Общее'],
  ];
  const skills = await ctx.ds.getRepository(Skill).save(skillNames.map(([name, direction]) => ({ name, direction })));
  const sk = (names: string[]) => skills.filter((s) => names.includes(s.name)).map((s) => s.id);

  const defs = [
    {
      name: 'LEGO — базовый год',
      course: ctx.courses.find((c) => c.name === 'LEGO A')!,
      topics: LEGO_TOPICS,
      color: '#1E9BE6',
      skills: ['Конструирование', 'Механика', 'Алгоритмическое мышление', 'Работа в команде'],
    },
    {
      name: 'Arduino — первый год',
      course: ctx.courses.find((c) => c.name === 'Arduino')!,
      topics: ARDUINO_TOPICS,
      color: '#F59E0B',
      skills: ['Электроника', 'Программирование', 'Датчики', 'Инженерное мышление'],
    },
  ];

  for (const def of defs) {
    const program = await ctx.ds
      .getRepository(Program)
      .save({ name: def.name, courseId: def.course.id, description: `Программа курса ${def.course.name}: ${def.topics.length} уроков.`, isActive: true });
    await ctx.ds.query(`UPDATE courses SET default_program_id = $1 WHERE id = $2`, [program.id, def.course.id]);
    for (const [i, topic] of def.topics.entries()) {
      const number = i + 1;
      const lesson = await ctx.ds.getRepository(MethodologyLesson).save({
        programId: program.id,
        number,
        topic,
        goals: `Разобраться в теме «${topic}», собрать и запрограммировать модель, объяснить принцип работы своими словами.`,
        skillIds: sk(def.skills.slice(0, 2 + (i % 3))),
        plan: [
          { title: 'Разминка и повторение', minutes: 10, description: 'Вспоминаем прошлый урок, короткий вопрос-ответ.' },
          { title: 'Новая тема', minutes: 15, description: `Объясняем «${topic}» на примерах из жизни.` },
          { title: 'Сборка модели', minutes: 30, description: 'Работа в парах по инструкции, ментор помогает.' },
          { title: 'Программирование и испытания', minutes: 25, description: 'Пишем программу, проверяем, улучшаем.' },
          { title: 'Рефлексия', minutes: 10, description: 'Каждый рассказывает, что получилось и что было сложно.' },
        ],
        equipment:
          def.course.name === 'Arduino' ? 'Arduino Uno, макетная плата, провода, набор датчиков, ноутбук' : 'Набор LEGO Education, планшет или ноутбук',
        parentSummary: `Сегодня тема — «${topic}». Ребята собрали модель, запрограммировали её и разобрали, как она работает.`,
        homework: number % 4 === 0 ? 'Нарисовать схему своей модели и подписать основные детали.' : null,
      });

      // demo presentation: 4 slides → pages for the viewer + a PDF "original" for admins
      const id = randomUUID();
      const base = `methodology/${program.id}/${lesson.id}/${id}`;
      const slides = [];
      const headings = ['Цели урока', 'Как это работает', 'Задание'];
      for (let s = 1; s <= 4; s++) {
        slides.push(
          await slide({
            program: def.name,
            number,
            topic,
            idx: s,
            total: 4,
            color: def.color,
            heading: headings[s - 2] ?? '',
            bullets:
              s === 2
                ? ['Понять принцип работы', 'Собрать модель по схеме', 'Запрограммировать поведение']
                : s === 3
                  ? ['Покажите детям пример', 'Спросите: где это в жизни?', 'Нарисуйте схему на доске']
                  : ['Соберите модель в паре', 'Измените программу', 'Покажите результат группе'],
          }),
        );
      }
      for (const [s, sl] of slides.entries()) await storage.put(`${base}/out/p/${s + 1}.webp`, sl.webp, 'image/webp');
      const pdf = jpegsToPdf(slides.map((sl) => ({ jpeg: sl.jpeg, width: sl.width, height: sl.height })));
      await storage.put(`${base}/original.pdf`, pdf, 'application/pdf');
      await ctx.ds.getRepository(Material).insert({
        id,
        lessonId: lesson.id,
        title: `Презентация: ${topic}`,
        kind: MaterialKind.DOCUMENT,
        originalName: `${String(number).padStart(2, '0')} ${topic}.pdf`,
        originalKey: `${base}/original.pdf`,
        mimeType: 'application/pdf',
        size: pdf.length,
        status: MaterialStatus.READY,
        pages: slides.length,
        outputPrefix: `${base}/out`,
        uploadedById: ctx.admins[0].id,
      });
    }
    // groups of this course follow the program
    for (const g of ctx.groups.filter(
      (x) => x.courseId === def.course.id || (def.course.name === 'LEGO A' && ctx.courses.find((c) => c.id === x.courseId)?.name === 'LEGO B'),
    )) {
      await ctx.ds.query(`UPDATE groups SET program_id = $1 WHERE id = $2`, [program.id, g.id]);
    }
  }
}
