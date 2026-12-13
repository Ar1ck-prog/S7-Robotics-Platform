import { cardToLesson } from './docx-import';
import { parseTxtLessonCards } from './txt-import';

describe('methodology .txt import', () => {
  it('imports only explicitly numbered cards and preserves unstructured content', () => {
    const cards = parseTxtLessonCards(`Общая программа, не являющаяся уроком

Занятие 1. Знакомство с Arduino
Тема: Электроника
Цель урока
Собрать первую схему
План занятия:
0–10. Знакомство.
10–30. Практика.
Практические задания:
Собрать светодиод.

Урок №2: Датчик света
Материалы:
Arduino, датчик, провода.`);

    expect(cards.map((card) => [card.number, card.title])).toEqual([
      [1, 'Знакомство с Arduino'],
      [2, 'Датчик света'],
    ]);
    expect(cards[0].fields).toEqual({ Тема: 'Электроника', 'Цель урока': 'Собрать первую схему' });
    expect(cardToLesson(cards[0]).plan.map((stage) => [stage.title, stage.minutes])).toEqual([
      ['Знакомство', 10],
      ['Практика', 20],
    ]);
    expect(cardToLesson(cards[0]).goals).toContain('Практические задания:\nСобрать светодиод.');
    expect(cardToLesson(cards[1]).goals).toContain('Материалы:\nArduino, датчик, провода.');
  });
});
