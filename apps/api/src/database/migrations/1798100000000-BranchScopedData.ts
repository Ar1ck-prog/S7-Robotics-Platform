import { MigrationInterface, QueryRunner } from 'typeorm';

/** Adds nullable branch ownership to records that cannot always derive it from a group. */
export class BranchScopedData1798100000000000 implements MigrationInterface {
  name = 'BranchScopedData1798100000000';

  public async up(q: QueryRunner): Promise<void> {
    const tables = ['students', 'leads', 'contracts', 'invoices', 'payments', 'recalculations', 'payment_reminders', 'mentor_pay_schemes', 'mentor_payrolls', 'expenses', 'tasks', 'notifications'];
    for (const table of tables) {
      await q.query(`ALTER TABLE "${table}" ADD COLUMN "branch_id" uuid`);
      await q.query(`CREATE INDEX "IDX_${table}_branch_id" ON "${table}" ("branch_id")`);
      await q.query(`ALTER TABLE "${table}" ADD CONSTRAINT "FK_${table}_branch" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT`);
    }
    await q.query(`UPDATE students s SET branch_id = x.branch_id FROM (SELECT e.student_id, min(g.branch_id::text)::uuid AS branch_id FROM group_enrollments e JOIN groups g ON g.id=e.group_id WHERE e.deleted_at IS NULL AND g.deleted_at IS NULL AND e.end_date IS NULL GROUP BY e.student_id HAVING count(DISTINCT g.branch_id)=1) x WHERE s.id=x.student_id AND s.branch_id IS NULL`);
    await q.query(`UPDATE leads l SET branch_id=g.branch_id FROM lessons ls JOIN groups g ON g.id=ls.group_id WHERE l.trial_lesson_id=ls.id AND l.branch_id IS NULL`);
    await q.query(`UPDATE contracts c SET branch_id=g.branch_id FROM groups g WHERE c.group_id=g.id AND c.branch_id IS NULL`);
    await q.query(`UPDATE invoices i SET branch_id=c.branch_id FROM contracts c WHERE i.contract_id=c.id AND i.branch_id IS NULL`);
    await q.query(`UPDATE payments p SET branch_id=i.branch_id FROM invoices i WHERE p.invoice_id=i.id AND p.branch_id IS NULL`);
    await q.query(`UPDATE recalculations r SET branch_id=c.branch_id FROM contracts c WHERE r.contract_id=c.id AND r.branch_id IS NULL`);
    await q.query(`UPDATE payment_reminders r SET branch_id=i.branch_id FROM invoices i WHERE r.invoice_id=i.id AND r.branch_id IS NULL`);
    await q.query(`UPDATE tasks t SET branch_id=g.branch_id FROM groups g WHERE t.group_id=g.id AND t.branch_id IS NULL`);
  }

  public async down(): Promise<void> {
    throw new Error('BranchScopedData is additive; restore a database backup to roll back safely.');
  }
}
