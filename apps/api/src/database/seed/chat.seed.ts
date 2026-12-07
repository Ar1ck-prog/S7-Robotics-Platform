import type { SeedContext } from './seed-context';

type Line = ['P' | 'M' | 'A', string];

const MENTOR_TALKS: Line[][] = [
  [
    ['P', 'Здравствуйте! Сын сказал, что сегодня собирали шлагбаум. Можно ли повторить дома, если у нас есть набор LEGO?'],
    ['M', 'Здравствуйте! Да, конечно. Главное — датчик расстояния, без него шлагбаум не «видит» машину. Пришлю схему в пятницу.'],
    ['P', 'Спасибо большое!'],
  ],
  [
    ['P', 'Добрый вечер. В среду дочь не сможет прийти — соревнования в школе.'],
    ['M', 'Добрый вечер! Спасибо, что предупредили. Отмечу как уважительную причину, тему пройдём вместе в начале следующего урока.'],
  ],
  [
    ['M', 'Здравствуйте! Хочу похвалить: сегодня он первым нашёл ошибку в программе и помог соседу. Очень вырос за месяц.'],
    ['P', 'Ой, как приятно! Он дома только про роботов и говорит 😊'],
    ['M', 'Так держать! Если интересно, в марте будет городской турнир — можно попробовать.'],
    ['P', 'Расскажите подробнее, пожалуйста. Сколько нужно готовиться?'],
  ],
  [
    ['P', 'Здравствуйте, подскажите, во сколько сегодня заканчивается занятие? Хочу забрать пораньше.'],
    ['M', 'Здравствуйте! В 17:30. Если нужно раньше — напишите, я отпущу.'],
  ],
];

const ADMIN_TALKS: Line[][] = [
  [
    ['P', 'Здравствуйте! Можно ли перевести ребёнка в субботнюю группу? В будни не успеваем.'],
    ['A', 'Здравствуйте! В субботней группе LEGO A есть одно место. Переведём со следующей недели, договор менять не нужно.'],
    ['P', 'Отлично, спасибо!'],
  ],
  [
    ['P', 'Добрый день, где посмотреть реквизиты для оплаты?'],
    ['A', 'Добрый день! Реквизиты и сумма — в разделе «Оплата». Можно перевести через Kaspi по номеру телефона центра.'],
  ],
];

/** A few realistic conversations; some end with an unread parent message so mentors see badges. */
export async function seedChats(ctx: SeedContext) {
  const { ds, r } = ctx;
  const pairs: { parentId: string; studentId: string; mentorId: string }[] = await ds.query(
    `SELECT DISTINCT ON (ps.parent_id) ps.parent_id AS "parentId", s.id AS "studentId", g.mentor_id AS "mentorId"
       FROM parent_students ps JOIN students s ON s.id = ps.student_id
       JOIN group_enrollments e ON e.student_id = s.id AND e.end_date IS NULL
       JOIN groups g ON g.id = e.group_id AND g.mentor_id IS NOT NULL
      ORDER BY ps.parent_id, s.birth_date`,
  );
  // the demo parent goes first so the demo account has conversations
  const demo = ctx.parents[0]?.id;
  pairs.sort((a, b) => (a.parentId === demo ? -1 : b.parentId === demo ? 1 : 0));
  const admin = ctx.admins[0];
  const now = Date.now();

  const insertThread = async (kind: 'mentor' | 'admin', p: { parentId: string; studentId: string; mentorId: string }, lines: Line[], hoursAgo: number) => {
    const [t] = await ds.query(
      `INSERT INTO chat_threads (kind, parent_id, mentor_id, student_id) VALUES ($1, $2, $3, $4) RETURNING id`,
      kind === 'mentor' ? [kind, p.parentId, p.mentorId, p.studentId] : [kind, p.parentId, null, null],
    );
    let at = now - hoursAgo * 3600_000;
    let last: { at: number; text: string; author: string } | null = null;
    for (const [who, text] of lines) {
      const author = who === 'P' ? p.parentId : who === 'M' ? p.mentorId : admin.id;
      await ds.query(`INSERT INTO messages (thread_id, author_id, text, created_at, updated_at) VALUES ($1, $2, $3, $4, $4)`, [
        t.id,
        author,
        text,
        new Date(at),
      ]);
      last = { at, text, author };
      at += r.int(4, 90) * 60_000;
    }
    await ds.query(`UPDATE chat_threads SET last_message_at = $2, last_message_preview = $3, last_author_id = $4 WHERE id = $1`, [
      t.id,
      new Date(last!.at),
      last!.text.slice(0, 160),
      last!.author,
    ]);
    const members = kind === 'mentor' ? [p.parentId, p.mentorId] : [p.parentId, ...ctx.admins.map((a) => a.id)];
    for (const u of members) {
      // the last author has read everything; the other side read it only if the thread "ended" with an answer
      const read = u === last!.author || last!.author !== p.parentId ? new Date(last!.at + 60_000) : new Date(last!.at - 3600_000);
      await ds.query(`INSERT INTO chat_participants (thread_id, user_id, last_read_at) VALUES ($1, $2, $3)`, [t.id, u, read]);
    }
  };

  for (const [i, p] of pairs.slice(0, 9).entries()) {
    await insertThread('mentor', p, MENTOR_TALKS[i % MENTOR_TALKS.length], 2 + i * 9);
  }
  for (const [i, p] of pairs.slice(0, 2).entries()) {
    await insertThread('admin', p, ADMIN_TALKS[i % ADMIN_TALKS.length], 30 + i * 20);
  }
}
