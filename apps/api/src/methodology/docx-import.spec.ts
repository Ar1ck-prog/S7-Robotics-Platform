import { cardToLesson, docxParagraphs, introText, parseLessonCards, planStage } from './docx-import';

const p = (text: string, style = '') =>
  `<w:p>${style ? `<w:pPr><w:pStyle w:val="${style}"/></w:pPr>` : ''}<w:r><w:t xml:space="preserve">${text}</w:t></w:r></w:p>`;

const XML = [
  p('Программа на 96 уроков', 'Heading2'),
  p('Уровень 1 (уроки 1–24)', 'Heading3'),
  p('1'),
  p('Урок 1. Улитка-фонарик', 'Heading3'),
  ...['Тема', 'Первый робот &amp; свет', 'Цель урока', 'Собрать модель', 'Подготовить', 'Улитку, паспорта'].map((t) => p(t)),
  p('Ход урока', 'Heading4'),
  p('0–10. Знакомство по кругу. Учитель спрашивает, какие роботы дети видели дома, на улице и в магазине.'),
  p('22–32. Игра «Найди деталь».'),
  p('62–72. Сделай сам.'),
  p('72–82. Игра «Цветная эстафета».'),
  p('Сделай сам', 'Heading4'),
  p('Достроить раковину.'),
  p('Игра', 'Heading4'),
  p('«Цветная эстафета». Кто первым поменял цвет, получает очко.'),
  p('Как привлекаем новых учеников', 'Heading4'),
  p('Видео родителям. Домашнее задание-секрет: найти дома предмет с мотором. Конец.'),
  p('Урок 2. Вентилятор', 'Heading3'),
  p('Тема'),
  p('Мощность мотора'),
  p('Работа с родителями', 'Heading1'),
  p('Не урок'),
].join('');

describe('methodology .docx import', () => {
  const cards = parseLessonCards(docxParagraphs(XML));

  it('finds lesson cards and their label/value fields, ignoring the overview', () => {
    expect(cards.map((c) => [c.number, c.title])).toEqual([
      [1, 'Улитка-фонарик'],
      [2, 'Вентилятор'],
    ]);
    expect(cards[0].fields['Тема']).toBe('Первый робот & свет');
    expect(cards[1].sections).toEqual([]);
  });

  it('turns the timed plan into stages and hangs sections on the matching stage', () => {
    const l = cardToLesson(cards[0]);
    expect(l.plan.map((s) => [s.title, s.minutes])).toEqual([
      ['Знакомство по кругу', 10],
      ['Игра «Найди деталь»', 10],
      ['Сделай сам', 10],
      ['Игра «Цветная эстафета»', 10],
    ]);
    expect(l.plan[0].description).toMatch(/^Учитель спрашивает/);
    expect(l.plan[2].description).toBe('Сделай сам: Достроить раковину.');
    expect(l.plan[3].description).toMatch(/^Игра: «Цветная эстафета»/);
    expect(l.plan[1].description).toBeUndefined();
    expect(l.goals).toContain('Тема: Первый робот & свет\nЦель: Собрать модель');
    expect(l.goals).toContain('Как привлекаем новых учеников:\nВидео родителям.');
    expect(l.equipment).toBe('Подготовить: Улитку, паспорта');
    expect(l.parentSummary).toBe('Первый робот & свет');
    expect(l.homework).toBe('найти дома предмет с мотором.');
  });

  it('reads plan lines with any dash and leaves other lines out', () => {
    expect(planStage('45-50. Пауза.')).toEqual({ title: 'Пауза', minutes: 5 });
    expect(planStage('Просто текст')).toBeNull();
  });
});

