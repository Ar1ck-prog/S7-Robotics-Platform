import { MigrationInterface, QueryRunner } from 'typeorm';

export class LessonScreen1796612486985 implements MigrationInterface {
  name = 'LessonScreen1796612486985';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "methodology_lessons" ADD "is_hidden" boolean NOT NULL DEFAULT false`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "methodology_lessons" DROP COLUMN "is_hidden"`);
  }
}
