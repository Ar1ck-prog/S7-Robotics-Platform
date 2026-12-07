import type { SeedContext } from './seed-context';

const GROUP_TEXTS = [
  'Сегодня разобрали тему «{topic}». Ребята собрали модель в парах и запрограммировали её. Почти у всех всё заработало с первой-второй попытки.',
  'Тема урока — «{topic}». Сначала обсудили, где это встречается в жизни, потом собирали и испытывали модели. Группа работала очень дружно.',
  '«{topic}»: собрали модель по схеме, а затем каждый придумал своё улучшение. В конце устроили маленькую презентацию.',
  'Прошли «{topic}». Было непросто, но ребята справились и помогали друг другу. Дома можно рассказать родителям, как работает модель.',
];
const NOTES = [
  'Отлично поработал(а), собрал(а) модель первым(ой) и помогал(а) соседу.',
  'Сегодня был(а) немного рассеян(а), но к концу урока включился(ась).',
  'Задавал(а) хорошие вопросы, видно, что тема интересна.',
  'Самостоятельно нашёл(ла) ошибку в программе — молодец!',
  'Стоит повторить тему дома, есть небольшие пробелы.',
  'Предложил(а) своё улучшение модели, получилось очень круто.',
];

/** Attendance and sent feedback for every held lesson (about two months), so dashboards and the parent feed look alive. */
export async function seedClasswork(ctx: SeedContext) {
  const { ds, r } = ctx;
  const lessons: {
    id: string;
    group_id: string;
    starts_at: Date;
    ends_at: Date;
    program_number: number | null;
    date: string;
    topic: string | null;
    skill_ids: string[] | null;
    mentor_id: string;
  }[] = await ds.query(
    `SELECT l.id, l.group_id, l.starts_at, l.ends_at, l.program_number, (l.starts_at AT TIME ZONE 'Asia/Almaty')::date::text AS date,
              ml.topic, ml.skill_ids, COALESCE(l.mentor_id, g.mentor_id) AS mentor_id
         FROM lessons l JOIN groups g ON g.id = l.group_id
         LEFT JOIN methodology_lessons ml ON ml.program_id = g.program_id AND ml.number = l.program_number
        WHERE l.status = 'done' AND l.ends_at < now() AND l.starts_at > now() - interval '70 days'
        ORDER BY l.starts_at`,
  );
  const enrollments: { group_id: string; student_id: string; start_date: string; end_date: string | null }[] = await ds.query(
    `SELECT group_id, student_id, start_date::text, end_date::text FROM group_enrollments WHERE deleted_at IS NULL`,
  );
  // a few children are "often absent" so the attention list is not empty
  const truants = new Set(ctx.students.filter(() => r.chance(0.08)).map((s) => s.id));

  const att: unknown[] = [];
  const fb: unknown[] = [];
  for (const l of lessons) {
    const roster = enrollments.filter((e) => e.group_id === l.group_id && e.start_date <= l.date && (!e.end_date || e.end_date >= l.date));
    for (const e of roster) {
      const roll = r.next();
      const pAbsent = truants.has(e.student_id) ? 0.35 : 0.06;
      const status = roll < pAbsent ? 'absent' : roll < pAbsent + 0.04 ? 'excused' : roll < pAbsent + 0.08 ? 'late' : 'present';
      att.push([
        l.id,
        e.student_id,
        status,
        status === 'excused' ? r.pick(['Болеет', 'Семейные обстоятельства', 'Соревнования в школе']) : null,
        l.mentor_id,
        l.ends_at,
      ]);
      if (status !== 'absent' && status !== 'excused' && r.chance(0.3)) {
        fb.push([l.id, e.student_id, r.pick(NOTES), (l.skill_ids ?? []).slice(0, r.int(1, 2)), r.chance(0.5) ? r.int(4, 5) : null, l.mentor_id]);
      }
    }
    const topic = l.topic ?? 'Конструирование и программирование';
    fb.push([l.id, null, r.pick(GROUP_TEXTS).replace('{topic}', topic), l.skill_ids ?? [], null, l.mentor_id]);
  }

  const chunk = <T>(arr: T[], n: number) => Array.from({ length: Math.ceil(arr.length / n) }, (_, i) => arr.slice(i * n, i * n + n));
  for (const part of chunk(att as unknown[][], 500)) {
    const values = part.map((_, i) => `($${i * 6 + 1}, $${i * 6 + 2}, $${i * 6 + 3}, $${i * 6 + 4}, $${i * 6 + 5}, $${i * 6 + 6})`).join(',');
    await ds.query(`INSERT INTO attendance (lesson_id, student_id, status, comment, marked_by_id, marked_at) VALUES ${values}`, part.flat());
  }
  for (const part of chunk(fb as unknown[][], 400)) {
    const values = part.map((_, i) => `($${i * 6 + 1}, $${i * 6 + 2}, $${i * 6 + 3}, $${i * 6 + 4}::uuid[], $${i * 6 + 5}, $${i * 6 + 6})`).join(',');
    await ds.query(`INSERT INTO lesson_feedback (lesson_id, student_id, text, skill_ids, rating, author_id) VALUES ${values}`, part.flat());
  }
  // feedback sent 1–3 hours after the lesson; the most recent lesson of each group is left unsent to show the reminder
  await ds.query(`UPDATE lessons SET feedback_sent_at = ends_at + (1 + random() * 2) * interval '1 hour' WHERE id = ANY($1)`, [lessons.map((l) => l.id)]);
  await ds.query(
    `UPDATE lessons SET feedback_sent_at = NULL WHERE id IN (
       SELECT DISTINCT ON (group_id) id FROM lessons WHERE status = 'done' AND ends_at < now() ORDER BY group_id, starts_at DESC)
       AND feedback_sent_at > now() - interval '3 days'`,
  );
}
