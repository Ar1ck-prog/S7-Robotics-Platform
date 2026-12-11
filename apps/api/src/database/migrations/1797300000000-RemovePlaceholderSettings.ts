import { MigrationInterface, QueryRunner } from 'typeorm';

/** Removes shipped placeholder payment details without overwriting administrator-entered settings. */
export class RemovePlaceholderSettings1797300000000 implements MigrationInterface {
  name = 'RemovePlaceholderSettings1797300000000';

  async up(q: QueryRunner): Promise<void> {
    const legacyRequisites = {
      legalName: 'ТОО «S7 Robotics»',
      bin: '000000000000',
      bank: 'АО «Kaspi Bank»',
      iban: 'KZ00 0000 0000 0000 0000',
      kaspiPhone: '+7 700 000 00 00',
      address: 'г. Актау',
      phone: '+7 700 000 00 00',
    };
    const emptyRequisites = { legalName: '', bin: '', bank: '', iban: '', kaspiPhone: '', address: '', phone: '' };
    const legacyTemplates = [
      'Сегодня отлично поработал(а) в команде.',
      'Собрал(а) модель самостоятельно, без подсказок.',
      'Стоит повторить дома тему урока.',
      'Был(а) очень внимателен(на) и задавал(а) хорошие вопросы.',
      'Немного отвлекался(ась), но к концу урока включился(ась).',
      'Помогал(а) другим ребятам — молодец!',
    ];

    await q.query(`DELETE FROM "settings" WHERE "key" = 'chat.maxAttachmentMb'`);
    await q.query(`UPDATE "settings" SET "value" = $1::jsonb WHERE "key" = 'center.requisites' AND "value" = $2::jsonb`, [
      JSON.stringify(emptyRequisites),
      JSON.stringify(legacyRequisites),
    ]);
    await q.query(`UPDATE "settings" SET "value" = $1::jsonb WHERE "key" = 'payments.instructions' AND "value" = $2::jsonb`, [
      JSON.stringify('Реквизиты и номер для перевода уточните у администрации.'),
      JSON.stringify('Оплатить можно наличными на ресепшене или переводом Kaspi по номеру центра. В комментарии укажите ФИО ребёнка.'),
    ]);
    await q.query(`UPDATE "settings" SET "value" = '[]'::jsonb WHERE "key" = 'feedback.templates' AND "value" = $1::jsonb`, [JSON.stringify(legacyTemplates)]);
  }

  // The migration intentionally cannot restore removed placeholders: an administrator may have since entered real data.
  async down(): Promise<void> {}
}
