import { BarChart3, BookText, DatabaseZap, FlaskConical, Gauge, Inbox, MessagesSquare, PlugZap, ScrollText, SlidersHorizontal } from 'lucide-react';
import { NavLink, Outlet, useMatch } from 'react-router';
import { cn } from '@/lib/utils';
import { tr } from '@/lib/i18n';

const TABS = [
  { to: '/admin/ai-admin', label: tr('Обзор'), icon: Gauge, end: true },
  { to: '/admin/ai-admin/conversations', label: tr('Переписки'), icon: MessagesSquare },
  { to: '/admin/ai-admin/leads', label: tr('Заявки'), icon: Inbox },
  { to: '/admin/ai-admin/knowledge', label: tr('База знаний'), icon: BookText },
  { to: '/admin/ai-admin/behavior', label: tr('Поведение ИИ'), icon: SlidersHorizontal },
  { to: '/admin/ai-admin/data-access', label: tr('Доступ к данным'), icon: DatabaseZap },
  { to: '/admin/ai-admin/access-log', label: tr('Журнал доступа'), icon: ScrollText },
  { to: '/admin/ai-admin/integrations', label: tr('Интеграции'), icon: PlugZap },
  { to: '/admin/ai-admin/test', label: tr('Тестовый чат'), icon: FlaskConical },
  { to: '/admin/ai-admin/analytics', label: tr('Аналитика'), icon: BarChart3 },
];

/** One section «ИИ-администратор»: heading, sub-navigation and the active page. */
export default function AiAdminLayout() {
  // on a phone an open conversation takes the whole screen (list and thread are separate screens)
  const inThread = !!useMatch('/admin/ai-admin/conversations/:id');
  return (
    <div>
      <div className={cn(inThread && 'hidden lg:block')}>
        <h1 className="mb-3 text-2xl font-extrabold tracking-tight text-fg sm:text-[28px]">{tr('ИИ-администратор')}</h1>
        <nav
          aria-label={tr('Разделы ИИ-администратора')}
          className="scrollbar-none -mx-4 mb-4 flex gap-1 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0"
        >
          {TABS.map((t) => (
            <NavLink
              key={t.to}
              to={t.to}
              end={t.end}
              className={({ isActive }) =>
                cn(
                  '-mb-px inline-flex h-10 shrink-0 items-center gap-2 border-b-2 px-3 text-sm font-semibold transition-colors [&_svg]:size-4',
                  isActive ? 'border-brand-500 text-fg' : 'border-transparent text-fg-subtle hover:text-fg',
                )
              }
            >
              <t.icon aria-hidden />
              {t.label}
            </NavLink>
          ))}
        </nav>
      </div>
      <Outlet />
    </div>
  );
}
