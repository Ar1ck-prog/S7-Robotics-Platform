import { MigrationInterface, QueryRunner } from 'typeorm';

export class TaskEvents1798800000000 implements MigrationInterface {
  async up(q: QueryRunner) {
    await q.query(`CREATE TABLE task_events (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      title varchar(160) NOT NULL CHECK (btrim(title)<>''),
      starts_at timestamptz NOT NULL,
      created_by uuid NOT NULL REFERENCES users(id),
      closed_at timestamptz,
      recap text NOT NULL DEFAULT ''
    )`);
    await q.query('ALTER TABLE tasks ADD COLUMN event_id uuid REFERENCES task_events(id)');
    await q.query('CREATE INDEX tasks_event_idx ON tasks(event_id) WHERE event_id IS NOT NULL');
  }
  async down(q: QueryRunner) {
    await q.query('ALTER TABLE tasks DROP COLUMN event_id');
    await q.query('DROP TABLE task_events');
  }
}
