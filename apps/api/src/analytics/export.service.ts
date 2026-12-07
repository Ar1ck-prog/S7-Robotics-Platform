import { BadRequestException, Injectable } from '@nestjs/common';
import ExcelJS from 'exceljs';
import { DataSource } from 'typeorm';
import { monthBounds } from '../finance/money';

export const EXPORT_TYPES = ['invoices', 'payments', 'debtors', 'students', 'attendance', 'payroll', 'expenses'] as const;
export type ExportType = (typeof EXPORT_TYPES)[number];

type Col = { header: string; key: string; width?: number; money?: boolean; date?: boolean };

const TITLES: Record<ExportType, string> = {
  invoices: 'Начисления',
  payments: 'Оплаты',
  debtors: 'Должники',
  students: 'Ученики',
  attendance: 'Посещаемость',
  payroll: 'Зарплаты',
  expenses: 'Расходы',
};

const STATUS_RU: Record<string, string> = {
  unpaid: 'К оплате',
  partial: 'Частично',
  paid: 'Оплачено',
  overdue: 'Просрочено',
  cancelled: 'Отменено',
  present: 'Был',
  late: 'Опоздал',
  absent: 'Не был',
  excused: 'Уважительная',
  draft: 'Черновик',
  approved: 'Утверждено',
  active: 'Учится',
  trial: 'Пробный',
  paused: 'Пауза',
  left: 'Ушёл',
};

/** Excel / CSV exports for the admin (spec 5.6). Money in tenge, dates as dates. */
@Injectable()
export class ExportService {
  constructor(private readonly ds: DataSource) {}

