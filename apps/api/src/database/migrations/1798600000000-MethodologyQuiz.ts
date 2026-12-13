import { MigrationInterface, QueryRunner } from 'typeorm';

/** Квиз урока методики: вопросы на казахском и русском, ментор запускает их с классом. */
export class MethodologyQuiz1798600000000 implements MigrationInterface {
  name = 'MethodologyQuiz1798600000000';

  public async up(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "methodology_lessons" ADD COLUMN IF NOT EXISTS "quiz" jsonb NOT NULL DEFAULT '[]'`);
  }

  public async down(q: QueryRunner): Promise<void> {
    await q.query(`ALTER TABLE "methodology_lessons" DROP COLUMN IF EXISTS "quiz"`);
  }
}
