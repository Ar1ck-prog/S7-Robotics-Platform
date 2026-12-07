import type { SeedContext } from './seed-context';

const TASKS: {
  title: string;
  description?: string;
  priority: 'low' | 'normal' | 'high';
  dueDays: number | null;
  status: 'new' | 'in_progress' | 'done';
  comment?: string;
}[] = [
  {
    title: 'Проверить комплектность наборов LEGO в кабинете 2',
    description: 'Пересчитать моторы и датчики, недостающее записать в комментарий.',
    priority: 'high',
    dueDays: 1,
    status: 'new',
  },
  {
    title: 'Подготовить демонстрацию проектов к родительскому дню',
    priority: 'normal',
    dueDays: 6,
    status: 'in_progress',
    comment: 'Выбрали три модели, репетируем в субботу.',
  },
  { title: 'Позвонить родителям детей, пропустивших 2 занятия подряд', priority: 'high', dueDays: -1, status: 'new' },
  { title: 'Заполнить фидбэк за прошлую неделю', priority: 'normal', dueDays: 0, status: 'in_progress' },
  { title: 'Зарядить аккумуляторы Spike Prime', priority: 'low', dueDays: 2, status: 'done' },
  { title: 'Обновить фото группы для сайта', priority: 'low', dueDays: 10, status: 'new' },
  { title: 'Провести пробный урок для новой заявки', description: 'Мальчик, 8 лет. Родители придут к 16:00.', priority: 'high', dueDays: 3, status: 'new' },
  { title: 'Собрать список деталей для заказа', priority: 'normal', dueDays: -3, status: 'done', comment: 'Список отправил в чат администрации.' },
  { title: 'Посмотреть новые уроки программы Arduino', priority: 'normal', dueDays: 5, status: 'new' },
  { title: 'Подготовить сертификаты по итогам модуля', priority: 'normal', dueDays: 14, status: 'in_progress' },
];

/** 10 tasks for mentors in different states — one overdue, a few done, some with comments. */
export async function seedTasks(ctx: SeedContext) {
  const { ds } = ctx;
  const admin = ctx.admins[0];
  for (const [i, t] of TASKS.entries()) {
    const mentor = ctx.mentors[i % ctx.mentors.length];
    const group = ctx.groups.find((g) => g.mentorId === mentor.id) ?? null;
    const due = t.dueDays === null ? null : new Date(Date.now() + t.dueDays * 86_400_000 + (18 - new Date().getUTCHours() - 5) * 3600_000);
    const [row] = await ds.query(
      `INSERT INTO tasks (title, description, created_by_id, assignee_id, status, priority, due_at, group_id, completed_at, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, now() - interval '3 days', now()) RETURNING id`,
      [
        t.title,
        t.description ?? null,
        admin.id,
        mentor.id,
        t.status,
        t.priority,
        due,
        group?.id ?? null,
        t.status === 'done' ? new Date(Date.now() - 86_400_000) : null,
      ],
    );
    if (t.comment) await ds.query(`INSERT INTO task_comments (task_id, author_id, text) VALUES ($1, $2, $3)`, [row.id, mentor.id, t.comment]);
  }
}