  private async data(type: ExportType, period: string): Promise<{ cols: Col[]; rows: Record<string, unknown>[] }> {
    const { from, to } = monthBounds(period);
    switch (type) {
      case 'invoices':
        return {
          cols: [
            { header: 'Договор', key: 'number', width: 16 },
            { header: 'Ребёнок', key: 'student', width: 26 },
            { header: 'Родитель', key: 'parent', width: 26 },
            { header: 'Телефон', key: 'phone', width: 16 },
            { header: 'Тариф', key: 'tariff', width: 30 },
            { header: 'Начислено, ₸', key: 'amount', money: true },
            { header: 'Оплачено, ₸', key: 'paid', money: true },
            { header: 'Долг, ₸', key: 'debt', money: true },
            { header: 'Срок', key: 'due', date: true },
            { header: 'Статус', key: 'status', width: 14 },
          ],
          rows: await this.ds.query(
            `SELECT c.number, s.full_name AS student, p.full_name AS parent, p.phone, i.breakdown->>'tariffName' AS tariff,
                    i.amount::float8 AS amount, i.paid_amount::float8 AS paid, (i.amount - i.paid_amount)::float8 AS debt, i.due_date::text AS due, i.status
               FROM invoices i JOIN contracts c ON c.id = i.contract_id JOIN students s ON s.id = i.student_id JOIN users p ON p.id = i.parent_id
              WHERE i.deleted_at IS NULL AND i.period = $1 ORDER BY s.full_name`,
            [period],
          ),
        };
      case 'payments':
        return {
          cols: [
            { header: 'Дата', key: 'date', date: true },
            { header: 'Родитель', key: 'parent', width: 26 },
            { header: 'Ребёнок', key: 'student', width: 26 },
            { header: 'За месяц', key: 'period', date: true },
            { header: 'Сумма, ₸', key: 'amount', money: true },
            { header: 'Способ', key: 'method', width: 16 },
            { header: 'Комментарий', key: 'comment', width: 30 },
            { header: 'Внёс', key: 'by', width: 22 },
          ],
          rows: await this.ds.query(
            `SELECT pm.paid_at::text AS date, p.full_name AS parent, s.full_name AS student, i.period::text AS period, pm.amount::float8 AS amount,
                    pm.method, pm.comment, u.full_name AS by
               FROM payments pm JOIN invoices i ON i.id = pm.invoice_id JOIN users p ON p.id = pm.parent_id JOIN students s ON s.id = i.student_id
               LEFT JOIN users u ON u.id = pm.created_by_id
              WHERE pm.deleted_at IS NULL AND pm.paid_at BETWEEN $1 AND $2 ORDER BY pm.paid_at`,
            [from, to],
          ),
        };
      case 'debtors':
        return {
          cols: [
            { header: 'Родитель', key: 'parent', width: 26 },
            { header: 'Телефон', key: 'phone', width: 16 },
            { header: 'Дети', key: 'children', width: 34 },
            { header: 'Долг, ₸', key: 'debt', money: true },
            { header: 'Просрочено, ₸', key: 'overdue', money: true },
            { header: 'Самый ранний срок', key: 'since', date: true },
          ],
          rows: await this.ds.query(
            `SELECT p.full_name AS parent, p.phone, string_agg(DISTINCT s.full_name, ', ') AS children,
                    sum(i.amount - i.paid_amount)::float8 AS debt,
                    COALESCE(sum(i.amount - i.paid_amount) FILTER (WHERE i.status = 'overdue'), 0)::float8 AS overdue, min(i.due_date)::text AS since
               FROM invoices i JOIN users p ON p.id = i.parent_id JOIN students s ON s.id = i.student_id
              WHERE i.deleted_at IS NULL AND i.status IN ('unpaid','partial','overdue')
              GROUP BY p.id, p.full_name, p.phone ORDER BY debt DESC`,
          ),
        };
      case 'students':
        return {
          cols: [
            { header: 'Ребёнок', key: 'student', width: 26 },
            { header: 'Дата рождения', key: 'birth', date: true },
            { header: 'Статус', key: 'status', width: 12 },
            { header: 'Группа', key: 'grp', width: 28 },
            { header: 'Ментор', key: 'mentor', width: 22 },
            { header: 'Родители', key: 'parents', width: 34 },
            { header: 'Телефоны', key: 'phones', width: 30 },
            { header: 'Школа', key: 'school', width: 22 },
          ],
          rows: await this.ds.query(
            `SELECT s.full_name AS student, s.birth_date::text AS birth, s.status,
                    (SELECT string_agg(g.name, ', ') FROM group_enrollments e JOIN groups g ON g.id = e.group_id WHERE e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL) AS grp,
                    (SELECT string_agg(DISTINCT u.full_name, ', ') FROM group_enrollments e JOIN groups g ON g.id = e.group_id JOIN users u ON u.id = g.mentor_id WHERE e.student_id = s.id AND e.end_date IS NULL AND e.deleted_at IS NULL) AS mentor,
                    (SELECT string_agg(u.full_name, ', ') FROM parent_students ps JOIN users u ON u.id = ps.parent_id WHERE ps.student_id = s.id AND ps.deleted_at IS NULL) AS parents,
                    (SELECT string_agg(u.phone, ', ') FROM parent_students ps JOIN users u ON u.id = ps.parent_id WHERE ps.student_id = s.id AND ps.deleted_at IS NULL) AS phones,
                    s.school
               FROM students s WHERE s.deleted_at IS NULL ORDER BY s.full_name`,
          ),
        };
      case 'attendance':
        return {
          cols: [
            { header: 'Дата', key: 'date', date: true },
            { header: 'Время', key: 'time', width: 8 },
            { header: 'Группа', key: 'grp', width: 28 },
            { header: 'Ребёнок', key: 'student', width: 26 },
            { header: 'Отметка', key: 'status', width: 14 },
            { header: 'Комментарий', key: 'comment', width: 30 },
          ],
          rows: await this.ds.query(
            `SELECT (l.starts_at AT TIME ZONE 'Asia/Almaty')::date::text AS date, to_char(l.starts_at AT TIME ZONE 'Asia/Almaty', 'HH24:MI') AS time,
                    g.name AS grp, s.full_name AS student, a.status, a.comment
               FROM attendance a JOIN lessons l ON l.id = a.lesson_id JOIN groups g ON g.id = l.group_id JOIN students s ON s.id = a.student_id
              WHERE l.deleted_at IS NULL AND (l.starts_at AT TIME ZONE 'Asia/Almaty')::date BETWEEN $1 AND $2
              ORDER BY l.starts_at, g.name, s.full_name`,
            [from, to],
          ),
        };
      case 'payroll':
        return {
          cols: [
            { header: 'Ментор', key: 'mentor', width: 26 },
            { header: 'Занятий', key: 'lessons', width: 10 },
            { header: 'Посещений', key: 'students', width: 11 },
            { header: 'Расчёт', key: 'formula', width: 34 },
            { header: 'По схеме, ₸', key: 'base', money: true },
            { header: 'Премия, ₸', key: 'bonus', money: true },
            { header: 'Удержание, ₸', key: 'deduction', money: true },
            { header: 'Итого, ₸', key: 'total', money: true },
            { header: 'Статус', key: 'status', width: 13 },
          ],
          rows: await this.ds.query(
            `SELECT u.full_name AS mentor, p.lessons, p.students, p.breakdown->>'formula' AS formula, p.base::float8 AS base, p.bonus::float8 AS bonus,
                    p.deduction::float8 AS deduction, p.total::float8 AS total, p.status
               FROM mentor_payrolls p JOIN users u ON u.id = p.mentor_id WHERE p.deleted_at IS NULL AND p.period = $1 ORDER BY u.full_name`,
            [period],
          ),
        };
      case 'expenses':
        return {
          cols: [
            { header: 'Дата', key: 'date', date: true },
            { header: 'Категория', key: 'category', width: 22 },
            { header: 'Сумма, ₸', key: 'amount', money: true },
            { header: 'Комментарий', key: 'comment', width: 34 },
          ],
          rows: await this.ds.query(
            `SELECT date::text AS date, category, amount::float8 AS amount, comment FROM expenses WHERE deleted_at IS NULL AND date BETWEEN $1 AND $2 ORDER BY date`,
            [from, to],
          ),
        };
    }
  }

