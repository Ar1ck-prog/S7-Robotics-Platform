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
    expect(contract).toMatchObject({ status: ContractStatus.ACTIVE, paymentDay: 28, startDate: '2026-12-01', notes: 'Из таблицы: перерасчет; оплачено: Дек' });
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
  });

  it('raises a group capacity when the sheet has more children than places', async () => {
    const extra = `ФИО ученика,Программа,Группа,Телефон\nТест Жора,B,B1,7 705 000 99 00\n`;
    const r = await importStudents(ctx.ds, parseStudentsCsv(extra));
    expect(r.capacityRaised).toEqual(['B1 · SPIKE: 1 → 2']);
  });
});
