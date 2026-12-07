# S7 Robotics — платформа центра

Внутренняя CRM центра робототехники S7 Robotics. Три роли:

- **Администратор**: ученики и семьи, группы и расписание, менторы, заявки, методика, договоры, начисления и оплаты, зарплаты, расходы, дашборд, отчёты.
- **Ментор**: свои занятия на сегодня, отметка посещаемости с телефона, фидбэк родителям, методика урока (открывается за 12 часов до занятия), задачи, чат, своя зарплата.
- **Родитель**: расписание и посещаемость ребёнка, фидбэк ментора, договоры, счета и оплаты, чат с центром.

Учеников-аккаунтов нет. Онлайн-оплаты нет: оплату отмечает администратор.

## Быстрый старт (разработка)

Нужны Node.js 22+ и Docker.

```bash
cp .env.example .env            # для локальной разработки хватает значений по умолчанию
npm install
npm run dev:infra               # Postgres, Redis, MinIO в Docker
npm run db:migrate
npm run db:seed                 # демо-данные: 37 учеников, 6 групп, 3 месяца денег
npm run dev:api                 # http://localhost:3000/api, Swagger: /api/docs
npm run dev:web                 # http://localhost:5173
npm run dev:worker              # очереди: конвертация материалов методики, доставка уведомлений
```

Пересоздать демо-базу с нуля: `npm --workspace apps/api run db:reset`.

### Демо-аккаунты

Пароль у всех `Demo123!`.

| Роль | Телефон |
|---|---|
| Администратор | +7 701 000 00 01 |
| Ментор | +7 702 000 00 01 … 04 |
| Родитель | +7 703 000 00 01 … |

## Вход и регистрация

- Аккаунты создаёт администратор. Родитель получает **ссылку-приглашение**, сам задаёт пароль и попадает в кабинет уже привязанным к ребёнку. Так же приглашаются менторы и другие админы (не больше 7 админов).
- Вход по телефону или email **с паролем** работает всегда.
- Вход **по одноразовому коду**: через Telegram-бота (бесплатно) или по SMS (Mobizon / SMSC.kz). Без настроенного провайдера в production кнопка кода скрыта, в разработке код пишется в лог API.
- Сессия: короткий access-токен + refresh в httpOnly-cookie с ротацией; повторное использование старого refresh отзывает всю цепочку.

## Деплой

### Вариант 1. Свой сервер (всё в Docker)

```bash
cp .env.example .env
# обязательно: APP_URL, CORS_ORIGINS, JWT_ACCESS_SECRET, POSTGRES_PASSWORD,
# STORAGE_SECRET_KEY, BOOTSTRAP_ADMIN_PHONE / BOOTSTRAP_ADMIN_PASSWORD
docker compose up --build -d
```

Поднимутся Postgres, Redis, MinIO, API (миграции применяются при старте), worker, web (статическая сборка в nginx) и общий nginx на порту `HTTP_PORT` (80). Первый админ создаётся из `BOOTSTRAP_ADMIN_*`, если админов ещё нет. HTTPS лучше терминировать перед nginx (Caddy, Cloudflare, certbot) и выставить `COOKIE_SECURE=true`.

Резервные копии: `docker compose exec postgres pg_dump -U s7 s7_platform > backup.sql` по cron и том `minio_data`.

### Вариант 2. Supabase как база и хранилище

1. Создайте проект Supabase (регион ближе к Казахстану, например Frankfurt).
2. `DATABASE_URL` — строка Session pooler, `DATABASE_SSL=true`.
3. Storage → создайте приватный бакет, включите S3-доступ, впишите `STORAGE_*` из `.env.example`.
4. Запустите без локальных Postgres и MinIO:

```bash
docker compose up --build -d redis api worker web nginx
```

Supabase Auth не используется: вход, роли и права доступа — в API, база используется как обычный Postgres.

## Проверки

```bash
npm run lint      # типы web + api
npm test          # unit + e2e API (нужна база s7_test, см. apps/api/test/env-setup.ts)
npm run test:ui   # Playwright: дымовые сценарии в браузере (API и web должны быть запущены, демо-данные залиты)
```

## Документация

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — устройство системы, модули, права доступа, деньги.
- [docs/DECISIONS.md](docs/DECISIONS.md) — принятые решения и почему.
- [docs/DESIGN.md](docs/DESIGN.md) — дизайн-система.

## Старый хакатонный прототип

Папка `legacy/` — прототип LMS с хакатона. Он не связан с платформой и оставлен для истории.