describe('methodology .docx import, Kazakh edition', () => {
  const KK = [
    p('1-деңгей. Құрастырушы (1–24 сабақтар)', 'Heading3'),
    p('1-сабақ. Шам', 'Heading3'),
    ...['Тақырып', 'Алғашқы робот', 'Сабақтың мақсаты', 'Модельді құрастыру', 'Құндылықтар', 'Ұқыптылық', 'Дайындау', 'Карточкалар', 'Нұсқаулық', 'PDF'].map((t) =>
      p(t),
    ),
    p('Сабақ барысы', 'Heading4'),
    p('0–10. Танысу.'),
    p('10–20. «Түсті эстафета» ойыны.'),
    p('20–30. Өзің жаса.'),
    p('Өзің жаса', 'Heading4'),
    p('Қабыршақ құрастыру.'),
    p('Ойын', 'Heading4'),
    p('«Түсті эстафета». Бірінші болған жұп ұпай алады.'),
    p('Жаңа оқушыларды қалай тартамыз', 'Heading4'),
    p('Ата-аналарға бейне. Үйге тапсырма: үйден мотор тап. Соңы.'),
    p('2-сабақ. Желдеткіш', 'Heading3'),
    p('Тақырып'),
    p('Мотор қуаты'),
  ].join('');
  const cards = parseLessonCards(docxParagraphs(KK));

  it('reads «N-сабақ» cards and maps the Kazakh labels', () => {
    expect(cards.map((c) => [c.number, c.lang, c.title])).toEqual([
      [1, 'kk', 'Шам'],
      [2, 'kk', 'Желдеткіш'],
    ]);
    expect(cards[0].fields['Тема']).toBe('Алғашқы робот');
    expect(cards[0].fields['Цель урока']).toBe('Модельді құрастыру');
  });

  it('keeps the lesson in Kazakh: plan, sections on their stages, labels, homework', () => {
    const l = cardToLesson(cards[0]);
    expect(l.topic).toBe('Шам');
    expect(l.plan.map((s) => [s.title, s.minutes])).toEqual([
      ['Танысу', 10],
      ['«Түсті эстафета» ойыны', 10],
      ['Өзің жаса', 10],
    ]);
    expect(l.plan[1].description).toMatch(/^Ойын: «Түсті эстафета»/);
    expect(l.plan[2].description).toBe('Өзің жаса: Қабыршақ құрастыру.');
    expect(l.goals).toContain('Тақырып: Алғашқы робот\nМақсаты: Модельді құрастыру\nҚұндылықтар: Ұқыптылық');
    expect(l.goals).toContain('Жаңа оқушыларды қалай тартамыз:\nАта-аналарға бейне.');
    expect(l.goals).not.toMatch(/Тема:|Цель:/);
    expect(l.equipment).toBe('Дайындау: Карточкалар\nНұсқаулық: PDF');
    expect(l.parentSummary).toBe('Алғашқы робот');
    expect(l.homework).toBe('үйден мотор тап.');
  });
});

describe('methodology .docx import — 4th edition Kazakh cards', () => {
  const V4 = [
    p('S7 Robotics · WeDo 2.0 · Әдістеме', 'Heading1'),
    p('Не өзгерді', 'Heading2'),
    p('Әр сабақ квизбен басталады.'),
    p('1-деңгей', 'Heading1'),
    p('26-сабақ. Белдікті машина', 'Heading3'),
    ...['Тақырып', 'Шкивтер', 'Дайындау', 'Скотч'].map((t) => p(t)),
    p('Хикая (балаларға оқып беріңіз)', 'Heading4'),
    p('Ақтаудан Жаңаөзенге дейін жарыс өтеді.'),
    p('Сабақ барысы', 'Heading4'),
    p('0–5. Жылыну: өткен сабақтың квизі. Көк және Сары командалар, 4 сұрақ, CRM-де немесе файлда.'),
    p('5–15. Хикая мен зерттеу сұрағы.'),
    p('15–50. Тәжірибе: болжамды өлшеумен тексереміз.'),
    p('50–90. Өз жобасы және миссиялар баспалдағы.'),
    p('Тәжірибе', 'Heading4'),
    p('Бір метрлік жолда өлшейміз.'),
    p('Кесте (жұпқа бір парақ):'),
    p('Шкивтер'),
    p('Уақыт, сек'),
    p('Миссиялар баспалдағы', 'Heading4'),
    p('Қола. Артқа жүргіз.'),
    p('Ата-аналарға', 'Heading4'),
    p('Жарыстың бейнесі.'),
  ].join('');
  const paras = docxParagraphs(V4);
  const l = cardToLesson(parseLessonCards(paras)[0]);

  it('puts story, experiment table and mission ladder on their stages; parents text to the parent summary', () => {
    expect(l.plan.map((s) => s.title)).toEqual(['Жылыну', 'Хикая мен зерттеу сұрағы', 'Тәжірибе: болжамды өлшеумен тексереміз', 'Өз жобасы және миссиялар баспалдағы']);
    expect(l.plan[1].description).toContain('Хикая (балаларға оқып беріңіз): Ақтаудан');
    expect(l.plan[2].description).toContain('Кесте (жұпқа бір парақ): Шкивтер | Уақыт, сек');
    expect(l.plan[3].description).toContain('Миссиялар баспалдағы: Қола. Артқа жүргіз.');
    expect(l.parentSummary).toBe('Жарыстың бейнесі.');
  });

  it('keeps the text before the first card as the course description', () => {
    expect(introText(paras)).toBe('S7 Robotics · WeDo 2.0 · Әдістеме\n\nНе өзгерді\nӘр сабақ квизбен басталады.');
  });
});
