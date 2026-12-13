import { minimizeModelHistory } from './ai-data-chat.service';

describe('minimizeModelHistory', () => {
  it('removes contact identifiers before a model sees chat history', () => {
    const result = minimizeModelHistory('Позвоните +7 (701) 123-45-67 или напишите parent@example.kz, ИИН 123456789012');
    expect(result).toContain('[номер]');
    expect(result).toContain('[email]');
    expect(result).not.toContain('123-45-67');
    expect(result).not.toContain('parent@example.kz');
    expect(result).not.toContain('123456789012');
  });
});
