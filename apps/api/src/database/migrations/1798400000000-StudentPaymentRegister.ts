import { MigrationInterface, QueryRunner } from 'typeorm';

export class StudentPaymentRegister1798400000000 implements MigrationInterface {
  async up(q: QueryRunner): Promise<void> {
    await q.query(`CREATE TABLE student_payment_register (
      student_id uuid NOT NULL REFERENCES students(id), period date NOT NULL,
      amount bigint NOT NULL CHECK (amount >= 0), paid boolean NOT NULL DEFAULT false,
      paid_at date, method varchar(40) NOT NULL DEFAULT 'Kaspi',
      updated_by uuid REFERENCES users(id), updated_at timestamptz NOT NULL DEFAULT now(),
      invoice_id uuid REFERENCES invoices(id),
      PRIMARY KEY(student_id, period), CHECK (NOT paid OR (amount > 0 AND paid_at IS NOT NULL))
    )`);
  }
  async down(q: QueryRunner): Promise<void> { await q.query('DROP TABLE student_payment_register'); }
}
