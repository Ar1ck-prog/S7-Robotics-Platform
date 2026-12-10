import { z } from 'zod';
import { unknownPlaceholders } from '../finance/contract-pdf';
import { fitPlan } from './ai-studio.service';
import { demoJson } from './ai.demo';
import { DemoAiEngine } from './ai.engine';
import { SlidesSchema } from './ai.schemas';
import { renderSlidesPdf } from './slides-pdf';

describe('AI studio helpers', () => {
  it('fitPlan makes the stages add up to the lesson length exactly', () => {
    const plan = fitPlan(
      [
        { title: 'Разминка', minutes: 10 },
        { title: 'Сборка', minutes: 50 },
        { title: 'Игра', minutes: 20 },
        { title: '', minutes: 5 },
      ],
      90,
    );
    expect(plan.map((s) => s.title)).toEqual(['Разминка', 'Сборка', 'Игра']);
    expect(plan.reduce((s, x) => s + x.minutes, 0)).toBe(90);
    expect(
      fitPlan(
        [
          { title: 'A', minutes: 45 },
          { title: 'B', minutes: 45 },
        ],
        90,
      ),
    ).toEqual([
      { title: 'A', minutes: 45 },
      { title: 'B', minutes: 45 },
    ]);
    expect(fitPlan([], 90)).toEqual([]);
  });

  it('unknown contract placeholders are found once each', () => {
    expect(unknownPlaceholders('{{contract.number}} {{ student.iin }} {{student.iin}} {{price.final}}')).toEqual(['student.iin']);
  });

  it('renders a slide deck to a PDF with one page per slide plus the title page', async () => {
    const deck = SlidesSchema.parse(demoJson('slides', 'Тема урока: Вентилятор'));
    const pdf = await renderSlidesPdf(deck, { centerName: 'S7 Robotics', course: 'LEGO A · WeDo', lessonNumber: 2 });
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    const pages = (pdf.toString('latin1').match(/\/Type \/Page\b/g) ?? []).length;
    expect(pages).toBe(deck.slides.length + 1);
  });

  it('demo assistant picks tools by the question and shows what they found', async () => {
    const engine = new DemoAiEngine();
    const ran: string[] = [];
    const tool = (name: string) => ({
      name,
      description: name,
      input: z.object({}).passthrough(),
      run: async () => {
        ran.push(name);
        return `данные ${name}`;
      },
    });
    const r = await engine.agent({
      system: '',
      messages: [{ role: 'user', content: 'Кто должен за этот месяц и что на складе?' }],
      tools: ['get_groups', 'get_debts', 'get_inventory'].map(tool),
    });
    expect(ran).toEqual(['get_debts', 'get_inventory']);
    expect(r.text).toContain('данные get_debts');
    expect(r.toolsUsed).toEqual(['get_debts', 'get_inventory']);
    // a tool the gate did not offer is never picked
    ran.length = 0;
    await engine.agent({ system: '', messages: [{ role: 'user', content: 'Кто должен?' }], tools: ['get_groups'].map(tool) });
    expect(ran).toEqual([]);
  });
});
