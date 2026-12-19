import { MigrationInterface, QueryRunner } from 'typeorm';

export class StudentTrials1798900000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`ALTER TABLE students
      ADD COLUMN trial_at timestamptz,
      ADD COLUMN trial_mentor_id uuid REFERENCES users(id),
      ADD COLUMN trial_lesson_id uuid REFERENCES lessons(id),
      ADD CONSTRAINT trial_booking CHECK (
        (trial_at IS NULL AND trial_mentor_id IS NULL) OR
        (trial_at IS NOT NULL AND trial_mentor_id IS NOT NULL AND trial_lesson_id IS NULL))`);
    await q.query('CREATE INDEX student_trial_mentor ON students(trial_mentor_id,trial_at) WHERE trial_at IS NOT NULL');
  }
  async down(q: QueryRunner) {
    await q.query('ALTER TABLE students DROP COLUMN trial_at, DROP COLUMN trial_mentor_id, DROP COLUMN trial_lesson_id');
  }
}
