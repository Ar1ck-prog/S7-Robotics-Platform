import { MigrationInterface, QueryRunner } from 'typeorm';

/** Ensures the three approved network branches exist without deleting legacy rows. */
export class SeedNetworkBranches1798200000000 implements MigrationInterface {
  name = 'SeedNetworkBranches1798200000000';

  async up(q: QueryRunner): Promise<void> {
    for (const name of ['Jaisan School', 'S7 Орталық', 'Bobek']) {
      await q.query(
        `INSERT INTO branches (name, address, phone, is_active)
         SELECT $1::varchar, NULL, NULL, true
         WHERE NOT EXISTS (SELECT 1 FROM branches WHERE lower(name) = lower($1::varchar) AND deleted_at IS NULL)`,
        [name],
      );
    }
  }

  async down(): Promise<void> {
    // Seed rows are retained on rollback to avoid deleting operational data.
  }
}
