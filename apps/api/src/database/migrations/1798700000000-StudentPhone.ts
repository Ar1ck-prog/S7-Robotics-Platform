import { MigrationInterface, QueryRunner } from 'typeorm';

export class StudentPhone1798700000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query('ALTER TABLE students ADD COLUMN phone varchar(16)');
  }
  async down(q: QueryRunner) {
    await q.query('ALTER TABLE students DROP COLUMN phone');
  }
}
