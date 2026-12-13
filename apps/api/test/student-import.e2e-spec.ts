import { Branch, Course, Group, GroupEnrollment, Student } from '../src/center/center.entities';
import { importStudents, parseStudentsCsv } from '../src/center/student-import';
import { Contract, ContractStatus, Tariff } from '../src/finance/finance.entities';
import { Role, User } from '../src/users/user.entity';
import { createTestApp, createUser, TestCtx } from './helpers';

/** The centre's Google sheet «Ученик» exported as CSV → students, families, groups and contracts. Made-up data. */
const CSV = `﻿S7 Robotics — ученики,,,,,,,,
ФИО ученика,Программа,Группа,Телефон,Дата оплаты,Стоимость,Когда оплачен,Использовано,
Тест Аня,A,A1,8 (701) 000 11 22,10,17 000,,,
Тест Боря,,,+7 701 000 11 22,10,17000,,,
Тест Вова,B,B1,7 702 000 33 44,28,"21 000",Дек,,перерасчет
Тест Гоша,B,Z9,,,,,,
Тест Дима,B,Z9,7 703 000 55 66,10,,,,
Тест Ева,B,Z9,7 704 000 77 88,10,21000,,,
,,,,,,,,
`;

describe('Student sheet import (e2e)', () => {
  let ctx: TestCtx;

  beforeAll(async () => {
    ctx = await createTestApp();
  });
  afterAll(async () => {
    await ctx.app.close();
  });

  it('parses the sheet: title rows, merged program/group cells, untitled notes column', () => {
    const rows = parseStudentsCsv(CSV);
    expect(rows.map((r) => [r.fullName, r.program, r.group])).toEqual([
      ['Тест Аня', 'A', 'A1'],
      ['Тест Боря', 'A', 'A1'],
      ['Тест Вова', 'B', 'B1'],
      ['Тест Гоша', 'B', 'Z9'],
      ['Тест Дима', 'B', 'Z9'],
      ['Тест Ева', 'B', 'Z9'],
    ]);
    expect(rows[2]).toMatchObject({ paymentDay: 28, price: 21000, paidFor: 'Дек', note: 'перерасчет' });
    expect(rows[3]).toMatchObject({ paymentDay: null, price: null, phone: '' });
  });

  it('creates families, enrollments and active contracts; siblings share a parent; a second run adds nothing', async () => {
    const ds = ctx.ds;
    const branch = await ds.getRepository(Branch).save({ name: 'Филиал', address: null, phone: null, isActive: true });
    const a = await ds.getRepository(Course).save({ name: 'LEGO A · WeDo', direction: 'LEGO', level: 'A', isActive: true });
    const b = await ds.getRepository(Course).save({ name: 'LEGO B · SPIKE', direction: 'LEGO', level: 'B', isActive: true });
    await ds.getRepository(Group).save([
      { name: 'A1 · WeDo', courseId: a.id, branchId: branch.id, schedule: [] },
      { name: 'B1 · SPIKE', courseId: b.id, branchId: branch.id, schedule: [], capacity: 1 },
    ]);
    // a staff number in the sheet is never turned into a parent
    await createUser(ds, Role.MENTOR, { phone: '+77040007788' });

    const rows = parseStudentsCsv(CSV);
    const dry = await importStudents(ds, rows, { startDate: '2026-12-01', dryRun: true });
    expect(dry.students).toBe(6);
    expect(await ds.getRepository(Student).count()).toBe(0);

    const r = await importStudents(ds, rows, { startDate: '2026-12-01' });
    expect(r).toMatchObject({ students: 6, parents: 3, contracts: 3, createdGroups: ['Z9 · SPIKE'] });
    expect(r.createdTariffs.sort()).toEqual(['LEGO A · WeDo — 17 000 ₸/мес', 'LEGO B · SPIKE — 21 000 ₸/мес']);
    expect(r.warnings.join('\n')).toMatch(/Тест Гоша.*нет телефона/);
    expect(r.warnings.join('\n')).toMatch(/Тест Дима.*нет стоимости/);
    expect(r.warnings.join('\n')).toMatch(/Тест Ева.*сотрудник/);

    const family = await ds.getRepository(User).findOneByOrFail({ phone: '+77010001122' });
    expect(family).toMatchObject({ role: Role.PARENT, fullName: 'Родитель · Тест Аня, Тест Боря' });

    const vova = await ds.getRepository(Student).findOneByOrFail({ fullName: 'Тест Вова' });
    const contract = await ds.getRepository(Contract).findOneByOrFail({ studentId: vova.id });
    expect(contract).toMatchObject({ status: ContractStatus.ACTIVE, paymentDay: 28, startDate: '2026-12-01', notes: 'Из таблицы: перерасчет; «Когда оплачен» в таблице: Дек (не подтверждение оплаты)' });
    // «Когда оплачен» never becomes a payment
    expect(Number((await ds.query(`SELECT count(*) AS n FROM payments`))[0].n)).toBe(0);
    expect((await ds.getRepository(Tariff).findOneByOrFail({ id: contract.tariffId })).price).toBe(2_100_000);
    // invoices are not issued by the import
    expect(Number((await ds.query(`SELECT count(*) AS n FROM invoices`))[0].n)).toBe(0);

    const b1 = await ds.getRepository(Group).findOneByOrFail({ name: 'B1 · SPIKE' });
    expect(r.capacityRaised).toEqual([]);
    expect(b1.capacity).toBe(1);
    expect(await ds.getRepository(GroupEnrollment).count({ where: { groupId: b1.id } })).toBe(1);

    const again = await importStudents(ds, rows, { startDate: '2026-12-01' });
    expect(again).toMatchObject({ students: 0, parents: 0, contracts: 0 });
    expect(again.skipped).toHaveLength(6);
    // siblings are marked in the review, phones are masked
    expect(r.planned.find((p) => p.fullName === 'Тест Аня')).toMatchObject({ sharedParent: true, phone: '•••• 1122', contract: true });
  });

  it('refuses a real run without a real start date and never invents one', async () => {
    await expect(importStudents(ctx.ds, parseStudentsCsv(CSV))).rejects.toThrow(/дату начала/);
  });

  it('does not create a second card when the same child of the same parent appears in another group', async () => {
    const moved = `ФИО ученика,Программа,Группа,Телефон,Дата оплаты,Стоимость\nТест Аня,A,A2,8 (701) 000 11 22,10,17000\n`;
    const r = await importStudents(ctx.ds, parseStudentsCsv(moved), { startDate: '2026-12-01' });
    expect(r.students).toBe(0);
    expect(r.skipped.join()).toMatch(/Тест Аня — уже есть у этого родителя/);
  });

  it('a one-letter program never matches a course by a letter inside its name', async () => {
    const r = await importStudents(ctx.ds, parseStudentsCsv(`ФИО ученика,Программа,Группа\nТест Зоя,O,O1\n`), { startDate: '2026-12-01', dryRun: true });
    expect(r.warnings.join()).toMatch(/нет курса «O»/);
  });

  it('reports an over-full group without touching its capacity, raises it only when asked', async () => {
    const extra = `ФИО ученика,Программа,Группа,Телефон\nТест Жора,B,B1,7 705 000 99 00\n`;
    const r = await importStudents(ctx.ds, parseStudentsCsv(extra), { startDate: '2026-12-01' });
    expect(r.capacityRaised).toEqual([]);
    expect(r.overCapacity.join()).toMatch(/B1 · SPIKE: 2 детей при вместимости 1/);
    const more = `ФИО ученика,Программа,Группа,Телефон\nТест Зина,B,B1,7 706 000 99 00\n`;
    const r2 = await importStudents(ctx.ds, parseStudentsCsv(more), { startDate: '2026-12-01', raiseCapacity: true });
    expect(r2.capacityRaised).toEqual(['B1 · SPIKE: 1 → 3']);
  });
});
