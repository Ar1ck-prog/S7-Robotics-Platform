import type { AiTask } from './ai.engine';

/**
 * Canned structured answers for the local demo (AI_DEMO=true, no key): plausible enough to try every
 * AI screen and to browser-test it. Facts are pulled out of the prompt so the answer fits the request.
 */
export function demoJson(task: AiTask, prompt: string): unknown {
  const fact = (label: string) => new RegExp(`^${label}: (.+)$`, 'm').exec(prompt)?.[1]?.trim();
  const topic = fact('Тема урока') || fact('Пожелания') || 'Робот-помощник';
  const minutes = Number(fact('Длительность урока, мин') ?? 90) || 90;
  const note = ' (демо-режим ИИ)';

  switch (task) {
    case 'lesson': {
      const parts = [10, 15, 25, 15, 15, 10];
      const total = parts.reduce((s, x) => s + x, 0);
      const scaled = parts.map((p) => Math.round((p * minutes) / total));
      scaled[scaled.length - 1] += minutes - scaled.reduce((s, x) => s + x, 0);
      const titles = ['Разминка и вопрос дня', 'Показ модели', 'Сборка по инструкции', 'Программа', 'Сделай сам', 'Пит-стоп и звёзды'];
      return {
        topic,
        goals: `Тема: ${topic}\nЦель: каждая пара собирает модель и запускает свою программу${note}\nЧему научится: находить детали, собирать по шагам, менять программу\nЦенности: работа в паре, бережность к набору`,
        plan: titles.map((title, i) => ({ title, minutes: scaled[i], description: `Этап «${title}» по теме «${topic}».` })),
        equipment: 'Наборы по одному на пару, планшеты, собранная учителем модель, наклейки-звёзды',
        parentSummary: `Сегодня дети собрали модель «${topic}» и научились управлять ею с планшета.`,
        homework: 'Найти дома предмет, который работает похоже, и рассказать о нём на следующем уроке.',
      };
    }
    case 'outline': {
      const count = Math.min(200, Math.max(1, Number(fact('Сколько уроков') ?? 8) || 8));
      const start = Number(fact('Начать с урока') ?? 1) || 1;
      const models = ['Подъёмный кран', 'Вентилятор', 'Гоночная машина', 'Робот-сортировщик', 'Шлагбаум', 'Мост', 'Робот-рука', 'Турнир модуля'];
      return {
        lessons: Array.from({ length: count }, (_, i) => ({
          number: start + i,
          topic: models[i % models.length],
          goal: `Новое умение урока ${start + i}${note}`,
        })),
      };
    }
    case 'slides':
      return {
        title: topic,
        subtitle: 'Собираем, программируем, испытываем',
        slides: [
          { kind: 'question', title: 'Вопрос дня', bullets: [`Где в жизни встречается «${topic}»?`, 'Как он работает?'] },
          { kind: 'info', title: 'Что соберём сегодня', bullets: [topic, 'Мотор и датчик', 'Своя программа'] },
          { kind: 'task', title: 'Сборка', bullets: ['Работаем в паре: сборщик и штурман', 'Через 10 минут меняемся ролями'] },
          { kind: 'task', title: 'Программа', bullets: ['Старт → мотор → ждать датчик', 'Меняем скорость и время'] },
          { kind: 'game', title: 'Игра', bullets: ['Кто быстрее запустит модель по сигналу', 'Победители получают звезду'] },
          { kind: 'task', title: 'Сделай сам', bullets: ['Придумай улучшение модели', 'Покажи его группе'] },
          { kind: 'summary', title: 'Что мы узнали', bullets: ['Как устроена модель', 'Как менять программу', `Демо-слайды${note}`] },
        ],
      };
    case 'contract':
      return {
        name: 'Договор (черновик ИИ)',
        body: `# ДОГОВОР № {{contract.number}}\n## на оказание образовательных услуг\n\nг. Актау, {{contract.date}}\n\n{{center.legal_name}} (БИН {{center.bin}}), далее «Центр», и {{parent.full_name}}, далее «Заказчик», заключили договор.\n\n## 1. Предмет\n1.1. Центр проводит занятия для ребёнка Заказчика — {{student.full_name}} — в группе «{{group.name}}» с {{contract.start}} по {{contract.end}}.\n\n## 2. Оплата\n2.1. Стоимость в месяц: {{price.final}}. Оплата до {{payment.day}} числа.\n\n## 3. Подписи\nЦентр ____________________          Заказчик ____________________`,
        notes: [`Черновик собран по шаблону${note} — с ключом Claude текст будет составлен по вашим пожеланиям.`, 'Проверьте реквизиты центра в настройках.'],
      };
    case 'review':
      return {
        summary: `Договор в целом рабочий, но есть что уточнить${note}.`,
        issues: [
          {
            severity: 'medium',
            clause: 'Оплата',
            problem: 'Не сказано, что будет при просрочке оплаты.',
            suggestion: 'Добавить: «При просрочке более 10 дней Центр вправе приостановить занятия до оплаты».',
          },
          {
            severity: 'low',
            clause: 'Персональные данные',
            problem: 'Не указан срок хранения данных.',
            suggestion: 'Указать срок: «в течение срока договора и 3 лет после».',
          },
        ],
      };
    case 'digest': {
      const name = fact('Ребёнок') ?? 'Ребёнок';
      return {
        summary: `${name} в этом месяце занимался с интересом: собирал модели и учился их программировать${note}.`,
        highlights: (fact('Темы месяца') ?? 'Сборка моделей, первые программы').split(/;\s*/).slice(0, 3),
        tips: ['Попросите рассказать, какую модель собирали и что в ней двигается.', 'Поищите дома механизмы с моторами и обсудите, как они работают.'],
      };
    }
    case 'money': {
      const outflow = fact('Ушло всего') ?? '0 ₸';
      const top = fact('Больше всего') ?? 'зарплаты';
      const open = Number(fact('Находок к проверке') ?? 0);
      return {
        headline: `За месяц ушло ${outflow}, больше всего — ${top}${note}.`,
        points: [
          open
            ? { tone: 'warning', text: `Есть ${open} мест(а), которые стоит проверить: двойные записи, переплаты или резкий рост статьи.` }
            : { tone: 'success', text: 'Явных ошибок в деньгах за месяц не найдено.' },
          { tone: 'info', text: `Крупнейшая статья расходов — ${top}. Сравните её с прошлыми месяцами в таблице ниже.` },
        ],
        advice: ['Откройте каждую находку и отметьте «Всё в порядке» или исправьте запись.', 'Добавляйте комментарий к крупным расходам — так проверка будет точнее.'],
      };
    }
    default:
      return {};
  }
}