  async build(type: ExportType, period: string, format: 'xlsx' | 'csv') {
    if (!EXPORT_TYPES.includes(type)) throw new BadRequestException('Неизвестный отчёт');
    const { cols, rows } = await this.data(type, period);
    const value = (c: Col, r: Record<string, unknown>) => {
      const v = r[c.key];
      if (v === null || v === undefined) return '';
      if (c.money) return Number(v) / 100;
      if (c.key === 'status') return STATUS_RU[String(v)] ?? v;
      return v;
    };
    const ym = period.slice(0, 7);
    const filename = `${TITLES[type]}${['students', 'debtors'].includes(type) ? '' : ` ${ym}`}.${format}`;

    if (format === 'csv') {
      const esc = (v: unknown) => {
        const s = String(v);
        return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
      };
      // ; and a BOM so Excel with a Russian locale opens it correctly
      const lines = [
        cols.map((c) => esc(c.header)).join(';'),
        ...rows.map((r) => cols.map((c) => esc(c.money ? String(value(c, r)).replace('.', ',') : value(c, r))).join(';')),
      ];
      return { buffer: Buffer.from(`﻿${lines.join('\r\n')}`, 'utf8'), filename, contentType: 'text/csv; charset=utf-8' };
    }

    const wb = new ExcelJS.Workbook();
    wb.creator = 'S7 Robotics';
    const ws = wb.addWorksheet(TITLES[type], { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = cols.map((c) => ({ header: c.header, key: c.key, width: c.width ?? (c.money ? 15 : c.date ? 12 : 14) }));
    for (const r of rows) {
      ws.addRow(
        Object.fromEntries(
          cols.map((c) => {
            const v = value(c, r);
            return [c.key, c.date && v ? new Date(`${String(v).slice(0, 10)}T00:00:00Z`) : v];
          }),
        ),
      );
    }
    cols.forEach((c, i) => {
      const col = ws.getColumn(i + 1);
      if (c.money) col.numFmt = '# ##0.00';
      if (c.date) col.numFmt = 'dd.mm.yyyy';
    });
    const header = ws.getRow(1);
    header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1E9BE6' } };
    header.alignment = { vertical: 'middle' };
    header.height = 22;
    const moneyCols = cols.map((c, i) => (c.money ? i + 1 : 0)).filter(Boolean);
    if (rows.length && moneyCols.length) {
      const total = ws.addRow({ [cols[0].key]: 'Итого' });
      total.font = { bold: true };
      for (const i of moneyCols) total.getCell(i).value = { formula: `SUM(${ws.getColumn(i).letter}2:${ws.getColumn(i).letter}${rows.length + 1})` };
    }
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: cols.length } };
    const buffer = Buffer.from(await wb.xlsx.writeBuffer());
    return { buffer, filename, contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' };
  }
}
